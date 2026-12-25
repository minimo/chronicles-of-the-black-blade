import { Group, Quaternion, Vector3 } from 'three'
import { FOOT_HEIGHTS, GROUND_FIT } from '../../data/heroAnimation'
import { VILLAGER } from '../../data/people'
import { VILLAGER_ANIMATION as ANIMATION } from '../../data/villagerAnimation'
import { GroundFit } from '../animation/GroundFit'
import { Inertia } from '../animation/Inertia'
import { Locomotion, type Gait } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { Skeleton, type Chain } from '../animation/Skeleton'
import { SkinnedModel } from '../animation/SkinnedModel'
import { StanceStep } from '../animation/StanceStep'
import { StanceTurn } from '../animation/StanceTurn'
import { clamp, damp, wrapAngle } from '../core/math'
import type { Vec3 } from '../types'
import { Footsteps, type Footing } from './Footing'
import type { VillagerPose } from './Villager'

type Key = keyof typeof ANIMATION.blend

const UP = new Vector3(0, 1, 0)
const SIDE = new Vector3(1, 0, 0)

/** 集落の住人の見た目。立ち姿、歩き、仕事、会話の身振りをつなぎ、近くの相手へ顔を向ける */
export class VillagerView {
  readonly object = new Group()
  readonly skeleton: Skeleton
  private readonly model: SkinnedModel | null = null
  private readonly pose: Pose
  private readonly inertia: Inertia
  private readonly locomotion: Locomotion
  private readonly gaits: Gait[]
  private readonly step: StanceStep
  private readonly turn: StanceTurn
  private readonly legs: Chain[]
  private readonly feet: Vector3[]
  /** 立ち止まる演技ごとの、両足の位置 */
  private readonly stances = new Map<Key, Vector3[]>()
  private readonly neck: number
  private readonly head: number
  private readonly rotation = new Quaternion()
  private readonly nod = new Quaternion()
  private readonly axis = new Vector3()
  /** 地面に合わせた、画面に出す姿勢 */
  private readonly shown: Pose
  private readonly fit: GroundFit | null = null
  private readonly footsteps: Footsteps | null = null
  private key: Key | null = null
  private keyTime = 0
  private lastYaw: number | null = null
  /** 槌を持つ手の高さと、下がり始めてから下がった距離 (m) */
  private readonly hand: number
  private handHeight = 0
  private handFell = 0
  private lookYaw = 0
  private lookPitch = 0

  /** モデルを渡さなければ、姿勢の計算だけを行う */
  constructor (private readonly motions: MotionSet, source?: Group, footing?: Footing, private readonly onHammer?: (position: Vec3) => void) {
    const count = motions.bones.length
    this.skeleton = new Skeleton(motions)
    this.pose = new Pose(count)
    this.shown = new Pose(count)
    this.inertia = new Inertia(count)
    this.neck = motions.indexOf('neck')
    this.head = motions.indexOf('Head')
    this.hand = motions.indexOf('RightHand')
    const { skeleton } = this
    this.legs = ['Left', 'Right'].map((side) => skeleton.chain(`${side}UpLeg`, `${side}Leg`, `${side}Foot`))
    this.feet = this.legs.map(() => new Vector3())
    // 演技より少しゆっくり歩かせる。歩幅と足の運びの両方を、同じ割合で落とす
    const { duration, speed = VILLAGER.walkSpeed } = motions.clip('walk')
    const cadence = Math.sqrt(VILLAGER.walkSpeed / speed) / duration
    this.gaits = [{ clip: 'idle', speed: 0, cadence }, { clip: 'walk', speed: VILLAGER.walkSpeed, cadence }]
    this.locomotion = new Locomotion(motions, skeleton, this.legs.map((leg) => ({ ...leg, pivot: 0 })), ANIMATION)
    this.step = new StanceStep(skeleton, this.legs, ANIMATION.step)
    this.turn = new StanceTurn(skeleton, this.legs, ANIMATION.turn)
    if (footing) {
      const feet = ['Left', 'Right'].map((side) => [motions.indexOf(`${side}Foot`), motions.indexOf(`${side}ToeBase`)])
      this.fit = new GroundFit(skeleton, this.legs, footing.groundHeight, GROUND_FIT)
      this.footsteps = new Footsteps(skeleton, 'villager', feet, FOOT_HEIGHTS.human, footing)
    }
    if (!source) return
    this.model = new SkinnedModel(source, motions)
    this.object.add(this.model.object)
  }

