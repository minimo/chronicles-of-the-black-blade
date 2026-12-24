import { Vector3 } from 'three'

/** 骨ごとの混ぜる割合 */
export type BoneMask = Float32Array

/** 全身の姿勢。向きは親の骨に対する値、root は足元を原点とする腰の位置 */
export class Pose {
  readonly rotations: Float32Array
  readonly root = new Vector3()

  constructor (readonly bones: number) {
    this.rotations = new Float32Array(bones * 4)
    for (let i = 3; i < this.rotations.length; i += 4) this.rotations[i] = 1
  }

  copy (other: Pose): this {
    this.rotations.set(other.rotations)
    this.root.copy(other.root)
    return this
  }

  /** other の姿勢へ weight だけ近づける。mask があれば骨ごとの割合を掛け、腰の位置は根元の骨の割合に従う */
  blend (other: Pose, weight: number, mask?: BoneMask): this {
    if (weight <= 0) return this
    const a = this.rotations
    const b = other.rotations
    for (let bone = 0; bone < this.bones; bone++) {
      const t = weight * (mask ? mask[bone]! : 1)
      if (t <= 0) continue
      const i = bone * 4
      const dot = a[i]! * b[i]! + a[i + 1]! * b[i + 1]! + a[i + 2]! * b[i + 2]! + a[i + 3]! * b[i + 3]!
      const tb = dot < 0 ? -t : t
      const x = a[i]! * (1 - t) + b[i]! * tb
      const y = a[i + 1]! * (1 - t) + b[i + 1]! * tb
      const z = a[i + 2]! * (1 - t) + b[i + 2]! * tb
      const w = a[i + 3]! * (1 - t) + b[i + 3]! * tb
      const scale = 1 / (Math.hypot(x, y, z, w) || 1)
      a[i] = x * scale
      a[i + 1] = y * scale
      a[i + 2] = z * scale
      a[i + 3] = w * scale
    }
    this.root.lerp(other.root, weight * (mask ? mask[0]! : 1))
    return this
  }
}
