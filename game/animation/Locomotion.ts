import { Vector3 } from 'three'
import { clamp, damp, lerp } from '../core/math'
import type { MotionSet } from './MotionSet'
import type { PlantedStance } from './PlantedStance'
import { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

export interface Gait {
  clip: string
  /** この演技をそのまま使う速さ (m/s) */
  speed: number
  /** 1秒あたりの歩行周期の数 */
  cadence: number
}

/** 速度に応じた歩行の混ぜ方 */
export interface GaitBlend {
  lower: Gait
  upper: Gait
  weight: number
  cadence: number
}

export function blendGaits (gaits: readonly Gait[], speed: number): GaitBlend {
  const last = gaits.length - 1
  const found = gaits.findIndex((gait) => gait.speed >= speed)
  const index = clamp(found < 0 ? last : found, 1, last)
  const lower = gaits[index - 1]!
  const upper = gaits[index]!
  const weight = clamp((speed - lower.speed) / (upper.speed - lower.speed), 0, 1)
  return { lower, upper, weight, cadence: lerp(lower.cadence, upper.cadence, weight) }
}

export interface Leg extends Chain {
  /** 歩幅を伸び縮みさせる中心。根元の骨から見た前後の位置 (m) */
  pivot: number
}

/** これより遅ければ止まっているとみなす (m/s)。物理計算に残る微小な揺れを、足の動きにしない */
const STILL = 0.02

interface LocomotionSettings {
  /** 演技の歩幅を伸び縮みさせてよい範囲と、実際の速さに合わせる早さ */
  stride: { min: number, max: number, damping: number }
  speedDamping: number
}

/** 速さに合う歩行の演技を、足の運びをそろえて混ぜる */
export class Locomotion {
  /** 滑らかにした速さ */
  speed = 0
  /** 立ち姿など、歩行の周期と関係なく進む時刻 */
  idleTime = 0
  private phase = 0
  /** 歩幅を合わせる速さ。段差や障害物での1コマだけの変化を、足の動きに出さない */
  private pace = 0
  private readonly layer: Pose
  private readonly foot = new Vector3()

  constructor (
    private readonly motions: MotionSet,
    private readonly skeleton: Skeleton,
    private readonly legs: readonly Leg[],
    private readonly settings: LocomotionSettings
  ) {
    this.layer = new Pose(motions.bones.length)
  }

  advance (dt: number, speed: number): void {
    const target = speed < STILL ? 0 : speed
    this.speed = damp(this.speed, target, this.settings.speedDamping, dt)
    this.pace = damp(this.pace, target, this.settings.stride.damping, dt)
    if (target === 0 && this.speed < STILL) this.speed = 0
    this.idleTime += dt
  }

  /** 足が滑らないよう、歩幅を実際に進んでいる速さに合わせる。idleTime は立ち姿の時刻 */
  sample (dt: number, gaits: readonly Gait[], out: Pose, idleTime = this.idleTime, stance?: PlantedStance): Pose {
    const { layer, settings: { stride } } = this
    const { lower, upper, weight, cadence } = blendGaits(gaits, this.speed)
    this.phase = (this.phase + cadence * dt) % 1
    const lowerLength = this.sampleGait(lower.clip, idleTime, out)
    // 足を置き直すのは立ち姿だけ。歩行の足運びと混ぜてから補正すると、踏み出した足が戻ってしまう
    if (lowerLength === 0 && weight < 1) stance?.apply(out)
    const length = lerp(lowerLength, this.sampleGait(upper.clip, idleTime, layer), weight)
    out.blend(layer, weight)
    // 立ち姿の足の開きは歩幅ではない。立ち姿が混ざる分だけ補正を弱め、止まれば何もしない
    const walking = lowerLength > 0 ? 1 : weight
    if (walking > 0) this.scaleStride(out, lerp(1, clamp(this.pace / cadence / length, stride.min, stride.max), walking))
    return out
  }

  /** 1周期で進む距離を返す。立ち姿なら 0 */
  private sampleGait (name: string, idleTime: number, out: Pose): number {
    const { duration, speed } = this.motions.clip(name)
    this.motions.sample(name, speed ? this.phase * duration : idleTime, out)
    return (speed ?? 0) * duration
  }

  private scaleStride (pose: Pose, scale: number): void {
    const { skeleton, foot } = this
    skeleton.update(pose)
    for (const leg of this.legs) {
      const pivot = pose.root.z + leg.pivot
      foot.copy(skeleton.positions[leg.end]!)
      foot.z = pivot + (foot.z - pivot) * scale
      skeleton.reach(pose, leg, foot)
    }
  }
}
