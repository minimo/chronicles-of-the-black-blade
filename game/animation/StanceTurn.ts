import { Quaternion, Vector3 } from 'three'
import { clamp, smoothstep } from '../core/math'
import type { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

interface StanceTurnSettings {
  /** 体が回っている間に、足を踏み替え始める開き (rad) */
  from: number
  /** 回り終えてから足をそろえるまでの時間 (秒) と、そのままにしておく開き (rad) */
  settleDelay: number
  settled: number
  /** 体の向きから足が遅れてよい限界 (rad)。急に回ったときは、これを超える分だけ足も回す */
  limit: number
  /** 片足を踏み替える時間 (秒) と、足を上げる高さ (m) */
  duration: number
  lift: number
}

const UP = new Vector3(0, 1, 0)

/** 立ったまま向きを変えるとき、両足を地面に残し、体との開きが大きくなった方から片足ずつ踏み替える */
export class StanceTurn {
  /** 足ごとの、体の向きに対する遅れ (rad) */
  private readonly lags: number[]
  /** 踏み替えている足と、踏み替え始めたときの遅れ */
  private stepping: number | null = null
  private lagFrom = 0
  private elapsed = 0
  /** 体が回り終えてからの時間 */
  private still = 0
  private readonly turn = new Quaternion()
  private readonly foot = new Vector3()

  constructor (
    private readonly skeleton: Skeleton,
    private readonly legs: readonly Chain[],
    private readonly settings: StanceTurnSettings
  ) {
    this.lags = legs.map(() => 0)
  }

  cancel (): void {
    this.lags.fill(0)
    this.stepping = null
  }

  /** turned はこのコマで体が回った角度。足を動かしたら true を返す */
  apply (dt: number, pose: Pose, turned: number): boolean {
    const { limit, duration, lift } = this.settings
    this.still = Math.abs(turned) > 1e-4 ? 0 : this.still + dt
    this.lags.forEach((lag, i) => { this.lags[i] = clamp(lag - turned, -limit, limit) })
    if (this.stepping === null) this.chooseStep()

    let raised = 0
    if (this.stepping !== null) {
      this.elapsed += dt
      const time = clamp(this.elapsed / duration, 0, 1)
      this.lags[this.stepping] = this.lagFrom * (1 - smoothstep(0, 1, time))
      raised = Math.sin(time * Math.PI) * lift
    }
    if (raised === 0 && this.lags.every((lag) => Math.abs(lag) < 1e-4)) {
      this.stepping = null
      return false
    }

    this.skeleton.update(pose)
    this.legs.forEach((leg, i) => {
      this.turn.setFromAxisAngle(UP, this.lags[i]!)
      this.foot.copy(this.skeleton.positions[leg.end]!).applyQuaternion(this.turn)
      if (i === this.stepping) this.foot.y += raised
      // reach は足首の向きを保つ。つま先も地面に残るよう、先に向きを戻しておく
      this.skeleton.rotations[leg.end]!.premultiply(this.turn)
      this.skeleton.reach(pose, leg, this.foot)
    })
    if (this.elapsed >= duration) this.stepping = null
    return true
  }

  private chooseStep (): void {
    const { from, settleDelay, settled } = this.settings
    const amounts = this.lags.map(Math.abs)
    const widest = amounts.indexOf(Math.max(...amounts))
    if (amounts[widest]! < (this.still > settleDelay ? settled : from)) return
    this.stepping = widest
    this.lagFrom = this.lags[widest]!
    this.elapsed = 0
  }
}
