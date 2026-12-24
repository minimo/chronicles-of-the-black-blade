import { BEAST, BEAST_POINT, type BeastMove } from '../../data/beast'
import PARTS from '../../data/beastParts.json'
import { clamp, lerp, smoothstep, wrapAngle } from '../core/math'
import { mixTuple, sampleTrack } from '../systems/motionTracks'
import type { Vec3, Vec3Tuple } from '../types'
import type { EnemyHit, EnemyHitResult, EnemyPose, EnemyState, Hurtbox, Strike } from './Enemy'
import { EnemyBase, type EnemyEnvironment, type Quarry } from './EnemyBase'

type Clip = keyof typeof PARTS
type Point = keyof typeof BEAST_POINT

/** 1コマに並ぶ全部の点から、index 番目の点だけを補間する */
const mixPoint = (index: number) => (a: readonly number[], b: readonly number[], t: number): Vec3Tuple =>
  mixTuple(a.slice(index * 3, index * 3 + 3), b.slice(index * 3, index * 3 + 3), t)

/** 体の傾きを測る、前後の足の位置 (m) */
const SLOPE_SPAN = { front: 1.2, rear: -1.4 }

export interface BeastPose extends EnemyPose {
  /** 地面の傾きに沿わせる角度。前が下がれば正 (rad) */
  slope: number
}

/** 青銅喰い。巨体で間合いを詰め、位置に応じて薙ぎ払い、突進、尾、咆哮を使い分ける。脚を攻め続けると倒れる */
export class Beast extends EnemyBase {
  readonly kind = 'beast'
  private poise: number = BEAST.poise.limit
  private legs = 0
  private legLimit: number = BEAST.topple.limit
  private roars = 0
  /** 突進で走る残りの距離 */
  private runway = 0
  private sinceStride = 0
  /** 薙ぎ払いで踏み込む距離 */
  private surge = 0
  private slope = 0
  /** 頭の先が壁や岩に触れているか */
  private blocked = false

  constructor (environment: EnemyEnvironment, home: Vec3, yaw: number | null) {
    super(environment, home, yaw, BEAST)
  }

  override get movable (): boolean {
    return false
  }

  override get attacking (): boolean {
    return ['attack', 'chargeReady', 'charge'].includes(this.state)
  }

  /** 演じている動きの名前。歩きと走りは部位の記録がないため、立ち姿で代える */
  private get clip (): Clip {
    switch (this.state) {
      case 'attack': return this.move as BeastMove
      case 'alert': return 'roar'
      case 'stagger':
      case 'reel':
        return 'flinch'
      case 'chargeReady':
      case 'chargeStop':
      case 'topple':
      case 'dead':
        return this.state
      default: return 'idle'
    }
  }

  protected override begin (state: EnemyState): void {
    const { rest, maxHealth, charge, poise, topple } = BEAST
    if (state === 'chase') {
      const vigor = lerp(rest.wounded, 1, this.health / maxHealth)
      this.stateLimit = lerp(rest.min, rest.max, this.random()) * vigor
    }
    if (state === 'chargeReady') this.stateLimit = charge.ready
    if (state === 'chargeStop') this.stateLimit = charge.stop
    if (state === 'stagger') this.stateLimit = poise.duration
    if (state === 'topple') this.stateLimit = topple.duration
    if (state === 'idle' || state === 'dead') this.legs = 0
  }

  override update (dt: number, context: Parameters<EnemyBase['update']>[1]): void {
    // ねぐらを離れた相手は追わない
    const { player } = context
    const outside = player !== null && Math.hypot(player.x - this.home.x, player.z - this.home.z) > BEAST.territory
    this.poise = Math.min(BEAST.poise.limit, this.poise + BEAST.poise.recovery * dt)
    this.legs = Math.max(0, this.legs - BEAST.topple.recovery * dt)
    super.update(dt, outside ? { ...context, player: null } : context)
    this.keepClear()
    if (!this.threatening && this.alive && this.health >= BEAST.maxHealth) this.roars = 0
    this.measureSlope(dt)
  }

  protected fight (dt: number, quarry: Quarry): void {
    const { direction } = quarry
    switch (this.state) {
      case 'alert':
        this.drive(dt, 0, 0, direction, BEAST.walk.turnRate)
        this.roarOnCue()
        if (this.stateTime >= BEAST.alert) this.enter('chase')
        break
      case 'chase':
        this.stalk(dt, quarry)
        break
      case 'attack':
        this.perform(dt, quarry)
        break
      case 'chargeReady':
        this.drive(dt, 0, 0, this.stateTime < BEAST.charge.trackUntil ? direction : this.body.yaw, BEAST.charge.trackRate)
        if (this.stateTime < this.stateLimit) break
        this.runway = Math.min(quarry.distance + BEAST.charge.overrun, BEAST.choose.charge.maxDistance)
        this.enter('charge')
        break
      case 'charge':
        this.charge(dt, direction)
        break
      case 'chargeStop': {
        const slide = (time: number) => smoothstep(-0.7, 0.62, time / BEAST.charge.stop)
        this.step(dt, (slide(this.stateTime) - slide(this.previousStateTime)) * BEAST.charge.stopDistance * 1.7)
        if (this.stateTime >= this.stateLimit) this.enter('chase')
        break
      }
      default:
        this.drive(dt, 0, 0, this.body.yaw)
        if (this.state === 'topple' && this.passed(BEAST.topple.impactAt)) this.emit({ type: 'stomp', position: this.body.position, heavy: true })
        if (this.stateTime >= this.stateLimit) this.enter('chase')
    }
  }

