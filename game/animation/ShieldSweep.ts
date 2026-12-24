import { Quaternion, Vector3 } from 'three'
import { smoothstep } from '../core/math'
import type { MotionSet } from './MotionSet'
import type { Pose } from './Pose'
import type { Skeleton } from './Skeleton'

export interface ShieldSweepSettings {
  /** 払い切る時刻と、構えに戻る時刻 (秒) */
  peak: number
  settle: number
  /** 上体を盾の側へひねる角度、腕を開く角度、持ち上げる角度 (rad) */
  twist: number
  open: number
  lift: number
}

const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)

/** 盾で攻撃を外へ払う動き。構えの姿勢に重ね、足は動かさない */
export class ShieldSweep {
  private readonly spine: number[]
  private readonly head: number
  private readonly arm: number
  private readonly turn = new Quaternion()

  constructor (motions: MotionSet, private readonly skeleton: Skeleton, private readonly settings: ShieldSweepSettings) {
    this.spine = ['Spine02', 'Spine01', 'Spine'].map((bone) => motions.indexOf(bone))
    this.head = motions.indexOf('Head')
    this.arm = motions.indexOf('LeftArm')
  }

  /** time は弾いてからの時間 (秒) */
  apply (pose: Pose, time: number): void {
    const { peak, settle, twist, open, lift } = this.settings
    const weight = smoothstep(0, peak, time) * (1 - smoothstep(peak * 1.5, settle, time))
    if (weight <= 0) return
    const { skeleton, spine, head, arm } = this
    skeleton.update(pose)
    // 左が正。盾は左手にある
    for (const bone of spine) this.rotate(pose, bone, Y_AXIS, (twist / spine.length) * weight)
    // 顔は相手に向けたままにする
    this.rotate(pose, head, Y_AXIS, -twist * weight * 0.8)
    this.rotate(pose, arm, Y_AXIS, open * weight)
    this.rotate(pose, arm, X_AXIS, -lift * weight)
  }

  private rotate (pose: Pose, bone: number, axis: Vector3, angle: number): void {
    const { skeleton, turn } = this
    turn.setFromAxisAngle(axis, angle).multiply(skeleton.rotations[bone]!)
    skeleton.setRotation(pose, bone, turn)
    skeleton.update(pose)
  }
}
