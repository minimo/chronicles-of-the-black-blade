import { Group, Quaternion, Vector3, type MeshStandardMaterial } from 'three'
import type { Walker } from '../../data/audio'
import { Inertia } from '../animation/Inertia'
import { Locomotion, type Gait, type Leg } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { Skeleton } from '../animation/Skeleton'
import type { FootHeights } from '../animation/FootSensor'
import { clamp, damp, wrapAngle } from '../core/math'
import type { EnemyPose } from './Enemy'
import { FoeModel, type EnemyView } from './EnemyView'
import { Footsteps, type Footing } from './Footing'

const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)

export interface QuadrupedAnimation {
  gaits: readonly Gait[]
  stride: { min: number, max: number, damping: number }
  speedDamping: number
  /** その場で向きを変えるときも足を踏み替えるよう、旋回を歩く速さに換算する (m) */
  turnStep: number
  blend: { move: number, attack: number, stagger: number, dead: number }
  maxCarrySpeed: number
  /** 被弾の発光の強さ */
  flash: number
  look: { maxYaw: number, neck: number, damping: number }
  stalk: { neck: number, head: number, damping: number }
  bend: { spine: number, maxSpine: number, roll: number, maxRoll: number, damping: number }
}

export interface QuadrupedRig {
  /** 脚ごとの、根元、中ほど、先の骨 */
  legs: readonly (readonly [string, string, string])[]
  chest: string
  pelvis: string
  neck: string
  head: string
  /** 足音を立てるつま先の骨と、着いたとみなす高さ、足音が最も強くなる速さ (m/s) */
  steps: { walker: Walker, toes: readonly string[], heights: FootHeights, fullStride: number }
}

/** 移動ではない演技。blend は、姿勢の差を消す時間の種類 */
export interface Act {
  clip: string
  time: number
  blend: 'attack' | 'stagger' | 'dead'
}

/** 四足の獣の見た目。演技を選んでつなぎ、視線と体のしなりを重ねる */
export abstract class QuadrupedView implements EnemyView {
  readonly object = new Group()
  protected readonly model: FoeModel | null = null
  private readonly skeleton: Skeleton
  private readonly locomotion: Locomotion
  private readonly footsteps: Footsteps | null = null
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
  constructor (
    protected readonly motions: MotionSet, private readonly rig: QuadrupedRig, private readonly animation: QuadrupedAnimation, source?: Group,
    protected readonly footing?: Footing, adapt?: (material: MeshStandardMaterial) => void
  ) {
    const count = motions.bones.length
    this.skeleton = new Skeleton(motions)
    this.pose = new Pose(count)
    this.inertia = new Inertia(count)
    const { restPositions } = this.skeleton
    this.legs = rig.legs.map((names) => {
      const chain = this.skeleton.chain(...names)
      return { ...chain, pivot: restPositions[chain.end]!.z - restPositions[0]!.z }
    })
    this.feet = rig.legs.map(() => ({ position: new Vector3(), rotation: new Quaternion() }))
    this.locomotion = new Locomotion(motions, this.skeleton, this.legs, animation)
    this.bones = {
      chest: motions.indexOf(rig.chest), pelvis: motions.indexOf(rig.pelvis), neck: motions.indexOf(rig.neck), head: motions.indexOf(rig.head)
    }
    if (footing) {
      const { walker, toes, heights } = rig.steps
      this.footsteps = new Footsteps(this.skeleton, walker, toes.map((toe) => [motions.indexOf(toe)]), heights, footing)
    }
    if (!source) return
    this.model = new FoeModel(source, motions, adapt)
    this.object.add(this.model.object)
  }

  /** 移動ではない演技を選ぶ。移動中なら null */
  protected abstract actOf (enemy: EnemyPose): Act | null
  /** 相手から目を離さず、頭を下げて構えているか */
  protected abstract isStalking (enemy: EnemyPose): boolean
  /** 視線と体のしなりを重ねてよいか。大きな動きの演技はそのまま見せる */
  protected abstract isLoose (enemy: EnemyPose): boolean

  protected gaitsOf (_enemy: EnemyPose): readonly Gait[] {
    return this.animation.gaits
  }

  update (dt: number, enemy: EnemyPose): void {
    const yawRate = this.previousYaw === null || dt <= 0 ? 0 : wrapAngle(enemy.yaw - this.previousYaw) / dt
    this.previousYaw = enemy.yaw
    this.compose(dt, enemy, yawRate)
    this.skeleton.update(this.pose)
    if (enemy.state !== 'dead') this.footsteps?.update(enemy.position, enemy.yaw, clamp(enemy.speed / this.rig.steps.fullStride, 0.1, 1))
    this.bendBody(dt, enemy, yawRate)
    this.turnHead(dt, enemy)
    this.object.visible = true
    this.object.position.set(enemy.position.x, enemy.position.y, enemy.position.z)
    this.object.rotation.set(0, enemy.yaw, 0, 'YXZ')
    this.model?.apply(this.pose)
    this.model?.flash(enemy.sinceHit, this.animation.flash)
  }

  dispose (): void {
    this.model?.dispose()
    this.object.removeFromParent()
  }

  private compose (dt: number, enemy: EnemyPose, yawRate: number): void {
    const { motions, pose, locomotion, inertia, animation } = this
    const act = this.actOf(enemy)
    locomotion.advance(dt, act ? 0 : Math.max(enemy.speed, Math.abs(yawRate) * animation.turnStep))
    if (act) motions.sample(act.clip, act.time, pose)
    else locomotion.sample(dt, this.gaitsOf(enemy), pose)

    const key = act ? act.clip : 'move'
    if (key !== this.key || (act && enemy.stateTime < this.lastStateTime)) {
      inertia.begin(pose, animation.blend[act ? act.blend : 'move'], animation.maxCarrySpeed)
    }
    this.key = key
    this.lastStateTime = enemy.stateTime
    inertia.apply(pose, dt)
  }

  /** 足先を地面に残したまま、曲がる内側へ胴をしならせる */
  private bendBody (dt: number, enemy: EnemyPose, yawRate: number): void {
    const { bend } = this.animation
    const free = this.isLoose(enemy)
    const spine = free ? clamp(yawRate * bend.spine, -bend.maxSpine, bend.maxSpine) : 0
    const roll = free ? clamp(-yawRate * enemy.speed * bend.roll, -bend.maxRoll, bend.maxRoll) : 0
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

  private turnHead (dt: number, enemy: EnemyPose): void {
    const { look, stalk } = this.animation
    const { bones } = this
    const watching = enemy.lookYaw !== null && this.isLoose(enemy)
    const yaw = watching ? clamp(wrapAngle(enemy.lookYaw! - enemy.yaw), -look.maxYaw, look.maxYaw) : 0
    this.look = damp(this.look, yaw, look.damping, dt)
    this.stalk = damp(this.stalk, this.isStalking(enemy) ? 1 : 0, stalk.damping, dt)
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

/** ひるみの演技の時刻。のけぞるまではそのままの速さで見せ、残りの時間に合わせて立ち直る */
export function hitTime (stateTime: number, staggerTime: number, peak: number, duration: number): number {
  if (stateTime < peak) return stateTime
  return peak + (stateTime - peak) * Math.min(1, (duration - peak) / Math.max(0.01, staggerTime - peak))
}