  /** 主人公へ向き直りながら近づき、位置に合った技を選ぶ */
  private stalk (dt: number, { player, distance, direction, mayAttack }: Quarry): void {
    const { choose, walk, sight } = BEAST
    const offset = wrapAngle(direction - this.body.yaw)
    const aside = Math.abs(offset)
    // 大きく向きを変える間は、その場で足を踏み替える
    const speed = distance > walk.stopDistance && !this.blocked ? walk.speed * clamp(1.25 - aside, 0.1, 1) : 0
    this.run(dt, direction, speed, walk.turnRate)
    if (distance > sight.loseDistance) return this.enter('idle')
    if (this.stateTime < this.stateLimit || !mayAttack) return

    const threshold = choose.roarAt[this.roars]
    if (threshold !== undefined && this.health / BEAST.maxHealth < threshold) {
      this.roars++
      return this.enter('attack', 'roar')
    }
    if (distance < choose.tail.distance && aside > choose.tail.angle) return this.enter('attack', 'tailSweep')
    // 主人公のいる側の前脚を使う。左が正
    if (distance < choose.swipe.distance && aside < choose.swipe.angle) return this.enter('attack', offset > 0 ? 'swipeL' : 'swipeR')
    const { minDistance, maxDistance, angle } = choose.charge
    if (distance > minDistance && distance < maxDistance && aside < angle && !this.blocked && this.sees(player)) this.enter('chargeReady')
    // 岩陰などに入られて手が出せなければ、吼えて追い立てる
    else if (this.stateTime > this.stateLimit + choose.patience) this.enter('attack', 'roar')
  }

  private perform (dt: number, { direction, distance }: Quarry): void {
    const move = this.move as BeastMove
    const { trackUntil, turnRate, activeFrom, duration } = BEAST.moves[move]
    this.drive(dt, 0, 0, this.stateTime < trackUntil ? direction : this.body.yaw, turnRate)
    if (move === 'swipeL' || move === 'swipeR') this.stepIn(dt, distance)
    if (move === 'roar') this.roarOnCue()
    else if (this.passed(activeFrom)) this.emit({ type: 'swing', position: this.body.position, heavy: true })
    if (this.stateTime >= duration) this.enter('chase')
  }

  /** 前脚を振りながら体重を乗せ、爪の届く所まで踏み込む */
  private stepIn (dt: number, distance: number): void {
    const { from, to, gap, max } = BEAST.surge
    if (this.passed(from)) this.surge = this.blocked ? 0 : clamp(distance - gap, 0, max)
    if (this.stateTime < from || this.previousStateTime > to || this.surge === 0) return
    this.step(dt, (smoothstep(from, to, this.stateTime) - smoothstep(from, to, this.previousStateTime)) * this.surge)
  }

  private roarOnCue (): void {
    if (this.passed(0.1)) this.emit({ type: 'growl', kind: 'beast', position: this.body.position })
    if (this.passed(BEAST.moves.roar.activeFrom - 0.05)) this.emit({ type: 'roar', position: this.pointAt('nose') })
  }

  private charge (dt: number, direction: number): void {
    const { speed, acceleration, turnRate, maxTime, blockedAfter, blockedRatio, stride } = BEAST.charge
    this.body.turnToward(direction, turnRate * dt)
    const pace = Math.min(speed, 1.5 + acceleration * this.stateTime)
    this.velocityX = Math.sin(this.body.yaw) * pace
    this.velocityZ = Math.cos(this.body.yaw) * pace
    this.body.move(dt, this.velocityX, this.velocityZ)
    // 頭が壁に押し戻されている間は、体の速さではなく実際に進んだ距離で判断する
    const { x, z } = this.body.positionAt(0)
    const advanced = Math.hypot(this.body.position.x - x, this.body.position.z - z)
    this.runway -= advanced
    this.sinceStride += dt
    if (this.sinceStride >= stride) {
      this.sinceStride = 0
      this.emit({ type: 'stomp', position: this.body.position, heavy: false })
    }
    if (this.stateTime > blockedAfter && advanced < pace * blockedRatio * dt) {
      // 壁や岩に頭から突っ込み、しばらくひるむ
      this.emit({ type: 'stomp', position: this.pointAt('nose'), heavy: true })
      this.velocityX = this.velocityZ = 0
      return this.enter('stagger')
    }
    if (this.runway <= 0 || this.stateTime >= maxTime) this.enter('chargeStop')
  }

