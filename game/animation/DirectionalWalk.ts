import { Vector3 } from 'three'
import { clamp, damp } from '../core/math'
import type { MotionSet } from './MotionSet'
import { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

/** 体の向きに対する進む向き。x は体の左、z は体の前 */
const DIRECTIONS = {
  forward: { x: 0, z: 1 },
  back: { x: 0, z: -1 },
  left: { x: 1, z: 0 },
  right: { x: -1, z: 0 }
} as const
type Direction = keyof typeof DIRECTIONS

interface DirectionalWalkSettings {
  clips: Record<Direction, string>
  /** 1秒あたりの歩行周期の数の範囲 */
  cadence: { min: number, max: number }
  /** 演技の歩幅に対する、伸ばしてよい割合 */
  maxStride: number
  velocityDamping: number
  directionDamping: number
  /** 進む向きに対して左右に、両足を離しておく距離 */
  footGap: number
}

/** 脚と、その先のつま先の骨 */
export interface Leg extends Chain {
  toe: number
}

interface Walk {
  clip: string
  duration: number
  /** 1周期で進む距離 */
  stride: number
  x: number
  z: number
  weight: number
  /** 足ごとの、進む向きに振れる範囲の中心 */
  centers: number[]
  /** 右足から見た左足の位置の平均 */
  apart: { x: number, z: number }
  /** 1周期の間の、足ごとの位置 */
  track: Vector3[][]
}

/** 足の運びを調べるために1周期を分ける数 */
const SAMPLES = 32
/** 逆向きへの切り返しとみなす、向きの差の余弦 */
const OPPOSITE = -0.3

/**
 * 体の向きを変えずに、前後左右へ歩く。
 * 4方向の演技を同じ位相で混ぜる。足の前後の振れは「歩幅の何割か」に直してから実際の速度を掛けるため、
 * 斜めでも、どの速さでも、接地した足は地面に対して止まって見える。
 */
export class DirectionalWalk {
  private readonly walks: Walk[]
  private readonly layer: Pose
  private readonly feet: Vector3[]
  private readonly foot = new Vector3()
  private phase = 0
  private x = 0
  private z = 0
  /** 両足を離すために加えている距離と、左足を置く側 */
  private spread = 0
  private side = 1
  private readonly lifts: number[]

  constructor (
    private readonly motions: MotionSet,
    private readonly skeleton: Skeleton,
    private readonly legs: readonly Leg[],
    private readonly settings: DirectionalWalkSettings
  ) {
    this.layer = new Pose(motions.bones.length)
    this.feet = legs.map(() => new Vector3())
    this.lifts = legs.map(() => 0)
    this.walks = (Object.keys(DIRECTIONS) as Direction[]).map((direction) => this.measure(settings.clips[direction], DIRECTIONS[direction]))
  }

  private measure (clip: string, { x, z }: { x: number, z: number }): Walk {
    const { duration, speed = 0 } = this.motions.clip(clip)
    const reaches = this.legs.map(() => ({ min: Infinity, max: -Infinity }))
    const track: Vector3[][] = []
    const apart = { x: 0, z: 0 }
    for (let i = 0; i < SAMPLES; i++) {
      this.skeleton.update(this.motions.sample(clip, (i / SAMPLES) * duration, this.layer))
      const feet = this.legs.map(({ end }) => this.skeleton.positions[end]!.clone())
      feet.forEach((foot, leg) => {
        const reach = foot.x * x + foot.z * z
        reaches[leg]!.min = Math.min(reaches[leg]!.min, reach)
        reaches[leg]!.max = Math.max(reaches[leg]!.max, reach)
      })
      const [left, right] = feet as [Vector3, Vector3]
      apart.x += (left.x - right.x) / SAMPLES
      apart.z += (left.z - right.z) / SAMPLES
      track.push(feet)
    }
    const centers = reaches.map(({ min, max }) => (min + max) / 2)
    return { clip, duration, stride: speed * duration, x, z, weight: 0, centers, apart, track }
  }

  /** 歩き始める。x と z は体から見た速度、feet は今の両足 (左、右) の位置。足の位置と高さが最も近い瞬間から演じる */
  start (x: number, z: number, feet: readonly Vector3[]): void {
    this.x = x
    this.z = z
    this.aim(1)
    this.spread = 0
    let nearest = Infinity
    for (let i = 0; i < SAMPLES; i++) {
      const gap = feet.reduce((sum, position, leg) => {
        this.foot.set(0, 0, 0)
        for (const { track, weight } of this.walks) this.foot.addScaledVector(track[i]![leg]!, weight)
        return sum + this.foot.distanceToSquared(position)
      }, 0)
      if (gap >= nearest) continue
      nearest = gap
      this.phase = i / SAMPLES
    }
  }

  /** 今の歩きと逆の向きか。足の振れが反転するため、始め直した方が自然につながる */
  opposes (x: number, z: number): boolean {
    return this.x * x + this.z * z < OPPOSITE * Math.hypot(this.x, this.z) * Math.hypot(x, z)
  }

  sample (dt: number, x: number, z: number, out: Pose): Pose {
    const { settings: { cadence: range, maxStride, velocityDamping, directionDamping }, walks, feet, foot, lifts, layer, skeleton } = this
    this.x = damp(this.x, x, velocityDamping, dt)
    this.z = damp(this.z, z, velocityDamping, dt)
    this.aim(1 - Math.exp(-directionDamping * dt))

    const speed = Math.hypot(this.x, this.z)
    const natural = walks.reduce((sum, { stride, weight }) => sum + stride * weight, 0)
    const cadence = clamp(speed / natural, range.min, range.max)
    this.phase = (this.phase + cadence * dt) % 1
    // 1周期で実際に進む距離
    const travel = Math.min(1 / cadence, (natural * maxStride) / Math.max(speed, 1e-3))
    const travelX = this.x * travel
    const travelZ = this.z * travel

    feet.forEach((position) => position.set(0, 0, 0))
    lifts.fill(0)
    let total = 0
    for (const walk of walks) {
      const { clip, duration, stride, weight, centers } = walk
      if (weight < 0.001) continue
      total += weight
      this.motions.sample(clip, this.phase * duration, layer)
      if (total === weight) out.copy(layer)
      else out.blend(layer, weight / total)
      skeleton.update(layer)
      this.legs.forEach(({ end, toe }, leg) => {
        lifts[leg] = Math.max(lifts[leg]!, this.heightOf(toe) * Math.min(1, weight * 2))
        foot.copy(skeleton.positions[end]!)
        const swing = foot.x * walk.x + foot.z * walk.z - centers[leg]!
        foot.x += (travelX / stride - walk.x) * swing
        foot.z += (travelZ / stride - walk.z) * swing
        feet[leg]!.addScaledVector(foot, weight)
      })
    }
    this.separate(dt)
    skeleton.update(out)
    this.legs.forEach((leg, i) => {
      const target = feet[i]!.divideScalar(total)
      // 足を上げている時間は向きごとに違い、平均すると振り出す足が地面を擦る。最も高く上げる演技に合わせる
      const toe = this.heightOf(leg.toe) + target.y - skeleton.positions[leg.end]!.y
      target.y += Math.max(0, lifts[i]! - toe)
      skeleton.reach(out, leg, target)
    })
    return out
  }

  private heightOf (bone: number): number {
    return this.skeleton.positions[bone]!.y - this.skeleton.restPositions[bone]!.y
  }

  /** 進む向きに対して左右に、両足の通り道を離す */
  private separate (dt: number): void {
    const { settings: { footGap, directionDamping }, feet } = this
    const speed = Math.hypot(this.x, this.z)
    if (speed < 1e-3) return
    const acrossX = this.z / speed
    const acrossZ = -this.x / speed
    const gap = this.walks.reduce((sum, { apart, weight }) => sum + (apart.x * acrossX + apart.z * acrossZ) * weight, 0)
    // 左右の入れ替わる境目で向きが揺れても、足を置く側がすぐに変わらないようにする
    if (gap * this.side < -footGap / 5) this.side = -this.side
    this.spread = damp(this.spread, Math.max(0, footGap - gap * this.side) * this.side, directionDamping, dt)
    feet.forEach((position, leg) => {
      const shift = (leg === 0 ? 0.5 : -0.5) * this.spread
      position.x += acrossX * shift
      position.z += acrossZ * shift
    })
  }

  /** 混ぜる割合を、今の進む向きへ ratio だけ近づける */
  private aim (ratio: number): void {
    const sum = Math.abs(this.x) + Math.abs(this.z)
    if (sum < 1e-3) return
    for (const walk of this.walks) {
      const goal = Math.max(0, this.x * walk.x + this.z * walk.z) / sum
      walk.weight += (goal - walk.weight) * ratio
    }
  }
}
