import { Group, Mesh, Quaternion, Vector3, type MeshStandardMaterial } from 'three'
import { EFFECTS } from '../../data/effects'
import { HOUND } from '../../data/hound'
import { HOUND_ANIMATION as ANIMATION } from '../../data/houndAnimation'
import { Inertia } from '../animation/Inertia'
import { Locomotion, type Leg } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { Skeleton } from '../animation/Skeleton'
import { SkinnedModel } from '../animation/SkinnedModel'
import { clamp, damp, smoothstep, wrapAngle } from '../core/math'
import type { HoundPose } from './Hound'

const LEGS = ['frontL', 'frontR', 'hindL', 'hindR'] as const
const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)

/** 狼の見た目。演技を選んでつなぎ、視線と体のしなりを重ねる */
export class HoundView {
  readonly object = new Group()
  private readonly model: SkinnedModel | null = null
  private readonly materials: MeshStandardMaterial[] = []
  private readonly skeleton: Skeleton
  private readonly locomotion: Locomotion
  private readonly inertia: Inertia
  private readonly pose: Pose
  private readonly legs: Leg[]
  private readonly bones: Record<'chest' | 'pelvis' | 'neck' | 'head', number>
  private key = ''
  private lastStateTime = 0
  private previousYaw: number | null = null
  private look = 0
  private stalk = 0
  private spine = 0
  private roll = 0
  private readonly turn = new Quaternion()
  private readonly feet: { position: Vector3, rotation: Quaternion }[]