  /** 体の中心の円だけでは頭と尻が壁に入るため、先まで探り、入った分だけ離れる */
  private keepClear (): void {
    const { yaw } = this.body
    this.blocked = false
    for (const { z, height, radius } of BEAST.feelers) {
      const reach = this.physics.sweepSphere(this.toWorld([0, height, 0]), this.toWorld([0, height, z]), radius)
      if (reach >= 1) continue
      this.blocked ||= z > 0
      const depth = Math.min(BEAST.clearSpeed, (1 - reach) * Math.abs(z)) * -Math.sign(z)
      this.body.push(Math.sin(yaw) * depth, Math.cos(yaw) * depth)
    }
  }

  // ---- 体の形 ----

  /** 前後の足元の高さの差から、体の傾きを求める */
  private measureSlope (dt: number): void {
    const { position } = this.body
    const ground = (z: number) => {
      const at = this.toWorld([0, 0, z])
      return this.physics.groundHeight(at.x, at.z, position.y + 1.6) ?? position.y
    }
    const rise = ground(SLOPE_SPAN.front) - ground(SLOPE_SPAN.rear)
    const target = clamp(-Math.atan2(rise, SLOPE_SPAN.front - SLOPE_SPAN.rear), -0.45, 0.45)
    this.slope += (target - this.slope) * Math.min(1, dt * 6)
  }

  private pointAt (point: Point, time = this.stateTime): Vec3 {
    const { duration, points } = PARTS[this.clip]
    const local = sampleTrack(points, duration / (points.length - 1), time, mixPoint(BEAST_POINT[point]))
    return this.lean(local)
  }

  /** 地面の傾きに沿って、腰の下を軸に前後へ傾ける */
  private lean ([x, y, z]: Vec3Tuple): Vec3 {
    const [sin, cos] = [Math.sin(this.slope), Math.cos(this.slope)]
    return this.toWorld([x, y * cos - z * sin, y * sin + z * cos])
  }

  override footprint (): { x: number, z: number, radius: number }[] {
    return BEAST.footprint.map(({ z, radius }) => ({ ...this.toWorld([0, 0, z]), radius }))
  }

  hurtboxes (): Hurtbox[] {
    return BEAST.parts.map(({ part, from, to, radius, multiplier }) => ({
      part, radius, multiplier, from: this.pointAt(from), to: this.pointAt(to)
    }))
  }

  strikes (): Strike[] {
    if (this.strikeSpent) return []
    if (this.state === 'charge') {
      const { damage, force, radius } = BEAST.charge
      return [{ from: this.pointAt('chest', 0), to: this.pointAt('nose', 0), radius, damage, force }]
    }
    if (this.state !== 'attack') return []
    const move = this.move as BeastMove
    const { activeFrom, activeTo, damage, force } = BEAST.moves[move]
    if (this.stateTime < activeFrom || this.stateTime > activeTo) return []
    return BEAST.strikes[move].map(({ from, to, radius }) => ({ from: this.pointAt(from), to: this.pointAt(to), radius, damage, force }))
  }

  override recoil (): void {}

  /** 爪と尾と突進は弾けるが、声は押し返せない */
  override reel (direction: Vec3): void {
    if (this.move !== 'roar') super.reel(direction)
  }

  override receiveHit (hit: EnemyHit): EnemyHitResult {
    const { damageRatio } = BEAST.topple
    return super.receiveHit(this.state === 'topple' ? { ...hit, damage: hit.damage * damageRatio } : hit)
  }

  /** 巨体は押されない。溜まったダメージで、ひるむか倒れる */
  protected override endure ({ part, damage }: EnemyHit): void {
    if (!this.threatening) this.enter('chase')
    if (this.state === 'topple') return
    if (part === 'leg') this.legs += damage
    if (this.legs >= this.legLimit) {
      this.legs = 0
      this.legLimit *= BEAST.topple.growth
      this.velocityX = this.velocityZ = 0
      return this.enter('topple')
    }
    this.poise -= damage
    if (this.poise > 0 || this.attacking) return
    this.poise = BEAST.poise.limit
    this.enter('stagger')
  }

  protected die (): void {
    this.velocityX = this.velocityZ = 0
  }

  override respawn (): void {
    super.respawn()
    this.poise = BEAST.poise.limit
    this.legLimit = BEAST.topple.limit
    this.roars = 0
  }

  override getPose (alpha: number): BeastPose {
    return { ...super.getPose(alpha), slope: this.slope }
  }
}
