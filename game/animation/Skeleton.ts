import { Quaternion, Vector3 } from 'three'
import { clamp } from '../core/math'
import type { MotionSet } from './MotionSet'
import type { BoneMask, Pose } from './Pose'

export interface Chain {
  upper: number
  lower: number
  end: number
  /** 関節が曲がる軸。基準姿勢でのモデル座標の向き */
  hinge: Vector3
}

/** 曲がる軸を決めるときに、基準姿勢の軸を混ぜる強さ。ほぼ伸びた関節でも向きが定まる */
const HINGE_BIAS = 0.1

/**
 * 姿勢から各骨の位置と向きを求め、手足を目標の位置へ届かせる。
 * 座標は足元を原点とするローカル座標。
 */
export class Skeleton {
  readonly positions: Vector3[]
  readonly rotations: Quaternion[]
  readonly restPositions: Vector3[]
  private readonly restRotations: Quaternion[]
  private readonly offsets: Vector3[]
  private readonly q = new Quaternion()
  private readonly scratch = new Quaternion()
  private readonly endRotation = new Quaternion()
  private readonly inverse = new Quaternion()
  private readonly start = new Vector3()
  private readonly reachDirection = new Vector3()
  private readonly pole = new Vector3()
  private readonly hinge = new Vector3()
  private readonly bend = new Vector3()
  private readonly joint = new Vector3()
  private readonly before = new Vector3()
  private readonly after = new Vector3()

  constructor (private readonly motions: MotionSet) {
    const { bones } = motions
    this.restPositions = bones.map(({ position }) => new Vector3(...position))
    this.restRotations = bones.map(({ rotation }) => new Quaternion(...rotation).normalize())
    this.positions = this.restPositions.map((position) => position.clone())
    this.rotations = this.restRotations.map((rotation) => rotation.clone())
    this.offsets = bones.map(({ parent }, i) => parent < 0
      ? new Vector3()
      : this.restPositions[i]!.clone().sub(this.restPositions[parent]!)
        .applyQuaternion(this.restRotations[parent]!.clone().invert()))
  }

  chain (upper: string, lower: string, end: string): Chain {
    const { motions, restPositions } = this
    const bones = { upper: motions.indexOf(upper), lower: motions.indexOf(lower), end: motions.indexOf(end) }
    const hinge = restPositions[bones.lower]!.clone().sub(restPositions[bones.upper]!)
      .cross(restPositions[bones.end]!.clone().sub(restPositions[bones.lower]!)).normalize()
    return { ...bones, hinge }
  }

  mask (weights: Record<string, number>): BoneMask {
    const mask = new Float32Array(this.positions.length)
    for (const [name, weight] of Object.entries(weights)) mask[this.motions.indexOf(name)] = weight
    return mask
  }

  /** 姿勢を読み取り、全身の位置と向きを更新する */
  update (pose: Pose): void {
    const { bones } = this.motions
    for (let i = 0; i < bones.length; i++) {
      const { parent } = bones[i]!
      const rotation = this.rotations[i]!.fromArray(pose.rotations, i * 4)
      if (parent < 0) {
        this.positions[i]!.copy(pose.root)
        continue
      }
      rotation.premultiply(this.rotations[parent]!)
      this.positions[i]!.copy(this.offsets[i]!).applyQuaternion(this.rotations[parent]!).add(this.positions[parent]!)
    }
  }

  /** 基準姿勢からどれだけ回ったか。基準姿勢で決めた向きに掛けると、今の向きになる */
  turnOf (bone: number, out: Quaternion): Quaternion {
    return out.copy(this.restRotations[bone]!).invert().premultiply(this.rotations[bone]!)
  }

  /** 基準姿勢からの回り方で、骨の向きを決める。turnOf の逆 */
  setTurn (pose: Pose, bone: number, turn: Quaternion): void {
    this.setRotation(pose, bone, this.endRotation.copy(turn).multiply(this.restRotations[bone]!))
  }

  /** 骨の向きを直接決める。呼んだ後に update すると子の位置も変わる */
  setRotation (pose: Pose, bone: number, rotation: Quaternion): void {
    const { parent } = this.motions.bones[bone]!
    this.q.copy(rotation)
    if (parent >= 0) this.q.premultiply(this.inverseOf(this.rotations[parent]!))
    this.q.toArray(pose.rotations, bone * 4)
    this.rotations[bone]!.copy(rotation)
  }

  /**
   * 先端が target に届くよう、2本の骨を曲げる。先端の向きは保つ。
   * 曲げる側は、関節の位置ではなく今曲がっている軸から決める。位置で決めると、先端を前後へ動かしたときに膝が逆へ折れる。
   */
  reach (pose: Pose, { upper, lower, end, hinge: restHinge }: Chain, target: Vector3): void {
    const { start, reachDirection, joint, before, after, hinge, bend } = this
    const endRotation = this.endRotation.copy(this.rotations[end]!)
    start.copy(this.positions[upper]!)
    const upperLength = this.offsets[lower]!.length()
    const lowerLength = this.offsets[end]!.length()
    reachDirection.subVectors(target, start)
    const distance = clamp(reachDirection.length(), Math.abs(upperLength - lowerLength) + 0.02, (upperLength + lowerLength) * 0.999)
    reachDirection.normalize()
    hinge.copy(restHinge).applyQuaternion(this.turnOf(upper, this.scratch))
    bend.subVectors(this.positions[lower]!, start).normalize()
      .cross(after.subVectors(this.positions[end]!, this.positions[lower]!).normalize())
    // 逆へ折れている姿勢は、基準姿勢の軸で正しい側へ戻す
    if (bend.dot(hinge) < 0) bend.set(0, 0, 0)
    bend.addScaledVector(hinge, HINGE_BIAS)
    this.pole.crossVectors(reachDirection, bend).normalize()
    const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance)
    joint.copy(start).addScaledVector(reachDirection, along)
      .addScaledVector(this.pole, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)))

    before.subVectors(this.positions[lower]!, start).normalize()
    after.subVectors(joint, start).normalize()
    this.setRotation(pose, upper, this.scratch.setFromUnitVectors(before, after).multiply(this.rotations[upper]!))
    // 上の骨と一緒に回った後の、下の骨の向き
    this.rotations[lower]!.fromArray(pose.rotations, lower * 4).premultiply(this.rotations[upper]!)
    before.copy(this.offsets[end]!).applyQuaternion(this.rotations[lower]!).normalize()
    after.copy(start).addScaledVector(reachDirection, distance).sub(joint).normalize()
    this.setRotation(pose, lower, this.scratch.setFromUnitVectors(before, after).multiply(this.rotations[lower]!))
    this.setRotation(pose, end, endRotation)
    this.update(pose)
  }

  private inverseOf (rotation: Quaternion): Quaternion {
    return this.inverse.copy(rotation).invert()
  }
}
