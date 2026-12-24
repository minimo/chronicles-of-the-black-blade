import { MARAUDER, type MarauderAttack } from '../../data/marauder'
import PATHS from '../../data/marauderPaths.json'
import { clamp, lerp, wrapAngle } from '../core/math'
import type { BladeSegment } from '../systems/attackMotion'
import { mixNumber, mixTuple, sampleTrack } from '../systems/motionTracks'
import type { Vec3, Vec3Tuple } from '../types'
import type { EnemyHit, EnemyHitResult, EnemyState, Hurtbox, Strike } from './Enemy'
import { EnemyBase, type EnemyEnvironment, type Quarry } from './EnemyBase'

/** 判定を細かく調べるために、1回の更新で刃の通り道を分ける数 */
const SWEEP_STEPS = 3
const ATTACKS = Object.keys(MARAUDER.attacks) as MarauderAttack[]

const advanceAt = (move: MarauderAttack | 'dead', time: number) =>
  sampleTrack(PATHS[move].advance, PATHS[move].step, time, mixNumber)

/** 略奪者。剣と盾を構えて間合いを計り、斬りかかられれば盾で受ける */
export class Marauder extends EnemyBase {
  readonly kind = 'marauder'
  private side = 1
  private sinceTurnover = 0
  /** 踏み込みの長さに掛ける割合 */
  private stride = 1
  private poise: number = MARAUDER.guard.poise
  private wasSwinging = false
  /** 反撃に出ていて、よろめかないか */
  private defiant = false
  /** 今の構えで、受けた攻撃を弾き返そうとしているか */
  private deflecting = false
  /** 次に出す攻撃。間合いを計り終えたら、その距離まで動いてから斬る */
  private plan: MarauderAttack = 'slash'

  constructor (environment: EnemyEnvironment, home: Vec3, yaw: number | null) {
    super(environment, home, yaw, MARAUDER)
  }

  protected override get braced (): boolean {
    return this.state === 'attack' && (this.defiant || this.stateTime >= MARAUDER.bracedFrom)
  }

  protected override retaliate (): void {
    this.startAttack('slash', MARAUDER.attacks.slash.to)
    this.defiant = true
  }

  protected override begin (state: EnemyState): void {
    const { spar, guard } = MARAUDER
    this.defiant = false
    this.deflecting = false
    if (state === 'alert') this.emit({ type: 'growl', kind: 'marauder', position: this.body.position })
    if (state === 'circle') {
      this.stateLimit = lerp(spar.minTime, spar.maxTime, this.random())
      this.side = this.random() < 0.5 ? -1 : 1
      this.sinceTurnover = 0
      this.plan = ATTACKS[Math.floor(this.random() * ATTACKS.length)]!
    }
    if (state === 'guard') this.stateLimit = lerp(guard.minTime, guard.maxTime, this.random())
    if (state === 'guardHit') this.stateLimit = guard.hitDuration
    if (state === 'guardBreak') this.stateLimit = guard.breakDuration
    if (state === 'deflect') this.stateLimit = MARAUDER.deflect.duration
  }

