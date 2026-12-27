import { DROPS, type Loot, type LootPiece } from '../../data/loot'
import { clamp, lerp, TAU } from '../core/math'
import type { Vec3 } from '../types'
import type { PhysicsWorld } from './PhysicsWorld'

/** 地面に落ちている物。position は落ち着く先で、落ちるまでは弧を描いて動く */
export class Drop {
  private age = 0
  private previousAge = 0

  constructor (readonly piece: LootPiece, private readonly from: Vec3, readonly position: Vec3, readonly yaw: number) {}

  /** 地面に着いたか。着くまでは拾えない */
  get landed (): boolean {
    return this.age >= DROPS.toss.duration
  }

  hold (): void {
    this.previousAge = this.age
  }

  advance (dt: number): void {
    this.hold()
    this.age += dt
  }

  /** 落ちるまでの進み具合。0 から 1 */
  progressAt (alpha: number): number {
    return clamp(lerp(this.previousAge, this.age, alpha) / DROPS.toss.duration, 0, 1)
  }

  positionAt (alpha: number): Vec3 {
    const { from, position } = this
    const t = this.progressAt(alpha)
    return {
      x: lerp(from.x, position.x, t), y: lerp(from.y, position.y, t) + DROPS.toss.arc * 4 * t * (1 - t), z: lerp(from.z, position.z, t)
    }
  }
}

/** 倒した敵が落とした物。拾うまで、その場に残る */
export class Drops {
  private drops: Drop[] = []

  constructor (
    private readonly physics: PhysicsWorld, private readonly heightAt: (x: number, z: number) => number, private readonly random: () => number
  ) {}

  /** 落ちた順に並ぶ */
  get active (): readonly Drop[] {
    return this.drops
  }

  /** origin のまわりの、yaw を中心とした扇の上に落とす */
  scatter (pieces: readonly LootPiece[], origin: Vec3, yaw: number, { from, to }: Loot['scatter']): void {
    const { toss, fan, limit } = DROPS
    const start = { ...origin, y: origin.y + toss.from }
    pieces.forEach((piece, i) => {
      const angle = yaw + (i - (pieces.length - 1) / 2) * fan.step + (this.random() - 0.5) * fan.jitter
      const landing = this.findLanding(origin, angle, lerp(from, to, this.random()))
      this.drops.push(new Drop(piece, start, landing, this.random() * TAU))
    })
    this.drops = this.drops.slice(-limit)
  }

  /** 歩いて行ける所に落ちるよう、地面をたどり、壁や段差の手前で止める */
  private findLanding (origin: Vec3, angle: number, distance: number): Vec3 {
    const { stride, radius, rise } = DROPS.path
    const raise = ({ x, y, z }: Vec3): Vec3 => ({ x, y: y + rise + radius, z })
    let place = this.onFloor(origin.x, origin.z, origin.y)
    for (let left = distance; left > 0; left -= stride) {
      const step = Math.min(stride, left)
      const next = this.onFloor(place.x + Math.sin(angle) * step, place.z + Math.cos(angle) * step, place.y)
      if (Math.abs(next.y - place.y) > rise || this.physics.sweepSphere(raise(place), raise(next), radius) < 1) break
      place = next
    }
    return place
  }

  private onFloor (x: number, z: number, y: number): Vec3 {
    const floor = this.physics.floorHeight(x, z, y + DROPS.path.rise * 1.5)
    return { x, y: Math.max(floor ?? -Infinity, this.heightAt(x, z)), z }
  }

  hold (): void {
    this.drops.forEach((drop) => drop.hold())
  }

  update (dt: number): void {
    this.drops.forEach((drop) => drop.advance(dt))
  }

  remove (drop: Drop): void {
    this.drops = this.drops.filter((each) => each !== drop)
  }

  clear (): void {
    this.drops = []
  }
}
