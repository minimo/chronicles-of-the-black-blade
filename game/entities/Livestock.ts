import { HERDING, LIVESTOCK, type Herd, type LivestockKind } from '../../data/livestock'
import { lerp, moveToward, wrapAngle } from '../core/math'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'
import { CharacterBody } from './CharacterBody'
import type { EnemyPose } from './Enemy'

type Mood = 'idle' | 'graze' | 'walk' | 'flee' | 'called'

/** 家畜が気にする、近くの人の様子 */
export interface Passerby {
  position: Vec3
  /** 走っているか、武器を振っていて、家畜を驚かせるか */
  startling: boolean
}

/** 囲いや小屋の周りで草を食べて過ごす家畜。範囲の外へは出ず、走ってくる者からは逃げる */
export class Livestock {
  readonly body: CharacterBody
  readonly kind: LivestockKind
  private mood: Mood = 'idle'
  private moodTime = 0
  private limit = 0
  private speed = 0
  private lookYaw: number | null = null
  private target: { x: number, z: number }
  private readonly home: Vec3
  private readonly homeYaw: number

  constructor (
    physics: PhysicsWorld, readonly herd: Herd, private readonly random: () => number, groundAt: (x: number, z: number) => Vec3,
    /** 同じ範囲にいる仲間。自分を含む */
    private readonly mates: readonly Livestock[]
  ) {
    this.kind = herd.kind
    const { body } = LIVESTOCK[herd.kind]
    this.target = this.choose()
    this.home = groundAt(this.target.x, this.target.z)
    this.homeYaw = random() * Math.PI * 2
    this.body = new CharacterBody(physics, this.home, this.homeYaw, body.radius, body.height, HERDING.impulseDamping)
    this.settle()
    // 群れの動きがそろわないよう、初めの時刻をずらす
    this.moodTime = random() * this.limit
  }

  get movable (): boolean {
    return LIVESTOCK[this.kind].movable
  }

  /** 体を上から見た円。長い体は前後に分ける */
  footprint (): { x: number, z: number, radius: number }[] {
    const { position: { x, z }, yaw } = this.body
    return LIVESTOCK[this.kind].circles.map(([ahead, radius]) => ({ x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead, radius }))
  }

  hold (): void {
    this.body.beginStep()
  }

  update (dt: number, { position: { x, z }, startling }: Passerby): void {
    this.hold()
    const { body } = this
    const { alarm, shy, walkSpeed, fleeSpeed } = LIVESTOCK[this.kind]
    const dx = body.position.x - x
    const dz = body.position.z - z
    const distance = Math.hypot(dx, dz)
    this.moodTime += dt
    this.lookYaw = this.mood !== 'graze' && distance < alarm * 1.3 ? Math.atan2(-dx, -dz) : null
    if (startling && distance < alarm) {
      if (this.mood !== 'flee' || this.away < HERDING.arriveDistance) this.enter('flee', HERDING.calmAfter, this.escape(x, z))
      this.moodTime = 0
    } else if (distance < shy && (this.mood === 'idle' || this.mood === 'graze')) this.enter('walk', HERDING.patience, this.escape(x, z))

    if (this.mood === 'idle' || this.mood === 'graze') {
      if (this.moodTime > this.limit) this.wander()
      return this.advance(dt, 0)
    }
    const arrived = this.away < HERDING.arriveDistance
    if (this.mood === 'called' && (arrived || this.moodTime > this.limit || this.blocked())) {
      const [min, max] = HERDING.feeding.time
      this.enter('graze', lerp(min, max, this.random()))
      return this.advance(dt, 0)
    }
    if (this.moodTime > this.limit || (arrived && this.mood === 'walk')) {
      this.settle()
      return this.advance(dt, 0)
    }
    if (arrived) return this.advance(dt, 0)
    this.go(dt, this.mood === 'flee' ? fleeSpeed : this.mood === 'called' ? walkSpeed * HERDING.feeding.haste : walkSpeed)
  }

  private enter (mood: Mood, limit: number, target = this.target): void {
    this.mood = mood
    this.moodTime = 0
    this.limit = limit
    this.target = target
  }

  /** 餌や水の置かれた所へ集まる。逃げている間は応じない */
  call ({ x, z }: { x: number, z: number }): void {
    if (this.mood === 'flee') return
    const { herd } = this
    const [wide, deep] = herd.reach
    const near = (value: number, middle: number, reach: number) =>
      Math.min(middle + reach, Math.max(middle - reach, value + (this.random() * 2 - 1) * HERDING.feeding.spread))
    this.enter('called', HERDING.patience, { x: near(x, herd.x, wide), z: near(z, herd.z, deep) })
  }

  /** その場に落ち着く */
  private settle (): void {
    const { appetite, idle, graze } = LIVESTOCK[this.kind]
    const hungry = this.random() < appetite
    const [min, max] = hungry ? graze : idle
    this.enter(hungry ? 'graze' : 'idle', lerp(min, max, this.random()))
  }

