import { Group, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import { FOOT_HEIGHTS, GROUND_FIT } from '../../data/heroAnimation'
import { VILLAGER } from '../../data/routines'
import { HAND_TOOLS, VILLAGER_ANIMATION as ANIMATION } from '../../data/villagerAnimation'
import { GroundFit } from '../animation/GroundFit'
import { Inertia } from '../animation/Inertia'
import { Locomotion, type Gait } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { Pose, type BoneMask } from '../animation/Pose'
import { Skeleton, type Chain } from '../animation/Skeleton'
import { SkinnedModel } from '../animation/SkinnedModel'
import { StanceStep } from '../animation/StanceStep'
import { StanceTurn } from '../animation/StanceTurn'
import { clamp, damp, smoothstep, wrapAngle } from '../core/math'
import type { Vec3 } from '../types'
import { Footsteps, type Footing } from './Footing'
import type { VillagerPose } from './Villager'
import { isFlesh } from './VillagerSkin'

type Key = keyof typeof ANIMATION.blend
/** 一打ごとに音や粒を出す仕事 */
export type Work = 'work' | 'till' | 'chop' | 'scatter' | 'draw'

const UP = new Vector3(0, 1, 0)
const SIDE = new Vector3(1, 0, 0)
const standing = (key: Key): boolean => key === 'idle' || key === 'talk' || key === 'wait'

/** 集落の住人の見た目。立ち姿、歩き、仕事、休む姿をつなぎ、近くの相手へ顔を向ける */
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
  /** このコマで打ち込んだ仕事 */
  struck: Work | null = null
  /** 荷を両腕に抱えているか */
  bearing = false
  private bearingWeight = 0
  private readonly bearingPose: Pose
  private readonly arms: BoneMask
  private readonly gesture: Pose
  private readonly talking: BoneMask
  private readonly carryingRight: BoneMask
  private readonly carryingLeft: BoneMask
  private readonly folded: BoneMask
  /** 腰掛けや寝台へ移る前の位置と向きから、残っている差 */
  private readonly slide = new Vector3()
  private slideYaw = 0
  private slideLeft = 0
  private readonly shownAt = new Vector3()
  private shownYaw = 0
  private resting: boolean | null = null
  /** 体に作り付けの道具 */
  private readonly fixtures: Object3D[] = []
  private key: Key | null = null
  private keyTime = 0
  private lastYaw: number | null = null
  /** 槌を持つ手の高さと、下がり始めてから下がった距離 (m) */
  private readonly fists: [number, number]
  private handHeight = 0
  private handFell = 0
  private lookYaw = 0
  private lookPitch = 0

  /** モデルを渡さなければ、姿勢の計算だけを行う */
  constructor (private readonly motions: MotionSet, source?: Group, footing?: Footing, private readonly size = 1, private readonly idle = 'idle') {
    const count = motions.bones.length
    this.skeleton = new Skeleton(motions)
    this.pose = new Pose(count)
    this.shown = new Pose(count)
    this.inertia = new Inertia(count)
    this.neck = motions.indexOf('neck')
    this.head = motions.indexOf('Head')
    this.fists = [motions.indexOf('LeftHand'), motions.indexOf('RightHand')]
    const { skeleton } = this
    this.gesture = new Pose(count)
    const gesture = ANIMATION.gesture
    const upper = (left: number, right: number) => skeleton.mask({
      Spine02: gesture.spine, Spine01: gesture.spine, Spine: gesture.spine, neck: gesture.head, Head: gesture.head,
      LeftShoulder: left, LeftArm: left, LeftForeArm: left, LeftHand: left,
      RightShoulder: right, RightArm: right, RightForeArm: right, RightHand: right
    })
    this.talking = upper(gesture.left, gesture.right)
    this.carryingRight = upper(gesture.left, 0)
    this.carryingLeft = upper(0, gesture.left)
    this.folded = upper(1, 1)
    const { shoulder, arm } = HAND_TOOLS.bearing
    this.bearingPose = motions.sample('bear', 0, new Pose(count))
    this.arms = skeleton.mask(Object.fromEntries(['Left', 'Right'].flatMap((side) =>
      [[`${side}Shoulder`, shoulder], [`${side}Arm`, arm], [`${side}ForeArm`, arm], [`${side}Hand`, arm]])))
    this.legs = ['Left', 'Right'].map((side) => skeleton.chain(`${side}UpLeg`, `${side}Leg`, `${side}Foot`))
    this.feet = this.legs.map(() => new Vector3())
    // 演技より少しゆっくり歩かせる。歩幅と足の運びの両方を、同じ割合で落とす
    const { duration, speed = VILLAGER.walkSpeed } = motions.clip('walk')
    const cadence = Math.sqrt(VILLAGER.walkSpeed / speed) / duration
    this.gaits = [{ clip: idle, speed: 0, cadence }, { clip: 'walk', speed: VILLAGER.walkSpeed, cadence }]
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
    this.object.scale.setScalar(size)
    this.object.traverse((node) => { if (node instanceof Mesh && !isFlesh(node)) this.fixtures.push(node) })
  }

  update (dt: number, villager: VillagerPose): void {
    const { skeleton, pose, locomotion } = this
    skeleton.update(pose)
    this.legs.forEach(({ end }, i) => this.feet[i]!.copy(skeleton.positions[end]!))
    const turned = wrapAngle(villager.yaw - (this.lastYaw ?? villager.yaw))
    this.lastYaw = villager.yaw
    // 背の高さに合わせて歩幅が変わる分、足の運びを変える
    locomotion.advance(dt, villager.speed / this.size)

    const key = this.choose(villager)
    const before = this.keyTime
    this.keyTime = key === this.key ? this.keyTime + dt : 0
    this.struck = this.beatBetween(key, before, this.keyTime)
    const resting = villager.bedside !== null
    if (key === 'walk') locomotion.sample(dt, this.gaits, pose)
    else if (standing(key)) {
      this.motions.sample(this.idle, locomotion.idleTime, pose)
      // 会話や腕組みで腰が落ちたり、両脚が開いたりしないよう、上体だけを重ねる
      if (key !== 'idle') {
        const mask = key === 'wait' ? this.folded
          : villager.tool === 'basket' ? this.carryingLeft : villager.tool ? this.carryingRight : this.talking
        pose.blend(this.motions.sample(key, this.keyTime, this.gesture), 1, mask)
      }
    } else this.motions.sample(key, this.keyTime, pose)
    if (key !== this.key) {
      this.inertia.begin(pose, this.key === null ? 0 : ANIMATION.blend[key], ANIMATION.maxCarrySpeed)
      this.turn.cancel()
      if (key === 'walk' || resting || this.key === null) this.step.cancel()
      else if (!standing(key) || !standing(this.key)) this.step.begin(this.feet)
      this.key = key
    }
    this.inertia.apply(pose, dt)
    if (key !== 'walk' && !resting) {
      const placed = this.step.apply(dt, pose, this.stanceOf(key), turned) || this.turn.apply(dt, pose, turned)
      if (placed) this.inertia.correct(pose)
    }
    if (key === 'work' && this.hammered()) this.struck = 'work'
    this.embrace(dt)
    this.lookAt(dt, villager, key)

    this.settle(dt, villager, resting)
    for (const fixture of this.fixtures) fixture.visible = villager.tool === 'hammer' && !resting
    skeleton.update(pose)
    if (!resting) this.footsteps?.update(villager.position, villager.yaw, 0.2)
    this.fit?.apply(dt, this.shown.copy(pose), villager.position, villager.yaw, resting ? 0 : 1)
    this.model?.apply(this.shown)
  }

  private choose ({ activity, speed }: VillagerPose): Key {
    // 歩みが止まるまでは歩きを続け、足を滑らせない
    if (speed > ANIMATION.movingSpeed) return 'walk'
    return activity === 'walk' ? 'idle' : activity
  }

  /** 両手のワールド座標。update の後に呼ぶ */
  hands (): [Vector3, Vector3] {
    this.object.updateMatrixWorld()
    const [left, right] = this.fists
    return [this.object.localToWorld(this.skeleton.positions[left]!.clone()), this.object.localToWorld(this.skeleton.positions[right]!.clone())]
  }

  /** 腰掛けや寝台との間では、体を滑らかに移す */
  private settle (dt: number, { position, yaw }: VillagerPose, resting: boolean): void {
    const { object, shownAt, slide } = this
    if (this.resting !== null && this.resting !== resting && shownAt.distanceTo(slide.set(position.x, position.y, position.z)) < 4) {
      slide.subVectors(shownAt, slide)
      this.slideYaw = wrapAngle(this.shownYaw - yaw)
      this.slideLeft = 1
    }
    this.resting = resting
    this.slideLeft = Math.max(0, this.slideLeft - dt / ANIMATION.settle)
    const remain = smoothstep(0, 1, this.slideLeft)
    object.position.set(position.x, position.y, position.z)
    if (remain > 0) object.position.addScaledVector(slide, remain)
    object.rotation.y = yaw + this.slideYaw * remain
    shownAt.copy(object.position)
    this.shownYaw = object.rotation.y
  }

  /** 荷を抱える腕の形を、歩きに重ねる */
  private embrace (dt: number): void {
    this.bearingWeight = damp(this.bearingWeight, this.bearing ? 1 : 0, HAND_TOOLS.bearing.easing, dt)
    if (this.bearingWeight < 0.01) return
    const { x, y, z } = this.pose.root
    this.pose.blend(this.bearingPose, this.bearingWeight, this.arms)
    this.pose.root.set(x, y, z)
  }

  /** 前のコマからの間に、道具の当たる時刻を過ぎたか。縄は、手を引き下ろすたびに数える */
  private beatBetween (key: Key, from: number, to: number): Work | null {
    if (key !== 'till' && key !== 'chop' && key !== 'scatter' && key !== 'draw') return null
    const { duration, beat = 0.3 } = this.motions.clip(key)
    const count = (time: number) => Math.floor((time - beat) / duration)
    return to > from && count(to) > count(from) ? key : null
  }

  /** 槌を振り下ろしきったか。振り上げてから、手の下がる向きが変わった時とみなす */
  private hammered (): boolean {
    this.skeleton.update(this.pose)
    const height = this.skeleton.positions[this.fists[1]]!.y
    const landed = height > this.handHeight + 0.0005 && this.handFell > ANIMATION.hammer.fall
    if (height > this.handHeight + 0.0005) this.handFell = 0
    else this.handFell += this.handHeight - height
    this.handHeight = height
    return landed
  }

  private stanceOf (key: Key): Vector3[] {
    if (standing(key)) key = 'idle'
    const known = this.stances.get(key)
    if (known) return known
    const skeleton = new Skeleton(this.motions)
    skeleton.update(this.motions.sample(key === 'idle' ? this.idle : key, 0, new Pose(this.motions.bones.length)))
    const stance = this.legs.map(({ end }) => skeleton.positions[end]!.clone())
    this.stances.set(key, stance)
    return stance
  }

  /** 相手の顔へ、首と頭を分けて向ける。手元を見る仕事の間と、眠る間は向けない */
  private lookAt (dt: number, { position, yaw, look }: VillagerPose, key: Key): void {
    const { maxYaw, giveUp, maxPitch, neck, damping, seated } = ANIMATION.look
    let wantedYaw = 0
    let wantedPitch = 0
    if (look && !ANIMATION.absorbed.includes(key)) {
      const dx = look.x - position.x
      const dz = look.z - position.z
      const angle = wrapAngle(Math.atan2(dx, dz) - yaw)
      if (Math.abs(angle) < giveUp) {
        let facing = key === 'sit' || key === 'chat' ? seated : 0
        if (standing(key)) {
          // 普段の立ち姿と身振りで既に振り向いた分を差し引く
          this.skeleton.update(this.pose)
          const ahead = this.axis.set(0, 0, 1).applyQuaternion(this.skeleton.turnOf(this.head, this.rotation))
          facing = Math.atan2(ahead.x, ahead.z)
        }
        wantedYaw = clamp(angle - facing, -maxYaw, maxYaw)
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
