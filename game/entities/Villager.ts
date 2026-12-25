import { PEOPLE, VILLAGER, type Pastime, type PersonId, type Stop } from '../../data/people'
import { avoidObstacles } from '../ai/perception'
import { lerp, moveToward, wrapAngle } from '../core/math'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'
import { CharacterBody } from './CharacterBody'

export interface VillagerPose {
  position: Vec3
  yaw: number
  speed: number
  /** 立ち止まっている間の過ごし方。歩いている間は walk、話している間は talk */
  activity: Pastime | 'walk' | 'talk'
  /** 顔を向ける相手の位置。なければ null */
  look: Vec3 | null
}

/** 集落の住人。決まった場所を巡り、主人公が話しかけるとそちらを向く */
export class Villager {
  readonly body: CharacterBody
  private stop = 0
  private walking = false
  private talking = false
  /** 今の場所にとどまる残り時間と、歩き始めてからの時間 */
  private remaining = 0
  private elapsed = 0
  private speed = 0
  private look: Vec3 | null = null

  constructor (
    private readonly physics: PhysicsWorld, readonly id: PersonId, private readonly home: Vec3, private readonly random: () => number
  ) {
    this.body = new CharacterBody(physics, home, this.current.yaw, VILLAGER.radius, VILLAGER.height, VILLAGER.impulseDamping)
    this.arrive()
  }

  private get stops (): readonly Stop[] {
    return PEOPLE[this.id].stops
  }

  private get current (): Stop {
    return this.stops[this.stop]!
  }

  /** 話している間は、その場で主人公のほうを向く */
  setTalking (talking: boolean): void {
    this.talking = talking
    if (!talking) this.remaining = Math.max(this.remaining, 3)
  }

  hold (): void {
    this.body.beginStep()
  }

  update (dt: number, player: Vec3): void {
    this.hold()
    const { position } = this.body
    const dx = player.x - position.x
    const dz = player.z - position.z
    const distance = Math.hypot(dx, dz)
    this.look = this.talking || distance < VILLAGER.lookDistance ? player : null
    if (this.talking) return this.rest(dt, Math.atan2(dx, dz))
    if (!this.walking) {
      this.rest(dt, this.current.yaw)
      this.remaining -= dt
      if (this.remaining <= 0) this.depart()
      return
    }
    // 行く手に主人公がいれば、ぶつからずに待つ
    const ahead = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.body.yaw)) < 1.1
    if (distance < VILLAGER.yieldDistance && ahead) return this.rest(dt, this.body.yaw)
    this.walk(dt)
  }

  private arrive (): void {
    const [min, max] = this.current.stay
    this.walking = false
    this.remaining = lerp(min, max, this.random())
  }

  private depart (): void {
    this.stop = (this.stop + 1) % this.stops.length
    this.elapsed = 0
    this.walking = true
    if (this.away < VILLAGER.arriveDistance) this.arrive()
  }

  private get away (): number {
    const { position } = this.body
    return Math.hypot(this.current.x - position.x, this.current.z - position.z)
  }

  private walk (dt: number): void {
    const { body } = this
    const { probe, angles } = VILLAGER.avoidance
    this.elapsed += dt
    const { away } = this
    const { through } = this.current
    if (away < (through ? VILLAGER.passDistance : VILLAGER.arriveDistance) || this.elapsed > VILLAGER.patience) return through ? this.depart() : this.arrive()
    const heading = Math.atan2(this.current.x - body.position.x, this.current.z - body.position.z)
    const yaw = avoidObstacles(this.physics, body.position, heading, Math.min(probe, away), angles)
    body.turnToward(yaw, VILLAGER.turnRate * dt)
    const alignment = Math.max(0.1, Math.cos(wrapAngle(yaw - body.yaw)))
    // 着く手前で歩みを緩める
    const wanted = VILLAGER.walkSpeed * alignment * (through ? 1 : Math.min(1, away / 0.8 + 0.25))
    this.advance(dt, wanted)
  }

  private rest (dt: number, yaw: number): void {
    // 歩みを止めてから向きを変える
    if (this.speed < 0.3) this.body.turnToward(yaw, VILLAGER.turnRate * dt)
    this.advance(dt, 0)
  }

  private advance (dt: number, wanted: number): void {
    const { body } = this
    this.speed = moveToward(this.speed, wanted, VILLAGER.acceleration * dt)
    body.move(dt, Math.sin(body.yaw) * this.speed, Math.cos(body.yaw) * this.speed)
  }

  getPose (alpha: number): VillagerPose {
    const facing = Math.abs(wrapAngle(this.current.yaw - this.body.yaw)) < 0.3
    const activity = this.talking ? 'talk' : this.walking ? 'walk' : facing ? this.current.pastime : 'idle'
    return { position: this.body.positionAt(alpha), yaw: this.body.yawAt(alpha), speed: this.body.speed, activity, look: this.look }
  }

  reset (): void {
    this.stop = 0
    this.speed = 0
    this.talking = false
    this.look = null
    this.body.teleport(this.home, this.current.yaw)
    this.arrive()
  }

  dispose (): void {
    this.body.dispose()
  }
}