  /** モデルを渡さなければ、姿勢の計算だけを行う */
  constructor (private readonly motions: MotionSet, source?: Group) {
    const count = motions.bones.length
    this.skeleton = new Skeleton(motions)
    this.pose = new Pose(count)
    this.inertia = new Inertia(count)
    const { restPositions } = this.skeleton
    this.legs = LEGS.map((leg) => {
      const chain = this.skeleton.chain(`${leg}_upper`, `${leg}_lower`, `${leg}_cannon`)
      return { ...chain, pivot: restPositions[chain.end]!.z - restPositions[0]!.z }
    })
    this.feet = LEGS.map(() => ({ position: new Vector3(), rotation: new Quaternion() }))
    this.locomotion = new Locomotion(motions, this.skeleton, this.legs, ANIMATION)
    this.bones = {
      chest: motions.indexOf('chest'), pelvis: motions.indexOf('pelvis'),
      neck: motions.indexOf('neck'), head: motions.indexOf('head')
    }
    if (!source) return
    this.model = new SkinnedModel(source, motions)
    this.model.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      // 被弾の発光を個体ごとに変えるため、材質だけは共有しない
      const material = (node.material as MeshStandardMaterial).clone()
      material.roughness = 1
      node.material = material
      this.materials.push(material)
    })
    this.object.add(this.model.object)
  }

  update (dt: number, hound: HoundPose): void {
    const yawRate = this.previousYaw === null || dt <= 0 ? 0 : wrapAngle(hound.yaw - this.previousYaw) / dt
    this.previousYaw = hound.yaw
    this.compose(dt, hound, yawRate)
    this.skeleton.update(this.pose)
    this.bendBody(dt, hound, yawRate)
    this.turnHead(dt, hound)

    const sinking = hound.state === 'dead'
      ? smoothstep(HOUND.corpseTime, HOUND.corpseTime + 1.5, hound.stateTime)
      : 0
    this.object.visible = sinking < 1
    this.object.position.set(hound.position.x, hound.position.y - sinking * 0.6, hound.position.z)
    this.object.rotation.y = hound.yaw
    this.model?.apply(this.pose)

    const flash = clamp(1 - hound.sinceHit / EFFECTS.hitFlashTime, 0, 1)
    for (const material of this.materials) material.emissive.setRGB(flash * 0.2, flash * 0.1, flash * 0.05)
  }

  dispose (): void {
    // 形と画像は全個体で共有しているため、ここでは個体の材質だけを解放する
    this.materials.forEach((material) => material.dispose())
    this.object.removeFromParent()
  }

  private compose (dt: number, hound: HoundPose, yawRate: number): void {
    const { motions, pose, locomotion, inertia } = this
    const { state, stateTime } = hound
    const acting = state === 'attack' || state === 'stagger' || state === 'dead'
    const speed = acting ? 0 : Math.max(hound.speed, Math.abs(yawRate) * ANIMATION.turnStep)
    locomotion.advance(dt, speed)
    if (state === 'attack') motions.sample('attack', stateTime, pose)
    else if (state === 'dead') motions.sample('dead', stateTime, pose)
    else if (state === 'stagger') motions.sample(hound.hitFromLeft ? 'hitLeft' : 'hitRight', this.hitTime(hound), pose)
    else locomotion.sample(dt, ANIMATION.gaits, pose)

    const key = acting ? state : 'move'
    if (key !== this.key || (acting && stateTime < this.lastStateTime)) {
      inertia.begin(pose, ANIMATION.blend[key], ANIMATION.maxCarrySpeed)
    }
    this.key = key
    this.lastStateTime = stateTime
    inertia.apply(pose, dt)
  }

  private hitTime ({ stateTime, staggerTime, hitFromLeft }: HoundPose): number {
    const { peak } = ANIMATION.hit
    if (stateTime < peak) return stateTime
    const rest = this.motions.clip(hitFromLeft ? 'hitLeft' : 'hitRight').duration - peak
    return peak + (stateTime - peak) * Math.min(1, rest / Math.max(0.01, staggerTime - peak))
  }

  /** 足先を地面に残したまま、曲がる内側へ胴をしならせる */
  private bendBody (dt: number, hound: HoundPose, yawRate: number): void {
    const { bend } = ANIMATION
    const free = hound.state !== 'dead' && hound.state !== 'stagger'
    const spine = free ? clamp(yawRate * bend.spine, -bend.maxSpine, bend.maxSpine) : 0
    const roll = free ? clamp(-yawRate * hound.speed * bend.roll, -bend.maxRoll, bend.maxRoll) : 0
    this.spine = damp(this.spine, spine, bend.damping, dt)
    this.roll = damp(this.roll, roll, bend.damping, dt)
    if (Math.abs(this.spine) + Math.abs(this.roll) < 0.002) return

    const { skeleton, pose, legs, feet, bones } = this
    legs.forEach((leg, i) => {
      feet[i]!.position.copy(skeleton.positions[leg.end]!)
      feet[i]!.rotation.copy(skeleton.rotations[leg.end]!)
    })
    this.rotate(0, Z_AXIS, this.roll)
    this.rotate(bones.chest, Y_AXIS, this.spine)
    this.rotate(bones.pelvis, Y_AXIS, -this.spine)
    legs.forEach((leg, i) => {
      skeleton.reach(pose, leg, feet[i]!.position)
      skeleton.setRotation(pose, leg.end, feet[i]!.rotation)
      skeleton.update(pose)
    })
  }

  private turnHead (dt: number, hound: HoundPose): void {
    const { look, stalk } = ANIMATION
    const { bones } = this
    const watching = hound.lookYaw !== null && hound.state !== 'dead' && hound.state !== 'stagger'
    // 飛びかかった後は、噛みつく演技をそのまま見せる
    const leaping = hound.state === 'attack' && hound.stateTime > HOUND.attack.windup
    const yaw = watching && !leaping ? clamp(wrapAngle(hound.lookYaw! - hound.yaw), -look.maxYaw, look.maxYaw) : 0
    this.look = damp(this.look, yaw, look.damping, dt)
    this.stalk = damp(this.stalk, hound.state === 'circle' || hound.state === 'alert' ? 1 : 0, stalk.damping, dt)
    if (Math.abs(this.look) + this.stalk < 0.002) return
    this.rotate(bones.neck, X_AXIS, this.stalk * stalk.neck)
    this.rotate(bones.neck, Y_AXIS, this.look * look.neck)
    this.rotate(bones.head, X_AXIS, this.stalk * stalk.head)
    this.rotate(bones.head, Y_AXIS, this.look * (1 - look.neck))
  }

  /** 体の前後左右の軸で骨を回す */
  private rotate (bone: number, axis: Vector3, angle: number): void {
    const { skeleton, pose, turn } = this
    turn.setFromAxisAngle(axis, angle).multiply(skeleton.rotations[bone]!)
    skeleton.setRotation(pose, bone, turn)
    skeleton.update(pose)
  }
}
