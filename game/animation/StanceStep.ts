import { Vector3 } from 'three'
import { clamp, smoothstep } from '../core/math'
import type { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

const UP = new Vector3(0, 1, 0)

interface StanceStepSettings {
  /** 片足を踏み替える時間と、もう片方が動き出すまでの時間 (秒) */
  duration: number
  delay: number
  /** 足を上げる高さと、その高さまで上げる移動距離 (m) */
  lift: number
  liftDistance: number
}

/** 足幅の違う姿勢へ移るとき、両足を地面に擦らせず、片足ずつ持ち上げて踏み替える */
export class StanceStep {
  private readonly from: Vector3[]
  private readonly foot = new Vector3()
  private first = 0
  private elapsed = Infinity

  constructor (
    private readonly skeleton: Skeleton,
    private readonly legs: readonly Chain[],
    private readonly settings: StanceStepSettings
  ) {
    this.from = legs.map(() => new Vector3())
  }

  /** feet は今の両足の位置。浮いている方の足から踏み替える */
  begin (feet: readonly Vector3[]): void {
    feet.forEach((position, i) => this.from[i]!.copy(position))
    this.first = this.from[0]!.y > this.from[1]!.y ? 0 : 1
    this.elapsed = 0
  }

  cancel (): void {
    this.elapsed = Infinity
  }

  /**
   * pose の足を、踏み替えの途中の位置へ動かす。goals は落ち着いた後の両足の位置。動かしたら true を返す。
   * turned はこのコマで体が回った角度。踏み替える前の足を、体と一緒に回さず地面に残す
   */
  apply (dt: number, pose: Pose, goals: readonly Vector3[], turned = 0): boolean {
    const { duration, delay, lift, liftDistance } = this.settings
    if (this.elapsed > duration + delay) return false
    this.elapsed += dt
    this.skeleton.update(pose)
    this.legs.forEach((leg, i) => {
      const from = this.from[i]!.applyAxisAngle(UP, -turned)
      const goal = goals[i]!
      const time = clamp((this.elapsed - (i === this.first ? 0 : delay)) / duration, 0, 1)
      const height = lift * Math.min(1, Math.hypot(goal.x - from.x, goal.z - from.z) / liftDistance)
      this.foot.lerpVectors(from, goal, smoothstep(0, 1, time))
      this.foot.y += Math.sin(time * Math.PI) * height
      this.skeleton.reach(pose, leg, this.foot)
    })
    return true
  }
}
