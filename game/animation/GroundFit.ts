import { Quaternion, Vector3 } from 'three'
import { clamp, damp } from '../core/math'
import type { Vec3 } from '../types'
import type { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

/** その場所の地面の高さ。fromY より下で最も高い面を返し、無ければ null */
export type GroundHeight = (x: number, z: number, fromY: number) => number | null

interface GroundFitSettings {
  /** 足を上げ下げする上限 (m)。これより離れた面は、段差の縁とみなして追わない */
  maxOffset: number
  /** 腰を下げる上限 (m) */
  maxDrop: number
  /** 足の裏を地面の傾きに合わせる上限 (rad) */
  maxTilt: number
  damping: number
}

/** 地面を探し始める高さと、足の裏の傾きを測る前後の幅 (m) */
const PROBE = { above: 0.55, reach: 0.11 }
const SIDE = new Vector3(1, 0, 0)

/**
 * 平らな地面用の演技を、坂や段差に合わせる。
 * 足ごとに真下の地面の高さを調べ、低い側へ腰を落として、両足を地面に届かせる。
 */
export class GroundFit {
  private readonly offsets: number[]
  private readonly tilts: number[]
  private drop = 0
  private readonly feet: { position: Vector3, rotation: Quaternion }[]
  private readonly tilt = new Quaternion()

  constructor (
    private readonly skeleton: Skeleton, private readonly legs: readonly Chain[], private readonly groundHeight: GroundHeight,
    private readonly settings: GroundFitSettings
  ) {
    this.offsets = legs.map(() => 0)
    this.tilts = legs.map(() => 0)
    this.feet = legs.map(() => ({ position: new Vector3(), rotation: new Quaternion() }))
  }

  /**
   * pose を書き換え、skeleton もその姿勢にする。呼ぶ前に、skeleton を pose に合わせておく。
   * weight は合わせる割合。宙にいる間や転がっている間は 0 にする
   */
  apply (dt: number, pose: Pose, position: Vec3, yaw: number, weight: number): void {
    const { skeleton, legs, feet, offsets, tilts, settings } = this
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    legs.forEach(({ end }, i) => {
      const foot = feet[i]!
      foot.position.copy(skeleton.positions[end]!)
      foot.rotation.copy(skeleton.rotations[end]!)
      let offset = 0
      let tilt = 0
      if (weight > 0) {
        const x = position.x + cos * foot.position.x + sin * foot.position.z
        const z = position.z - sin * foot.position.x + cos * foot.position.z
        // 足首ではなく、足の裏の中ほどを調べる
        const front = this.heightFrom(position.y, x + sin * PROBE.reach * 2, z + cos * PROBE.reach * 2)
        const back = this.heightFrom(position.y, x, z)
        offset = ((front + back) / 2) * weight
        tilt = clamp(Math.atan2(back - front, PROBE.reach * 2), -settings.maxTilt, settings.maxTilt) * weight
      }
      offsets[i] = damp(offsets[i]!, offset, settings.damping, dt)
      tilts[i] = damp(tilts[i]!, tilt, settings.damping, dt)
    })
    this.drop = damp(this.drop, clamp(Math.min(...offsets), -settings.maxDrop, 0), settings.damping, dt)
    if (Math.abs(this.drop) + Math.max(...offsets.map(Math.abs)) + Math.max(...tilts.map(Math.abs)) < 0.004) return

    pose.root.y += this.drop
    skeleton.update(pose)
    legs.forEach((leg, i) => {
      const { position: target, rotation } = feet[i]!
      target.y += offsets[i]!
      skeleton.reach(pose, leg, target)
      skeleton.setRotation(pose, leg.end, rotation.premultiply(this.tilt.setFromAxisAngle(SIDE, tilts[i]!)))
    })
    skeleton.update(pose)
  }

  /** 足元の高さから見た地面の高さ。遠すぎる面は、足元と同じ高さとして扱う */
  private heightFrom (base: number, x: number, z: number): number {
    const height = this.groundHeight(x, z, base + PROBE.above)
    if (height === null || Math.abs(height - base) > this.settings.maxOffset) return 0
    return height - base
  }
}
