import { Group, type Vector3 } from 'three'
import { MARAUDER_ANIMATION as ANIMATION } from '../../data/foeAnimation'
import { FOOT_HEIGHTS, GROUND_FIT } from '../../data/heroAnimation'
import { MARAUDER } from '../../data/marauder'
import { DirectionalWalk, type Leg } from '../animation/DirectionalWalk'
import { GroundFit } from '../animation/GroundFit'
import { Inertia } from '../animation/Inertia'
import { Locomotion } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { ShieldSweep } from '../animation/ShieldSweep'
import { Skeleton } from '../animation/Skeleton'
import { StanceStep } from '../animation/StanceStep'
import { clamp, smoothstep } from '../core/math'
import type { EnemyPose } from './Enemy'
import { FoeModel, type EnemyView } from './EnemyView'
import { Footsteps, type Footing } from './Footing'
import { hitTime } from './QuadrupedView'

type Blend = keyof typeof ANIMATION.blend

/** 略奪者の見た目。構えたままの横歩きと、剣と盾の演技をつなぐ */
export class MarauderView implements EnemyView {
  readonly object = new Group()
  private readonly model: FoeModel | null = null
  private readonly skeleton: Skeleton
  private readonly pose: Pose
  private readonly inertia: Inertia
  private readonly locomotion: Locomotion
  private readonly guardWalk: DirectionalWalk
  private readonly guardStep: StanceStep
  private readonly sweep: ShieldSweep
  private readonly legs: Leg[]
  private readonly feet: Vector3[]
  private readonly stance: Vector3[]
  /** 地面に合わせた、画面に出す姿勢 */
  private readonly shown: Pose
  private readonly fit: GroundFit | null = null
  private readonly footsteps: Footsteps | null = null
  private key = ''
  private lastStateTime = 0

  /** モデルを渡さなければ、姿勢の計算だけを行う */
  constructor (private readonly motions: MotionSet, source?: Group, footing?: Footing) {
    const count = motions.bones.length
    this.skeleton = new Skeleton(motions)
    this.pose = new Pose(count)
    this.shown = new Pose(count)
    this.inertia = new Inertia(count)
    const { skeleton } = this
    this.legs = ['Left', 'Right'].map((side) => ({
      ...skeleton.chain(`${side}UpLeg`, `${side}Leg`, `${side}Foot`), toe: motions.indexOf(`${side}ToeBase`)
    }))
    this.locomotion = new Locomotion(motions, skeleton, this.legs.map((leg) => ({ ...leg, pivot: 0 })), ANIMATION)
    this.guardWalk = new DirectionalWalk(motions, skeleton, this.legs, ANIMATION.guardWalk)
    this.guardStep = new StanceStep(skeleton, this.legs, ANIMATION.guardStep)
    this.sweep = new ShieldSweep(motions, skeleton, ANIMATION.deflect)
    skeleton.update(motions.sample('guard', 0, this.pose))
    this.stance = this.legs.map(({ end }) => skeleton.positions[end]!.clone())
    this.feet = this.stance.map((position) => position.clone())
    if (footing) {
      this.fit = new GroundFit(skeleton, this.legs, footing.groundHeight, GROUND_FIT)
      this.footsteps = new Footsteps(skeleton, 'marauder', this.legs.map(({ end, toe }) => [end, toe]), FOOT_HEIGHTS.human, footing)
    }
    if (!source) return
    this.model = new FoeModel(source, motions)
    this.object.add(this.model.object)
  }

  update (dt: number, foe: EnemyPose): void {
    this.skeleton.update(this.pose)
    this.legs.forEach(({ end }, i) => this.feet[i]!.copy(this.skeleton.positions[end]!))
    this.locomotion.advance(dt, foe.speed)

    const { key, blend } = this.choose(foe)
    const x = Math.sin(foe.moveAngle)
    const z = Math.cos(foe.moveAngle)
    const restarted = key !== this.key || (key !== 'move' && key !== 'stand' && key !== 'sidestep' && foe.stateTime < this.lastStateTime)
    const turned = key === 'sidestep' && this.guardWalk.opposes(x, z)
    if (key === 'sidestep' && (restarted || turned)) this.guardWalk.start(x, z, this.feet)
    if (key !== this.key) {
      // 歩いて止まるときは、片足ずつ踏み替えて構えの足幅に戻す
      if (key === 'stand') this.guardStep.begin(this.feet)
      else this.guardStep.cancel()
    }
    this.compose(dt, key, foe, x, z)
    if (restarted || turned) this.inertia.begin(this.pose, ANIMATION.blend[blend], ANIMATION.maxCarrySpeed)
    this.key = key
    this.lastStateTime = foe.stateTime
    this.inertia.apply(this.pose, dt)
    if (this.guardStep.apply(dt, this.pose, this.stance)) this.inertia.correct(this.pose)

    const sinking = foe.state === 'dead' ? smoothstep(MARAUDER.corpseTime, MARAUDER.corpseTime + 2, foe.stateTime) : 0
    this.object.visible = sinking < 1
    this.object.position.set(foe.position.x, foe.position.y - sinking * 0.5, foe.position.z)
    this.object.rotation.y = foe.yaw
    this.skeleton.update(this.pose)
    this.footsteps?.update(foe.position, foe.yaw, clamp(foe.speed / 5, 0.15, 1))
    this.fit?.apply(dt, this.shown.copy(this.pose), foe.position, foe.yaw, foe.state === 'dead' ? 0 : 1)
    this.model?.apply(this.shown)
    this.model?.flash(foe.sinceHit, ANIMATION.flash)
  }

  dispose (): void {
    this.model?.dispose()
    this.object.removeFromParent()
  }

  /** 演技の切り替わりを表す名前と、つなぐ時間の種類 */
  private choose ({ state, speed, move }: EnemyPose): { key: string, blend: Blend } {
    switch (state) {
      case 'attack': return { key: move, blend: 'attack' }
      case 'stagger': return { key: 'hurt', blend: 'stagger' }
      case 'guard': return { key: 'guard', blend: 'guard' }
      case 'reel': return { key: 'guardBreak', blend: 'guardBreak' }
      case 'guardHit':
      case 'guardBreak':
      case 'deflect':
      case 'dead':
        return { key: state, blend: state }
      case 'alert': return { key: 'stand', blend: 'stance' }
      case 'circle':
        return speed > ANIMATION.movingSpeed ? { key: 'sidestep', blend: 'walk' } : { key: 'stand', blend: 'stance' }
      default: return { key: 'move', blend: 'move' }
    }
  }

  private compose (dt: number, key: string, foe: EnemyPose, x: number, z: number): void {
    const { motions, pose, locomotion } = this
    const { stateTime, stateLimit, speed } = foe
    if (key === 'move') locomotion.sample(dt, ANIMATION.gaits, pose)
    else if (key === 'sidestep') this.guardWalk.sample(dt, x * speed, z * speed, pose)
    else if (key === 'stand') motions.sample('guard', locomotion.idleTime, pose)
    else if (key === 'guard') {
      // 盾を持ち上げてから、構えの姿勢に落ち着く
      if (stateTime < motions.clip('guardRaise').duration) motions.sample('guardRaise', stateTime, pose)
      else motions.sample('guard', locomotion.idleTime, pose)
    } else if (key === 'deflect') {
      motions.sample('guard', locomotion.idleTime, pose)
      this.sweep.apply(pose, stateTime)
    } else if (key === 'hurt') {
      motions.sample('hurt', hitTime(stateTime, stateLimit, ANIMATION.hitPeak, motions.clip('hurt').duration), pose)
    } else motions.sample(key, stateTime, pose)
  }
}
