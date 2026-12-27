import { Matrix4, Quaternion, Vector3 } from 'three'
import { localToWorld, wrapAngle } from '../core/math'
import { holdsAt, type Hold, type LadderPose } from '../systems/ladder'
import type { Vec3 } from '../types'
import type { MotionSet } from './MotionSet'
import type { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

/** 握った手の、握りの中心、柄の向き (親指の側)、指の付け根の向き。基準姿勢で手首から測った値 */
export interface HandShape {
  grip: Vector3
  handle: Vector3
  finger: Vector3
}

export interface LadderClimbSettings {
  /** 腰を落とす深さ、掛かっている足の側へ寄せる幅、梯子へ近づける長さ (m) */
  sink: number
  sway: number
  near: number
  /** 上体を梯子へ傾ける角度、伸ばす手の側へひねる角度、顔を上げる角度 (rad) */
  lean: number
  twist: number
  look: number
  /** 足の裏を横木に掛けるときのつま先の上がりと、膝を外へ開く角度 (rad) */
  toe: number
  splay: number
  /** 縦木を握る手の、内への向き。0 で真っすぐ奥、1 で45度 */
  wrap: number
}

const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)

interface Foot {
  leg: Chain
  upper: number
  /** 基準姿勢での、足の指の付け根の真下から見た足首の位置 */
  ankle: Vector3
}

/**
 * 梯子を上り下りする姿勢。立ち姿の手足を、縦木と横木へ届かせる。
 * 掛ける位置は、体の当たり判定と同じ進み具合から決まるため、止まっても逆へ動いても、手足が梯子の上を滑らない
 */
export class LadderClimb {
  private readonly spine: number[]
  private readonly head: number
  private readonly feet: Foot[]
  private readonly hands: { arm: Chain, grip: Vector3, inverse: Quaternion }[]
  private readonly turn = new Quaternion()
  private readonly current = new Quaternion()
  private readonly target = new Vector3()
  private readonly basis = new Matrix4()
  private readonly up = new Vector3()
  private readonly out = new Vector3()
  private readonly side = new Vector3()

  constructor (
    motions: MotionSet, private readonly skeleton: Skeleton, hands: readonly [HandShape, HandShape], private readonly settings: LadderClimbSettings
  ) {
    this.spine = ['Spine02', 'Spine01', 'Spine'].map((bone) => motions.indexOf(bone))
    this.head = motions.indexOf('Head')
    this.feet = ['Left', 'Right'].map((name) => {
      const leg = skeleton.chain(`${name}UpLeg`, `${name}Leg`, `${name}Foot`)
      const toe = skeleton.restPositions[motions.indexOf(`${name}ToeBase`)]!
      return { leg, upper: leg.upper, ankle: skeleton.restPositions[leg.end]!.clone().sub(new Vector3(toe.x, 0, toe.z)) }
    })
    this.hands = ['Left', 'Right'].map((name, i) => {
      const { grip, handle, finger } = hands[i]!
      return { arm: skeleton.chain(`${name}Arm`, `${name}ForeArm`, `${name}Hand`), grip, inverse: this.facing(handle, finger, new Quaternion()).invert() }
    })
  }

  /** pose は、梯子に掛かっていないときの立ち姿。position と yaw は体の足元 */
  apply (pose: Pose, { ladder, station }: LadderPose, position: Vec3, yaw: number): void {
    const { skeleton, settings } = this
    const { feet, hands } = holdsAt(ladder, station)
    const toLocal = ({ point }: Hold, out: Vector3) => {
      const world = localToWorld(point, ladder.foot, ladder.yaw)
      const dx = world.x - position.x
      const dz = world.z - position.z
      return out.set(dx * Math.cos(yaw) - dz * Math.sin(yaw), world.y - position.y, dx * Math.sin(yaw) + dz * Math.cos(yaw))
    }
    const heading = wrapAngle(ladder.yaw - yaw)
    // 体重は、低い方の足に掛かる。下の足が左右で入れ替わるのに合わせ、腰と肩を揺らす
    const held = Math.min(feet[0].weight, feet[1].weight)
    const gripped = Math.max(hands[0].weight, hands[1].weight)
    const reaching = Math.max(-1, Math.min(1, (hands[0].point[1] - hands[1].point[1]) / ladder.spacing))

    pose.root.y -= settings.sink * held
    pose.root.x += settings.sway * reaching * held
    pose.root.z += settings.near * gripped
    skeleton.update(pose)
    for (const bone of this.spine) {
      this.rotate(pose, bone, X_AXIS, (settings.lean / this.spine.length) * gripped)
      // 左手が上なら、左の肩を前へ出す
      this.rotate(pose, bone, Y_AXIS, (-settings.twist / this.spine.length) * reaching * gripped)
    }
    this.rotate(pose, this.head, Y_AXIS, settings.twist * reaching * gripped)
    this.rotate(pose, this.head, X_AXIS, -(settings.lean + settings.look) * gripped)

    this.feet.forEach(({ leg, upper, ankle }, i) => {
      const hold = feet[i]!
      if (hold.weight <= 0) return
      const { current, turn, target } = this
      this.rotate(pose, upper, Y_AXIS, (i === 0 ? settings.splay : -settings.splay) * hold.weight)
      turn.setFromAxisAngle(X_AXIS, -settings.toe * hold.weight).premultiply(this.current.setFromAxisAngle(Y_AXIS, heading))
      toLocal(hold, target).add(this.out.copy(ankle).applyQuaternion(turn))
      target.lerpVectors(skeleton.positions[leg.end]!, target, hold.weight)
      skeleton.turnOf(leg.end, current)
      turn.copy(current.slerp(turn, hold.weight))
      skeleton.reach(pose, leg, target)
      skeleton.setTurn(pose, leg.end, turn)
      skeleton.update(pose)
    })
    this.hands.forEach(({ arm, grip, inverse }, i) => {
      const hold = hands[i]!
      if (hold.weight <= 0) return
      const { current, turn, target, up, out } = this
      // 親指を上に、指の付け根を奥の内寄りへ向けて、縦木を握る
      up.set(0, 1, ladder.lean).applyAxisAngle(Y_AXIS, heading).normalize()
      out.set(i === 0 ? -settings.wrap : settings.wrap, 0, 1).applyAxisAngle(Y_AXIS, heading)
      this.facing(up, out, turn).multiply(inverse)
      skeleton.turnOf(arm.end, current)
      turn.copy(current.slerp(turn, hold.weight))
      toLocal(hold, target).sub(out.copy(grip).applyQuaternion(turn))
      target.lerpVectors(skeleton.positions[arm.end]!, target, hold.weight)
      skeleton.reach(pose, arm, target)
      skeleton.setTurn(pose, arm.end, turn)
      skeleton.update(pose)
    })
  }

  /** handle を Y、finger に近い方向を Z とする向き */
  private facing (handle: Vector3, finger: Vector3, out: Quaternion): Quaternion {
    const y = this.side.copy(handle).normalize()
    const z = finger.clone().addScaledVector(y, -finger.dot(y)).normalize()
    return out.setFromRotationMatrix(this.basis.makeBasis(new Vector3().crossVectors(y, z), y, z))
  }

  private rotate (pose: Pose, bone: number, axis: Vector3, angle: number): void {
    const { skeleton, turn } = this
    turn.setFromAxisAngle(axis, angle).multiply(skeleton.rotations[bone]!)
    skeleton.setRotation(pose, bone, turn)
    skeleton.update(pose)
  }
}