  protected fight (dt: number, quarry: Quarry): void {
    const { player, distance, direction, playerSwinging } = quarry
    this.poise = Math.min(MARAUDER.guard.poise, this.poise + MARAUDER.guard.recovery * dt)
    const provoked = playerSwinging && !this.wasSwinging
    this.wasSwinging = playerSwinging
    switch (this.state) {
      case 'alert':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime >= MARAUDER.alert) this.enter('chase')
        break
      case 'chase':
        this.run(dt, direction, MARAUDER.chase.speed)
        if (distance > MARAUDER.sight.loseDistance) this.enter('idle')
        else if (distance < MARAUDER.chase.stopDistance && this.sees(player, direction)) this.enter('circle')
        break
      case 'circle':
        if (provoked && distance < MARAUDER.guard.distance && this.random() < MARAUDER.guard.chance) {
          this.enter('guard')
          this.deflecting = this.random() < MARAUDER.deflect.chance
        } else this.spar(dt, quarry)
        break
      case 'guard':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime >= this.stateLimit) this.enter('circle')
        break
      case 'guardHit':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime < this.stateLimit) break
        // 構えは解かず、続く攻撃にも備える
        this.enter('guard')
        this.stateTime = this.previousStateTime = MARAUDER.guard.raiseTime
        break
      case 'deflect':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime < this.stateLimit) break
        // よろけた相手に届くなら、そのまま斬り返す
        if (quarry.mayAttack && distance <= MARAUDER.attacks.slash.to) this.startAttack('slash', distance)
        else this.enter('circle')
        break
      case 'attack':
        this.attack(dt, quarry)
        break
      default:
        this.drive(dt, 0, 0, this.body.yaw)
        if (this.stateTime >= this.stateLimit) this.enter('circle')
    }
  }

  /** 主人公を正面に見たまま横へ回り、間合いを保つ */
  private spar (dt: number, { player, distance, direction, mayAttack }: Quarry): void {
    const { radius, sideSpeed, stepSpeed, giveUpDistance, turnover, patience } = MARAUDER.spar
    if (distance > giveUpDistance || !this.sees(player, direction)) return this.enter('chase')
    const { from, to } = MARAUDER.attacks[this.plan]
    const ready = this.stateTime >= this.stateLimit && mayAttack
    if (ready && distance >= from && distance <= to && Math.abs(wrapAngle(direction - this.body.yaw)) < 0.5) {
      return this.startAttack(this.plan, distance)
    }
    if (this.stateTime > this.stateLimit + patience) return this.enter('circle')
    this.sinceTurnover += dt
    const blocked = this.body.speed < 0.2 && this.sinceTurnover > 0.4
    if (blocked || this.sinceTurnover > turnover * (0.7 + this.random() * 0.6)) {
      this.side = -this.side
      this.sinceTurnover = 0
    }
    // 攻撃に移るときは、その攻撃の届く距離まで詰めるか下がる
    const wanted = ready ? clamp(radius, from + 0.1, to - 0.15) : radius
    const ahead = clamp((distance - wanted) * 1.6, -1, 1) * stepSpeed
    const across = this.side * sideSpeed * (1 - Math.abs(ahead / stepSpeed) * 0.6)
    const [sin, cos] = [Math.sin(direction), Math.cos(direction)]
    this.drive(dt, sin * ahead + cos * across, cos * ahead - sin * across, direction)
  }

  private startAttack (attack: MarauderAttack, distance: number): void {
    const { gap, minimum, maximum } = MARAUDER.reach
    this.enter('attack', attack)
    this.stride = clamp((distance - gap) / PATHS[attack].advance.at(-1)!, minimum, maximum)
  }

  private attack (dt: number, { direction }: Quarry): void {
    const move = this.move as MarauderAttack
    const { trackUntil, activeFrom, duration } = MARAUDER.attacks[move]
    if (this.stateTime < trackUntil) this.body.turnToward(direction, MARAUDER.attackTurnRate * dt)
    if (this.passed(activeFrom - 0.05)) this.emit({ type: 'swing', position: this.body.position, heavy: move === 'cleave' })
    this.step(dt, (advanceAt(move, this.stateTime) - advanceAt(move, this.previousStateTime)) * this.stride)
    if (this.stateTime >= duration) this.enter('circle')
  }

  override receiveHit (hit: EnemyHit): EnemyHitResult {
    const { guard, deflect } = MARAUDER
    const raised = this.state === 'guardHit' || this.state === 'deflect' || (this.state === 'guard' && this.stateTime >= guard.raiseTime)
    const facing = Math.abs(wrapAngle(Math.atan2(-hit.direction.x, -hit.direction.z) - this.body.yaw)) <= guard.halfAngle
    if (!this.alive || !raised || !facing) return super.receiveHit(hit)
    if (this.deflecting && !hit.heavy && this.stateTime <= deflect.window) {
      this.enter('deflect')
      return 'deflected'
    }
    this.poise -= hit.heavy ? guard.heavyPoise : hit.damage
    this.body.addImpulse(hit.direction.x * guard.knockback, hit.direction.z * guard.knockback)
    const broken = this.poise <= 0
    if (broken) {
      this.poise = guard.poise
      this.emit({ type: 'guardBreak', position: this.toWorld([0, 1.2, 0.4]), direction: hit.direction })
    }
    this.enter(broken ? 'guardBreak' : 'guardHit')
    return 'guarded'
  }

  protected die (): void {}

  hurtboxes (): Hurtbox[] {
    return MARAUDER.hurtboxes.map(({ part, from, to, radius, multiplier }) => ({
      part, radius, multiplier, from: this.toWorld(from), to: this.toWorld(to)
    }))
  }

  /** 攻撃の演技の時刻 time での刃。残像と当たり判定が共有する */
  bladeAt (time: number): BladeSegment {
    const { grip, blade, step } = PATHS[this.move as MarauderAttack]
    const [x, y, z] = sampleTrack(grip, step, time, mixTuple)
    const [bx, by, bz] = sampleTrack(blade, step, time, mixTuple)
    const length = Math.hypot(bx, by, bz) || 1
    const along = (distance: number): Vec3Tuple => {
      const t = distance / length
      return [x + bx * t, y + by * t, z + bz * t]
    }
    return { base: this.toWorld(along(MARAUDER.sword.bladeFrom)), tip: this.toWorld(along(MARAUDER.sword.bladeTo)) }
  }

  strikes (): Strike[] {
    if (this.state !== 'attack' || this.strikeSpent) return []
    const { activeFrom, activeTo, damage, force } = MARAUDER.attacks[this.move as MarauderAttack]
    const from = Math.max(this.previousStateTime, activeFrom)
    const to = Math.min(this.stateTime, activeTo)
    if (from >= to) return []
    return Array.from({ length: SWEEP_STEPS }, (_, i) => {
      const { base, tip } = this.bladeAt(lerp(from, to, (i + 1) / SWEEP_STEPS))
      return { from: base, to: tip, radius: MARAUDER.sword.radius, damage, force }
    })
  }
}