  private wander (): void {
    if (this.random() < 0.35) this.settle()
    else this.enter('walk', HERDING.patience, this.choose())
  }

  private get away (): number {
    const { position } = this.body
    return Math.hypot(this.target.x - position.x, this.target.z - position.z)
  }

  private spot (): { x: number, z: number } {
    const { x, z, reach: [wide, deep] } = this.herd
    return { x: x + (this.random() * 2 - 1) * wide, z: z + (this.random() * 2 - 1) * deep }
  }

  /** 仲間から離れた行き先を選ぶ */
  private choose (): { x: number, z: number } {
    const others = this.mates.filter((mate) => mate !== this).map(({ target }) => target)
    return this.best((spot) => Math.min(HERDING.spacing, ...others.map((other) => Math.hypot(other.x - spot.x, other.z - spot.z))))
  }

  /** 範囲の中で、相手から最も離れられる所を選ぶ。相手の脇をすり抜ける向きは避ける */
  private escape (x: number, z: number): { x: number, z: number } {
    const { position } = this.body
    const from = Math.atan2(position.x - x, position.z - z)
    return this.best((spot) => {
      const turn = Math.abs(wrapAngle(Math.atan2(spot.x - position.x, spot.z - position.z) - from))
      return Math.hypot(spot.x - x, spot.z - z) - Math.max(0, turn - 1.2) * 3
    })
  }

  private best (score: (spot: { x: number, z: number }) => number): { x: number, z: number } {
    let chosen = this.spot()
    let highest = score(chosen)
    for (let i = 0; i < 7; i++) {
      const spot = this.spot()
      const value = score(spot)
      if (value <= highest) continue
      chosen = spot
      highest = value
    }
    return chosen
  }

  private go (dt: number, fastest: number): void {
    const { body } = this
    const { turnRate } = LIVESTOCK[this.kind]
    const heading = Math.atan2(this.target.x - body.position.x, this.target.z - body.position.z)
    body.turnToward(heading, turnRate * (this.mood === 'flee' ? 2 : 1) * dt)
    const alignment = Math.max(0.12, Math.cos(wrapAngle(heading - body.yaw)))
    this.advance(dt, this.blocked() ? 0 : fastest * alignment * Math.min(1, this.away + 0.3))
  }

  /** 行く手を仲間がふさいでいれば待つ。逃げている間は待たない */
  private blocked (): boolean {
    if (this.mood === 'flee') return false
    const { position, yaw, radius } = this.body
    return this.mates.some((mate) => {
      if (mate === this) return false
      const dx = mate.body.position.x - position.x
      const dz = mate.body.position.z - position.z
      return Math.hypot(dx, dz) < radius * 4.5 && Math.abs(wrapAngle(Math.atan2(dx, dz) - yaw)) < 0.7
    })
  }

  private advance (dt: number, wanted: number): void {
    const { body, herd: { x, z, reach: [wide, deep] } } = this
    this.speed = moveToward(this.speed, wanted, LIVESTOCK[this.kind].acceleration * dt)
    // 押されて範囲の外へ出たら、縁まで戻す
    const over = (value: number, middle: number, reach: number) => Math.max(0, Math.abs(value - middle) - reach) * Math.sign(middle - value)
    const pull = Math.min(1, dt * 4)
    body.push(over(body.position.x, x, wide) * pull, over(body.position.z, z, deep) * pull)
    body.move(dt, Math.sin(body.yaw) * this.speed, Math.cos(body.yaw) * this.speed)
  }

  /** 獣の見た目と同じ形で姿勢を渡す */
  getPose (alpha: number): EnemyPose {
    return {
      position: this.body.positionAt(alpha), yaw: this.body.yawAt(alpha), speed: this.body.speed, state: 'patrol', stateTime: this.moodTime,
      stateLimit: this.limit, move: this.mood === 'graze' ? 'graze' : '', sinceHit: Infinity, lookYaw: this.lookYaw, hitFromLeft: false, moveAngle: 0
    }
  }

  reset (): void {
    this.speed = 0
    this.lookYaw = null
    this.body.teleport(this.home, this.homeYaw)
    this.target = { x: this.home.x, z: this.home.z }
    this.settle()
  }

  dispose (): void {
    this.body.dispose()
  }
}

/** 群れごとに家畜を生み出す */
export function createHerds (
  physics: PhysicsWorld, herds: readonly Herd[], random: () => number, groundAt: (x: number, z: number) => Vec3
): Livestock[] {
  return herds.flatMap((herd) => {
    const mates: Livestock[] = []
    for (let i = 0; i < herd.count; i++) mates.push(new Livestock(physics, herd, random, groundAt, mates))
    return mates
  })
}