  update (dt: number, villager: VillagerPose): void {
    const { skeleton, pose, locomotion } = this
    skeleton.update(pose)
    this.legs.forEach(({ end }, i) => this.feet[i]!.copy(skeleton.positions[end]!))
    const turned = wrapAngle(villager.yaw - (this.lastYaw ?? villager.yaw))
    this.lastYaw = villager.yaw
    locomotion.advance(dt, villager.speed)

    const key = this.choose(villager)
    this.keyTime = key === this.key ? this.keyTime + dt : 0
    if (key === 'walk') locomotion.sample(dt, this.gaits, pose)
    else this.motions.sample(key, key === 'idle' ? locomotion.idleTime : this.keyTime, pose)
    if (key !== this.key) {
      this.inertia.begin(pose, this.key === null ? 0 : ANIMATION.blend[key], ANIMATION.maxCarrySpeed)
      this.turn.cancel()
      if (key === 'walk' || this.key === null) this.step.cancel()
      else this.step.begin(this.feet)
      this.key = key
    }
    this.inertia.apply(pose, dt)
    if (key !== 'walk') {
      const placed = this.step.apply(dt, pose, this.stanceOf(key), turned) || this.turn.apply(dt, pose, turned)
      if (placed) this.inertia.correct(pose)
    }
    if (key === 'work') this.strike(villager.position)
    this.lookAt(dt, villager, key)

    this.object.position.set(villager.position.x, villager.position.y, villager.position.z)
    this.object.rotation.y = villager.yaw
    skeleton.update(pose)
    this.footsteps?.update(villager.position, villager.yaw, 0.2)
    this.fit?.apply(dt, this.shown.copy(pose), villager.position, villager.yaw, 1)
    this.model?.apply(this.shown)
  }

  private choose ({ activity, speed }: VillagerPose): Key {
    // 歩みが止まるまでは歩きを続け、足を滑らせない
    if (speed > ANIMATION.movingSpeed) return 'walk'
    return activity === 'walk' ? 'idle' : activity
  }

  /** 槌を振り下ろしきった瞬間を知らせる。振り上げてから、手の下がる向きが変わった時とみなす */
  private strike (position: Vec3): void {
    this.skeleton.update(this.pose)
    const height = this.skeleton.positions[this.hand]!.y
    if (height > this.handHeight + 0.0005) {
      if (this.handFell > ANIMATION.hammer.fall) this.onHammer?.(position)
      this.handFell = 0
    } else this.handFell += this.handHeight - height
    this.handHeight = height
  }

  private stanceOf (key: Key): Vector3[] {
    const known = this.stances.get(key)
    if (known) return known
    const skeleton = new Skeleton(this.motions)
    skeleton.update(this.motions.sample(key, 0, new Pose(this.motions.bones.length)))
    const stance = this.legs.map(({ end }) => skeleton.positions[end]!.clone())
    this.stances.set(key, stance)
    return stance
  }

  /** 相手の顔へ、首と頭を分けて向ける。手元を見る仕事の間は向けない */
  private lookAt (dt: number, { position, yaw, look }: VillagerPose, key: Key): void {
    const { maxYaw, giveUp, maxPitch, neck, damping } = ANIMATION.look
    let wantedYaw = 0
    let wantedPitch = 0
    if (look && key !== 'work') {
      const dx = look.x - position.x
      const dz = look.z - position.z
      const angle = wrapAngle(Math.atan2(dx, dz) - yaw)
      if (Math.abs(angle) < giveUp) {
        wantedYaw = clamp(angle, -maxYaw, maxYaw)
        wantedPitch = clamp(Math.atan2(this.eyeLevel(position) - this.eyeLevel(look), Math.hypot(dx, dz)), -maxPitch, maxPitch)
      }
    }
    this.lookYaw = damp(this.lookYaw, wantedYaw, damping, dt)
    this.lookPitch = damp(this.lookPitch, wantedPitch, damping, dt)
    if (Math.abs(this.lookYaw) + Math.abs(this.lookPitch) < 0.002) return
    this.skeleton.update(this.pose)
    this.bend(this.neck, neck)
    this.bend(this.head, 1 - neck)
  }

  private eyeLevel ({ y }: Vec3): number {
    return y + ANIMATION.look.height
  }

  private bend (bone: number, share: number): void {
    const { skeleton, rotation } = this
    rotation.setFromAxisAngle(UP, this.lookYaw * share)
      .multiply(this.nod.setFromAxisAngle(this.axis.copy(SIDE), this.lookPitch * share))
    skeleton.setRotation(this.pose, bone, rotation.multiply(skeleton.rotations[bone]!))
    skeleton.update(this.pose)
  }

  dispose (): void {
    this.object.removeFromParent()
  }
}
