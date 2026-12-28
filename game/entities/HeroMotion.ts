import type { Vector3 } from 'three'
import { ATTACKS, type AttackId } from '../../data/combat'
import { HERO_ANIMATION as ANIMATION } from '../../data/heroAnimation'
import { DirectionalWalk, type Leg } from '../animation/DirectionalWalk'
import { Inertia } from '../animation/Inertia'
import { LadderClimb } from '../animation/LadderClimb'
import { Locomotion } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { PlantedStance } from '../animation/PlantedStance'
import { Pose, type BoneMask } from '../animation/Pose'
import { ShieldSweep } from '../animation/ShieldSweep'
import type { Skeleton } from '../animation/Skeleton'
import { StanceStep } from '../animation/StanceStep'
import { StanceTurn } from '../animation/StanceTurn'
import { damp, smoothstep, wrapAngle } from '../core/math'
import { HANDS } from './heroRig'
import type { PlayerPose } from './Player'

/** 魔術と、物に触れる動作の演技の名前 */
const CAST_CLIPS = { bolt: 'castBolt', barrier: 'castBarrier', heal: 'castHeal' } as const

const GUARD_WALK = 'guard/walk'
const GUARD_STAND = 'guard/stand'

/**
 * 主人公の行動に合う演技を選び、つなぎ目のない1つの姿勢にまとめる。
 * 攻撃の判定中と回避は行動の経過時間をそのまま演技の時刻に使う。
 */
export class HeroMotion {
  readonly pose: Pose
  private readonly inertia: Inertia
  private readonly layer: Pose
  private readonly upperBody: BoneMask
  private readonly shieldArm: BoneMask
  private readonly armedReady: Pose
  private readonly armedStance: PlantedStance
  private readonly shieldPulled: Pose
  private readonly locomotion: Locomotion
  private readonly legs: Leg[]
  private readonly guardWalk: DirectionalWalk
  private readonly guardStep: StanceStep
  private readonly guardTurn: StanceTurn
  private readonly sweep: ShieldSweep
  private readonly ladder: LadderClimb
  /** 直前のコマで見えていた両足の位置と、構えて止まったときの両足の位置 */
  private readonly feet: Vector3[]
  private readonly guardStance: Vector3[]
  private lastYaw: number | null = null
  private key = ''
  private lastActionTime = 0
  private lastAction: PlayerPose['action'] = 'move'
  private guardRaised = false
  /** ガードしたまま歩いているか。歩きが途切れてからの時間 */
  private guardWalking = false
  private guardPaused = 0
  /** 抜刀して立つ演技の時刻 */
  private armedTime = 0
  /** 急に止まる演技の経過時間。使っていなければ無限大 */
  private stopping = Infinity
  /** 移動の入力が途切れてからの時間 */
  private released = 0
  /** 地面を離れてからの時間と、落下の姿勢を混ぜる割合 */
  private airborne = 0
  private air = 0
  private landing: { clip: 'land' | 'hardLand', time: number } | null = null
  private fallSpeed = 0
  /** 走りながら軽く着地してからの時間 */
  private absorbing = Infinity

  constructor (private readonly motions: MotionSet, private readonly skeleton: Skeleton) {
    const count = motions.bones.length
    this.pose = new Pose(count)
    this.layer = new Pose(count)
    this.inertia = new Inertia(count)
    this.upperBody = skeleton.mask(ANIMATION.upperBody)
    const { shieldArm, shieldPull } = ANIMATION.combo
    this.shieldArm = skeleton.mask(shieldArm)
    this.armedReady = motions.sample('armedIdle', 0, new Pose(count))
    this.shieldPulled = motions.sample(shieldPull.clip, shieldPull.time, new Pose(count))
    this.legs = ['Left', 'Right'].map((side) => ({
      ...skeleton.chain(`${side}UpLeg`, `${side}Leg`, `${side}Foot`), toe: motions.indexOf(`${side}ToeBase`)
    }))
    this.locomotion = new Locomotion(motions, skeleton, this.legs.map((leg) => ({ ...leg, pivot: 0 })), ANIMATION)
    this.armedStance = new PlantedStance(skeleton, this.legs, this.armedReady, ANIMATION.armedIdle.footOffsets)
    this.guardWalk = new DirectionalWalk(motions, skeleton, this.legs, ANIMATION.guardWalk)
    this.guardStep = new StanceStep(skeleton, this.legs, ANIMATION.guardStep)
    this.guardTurn = new StanceTurn(skeleton, this.legs, ANIMATION.guardTurn)
    this.sweep = new ShieldSweep(motions, skeleton, ANIMATION.deflect)
    this.ladder = new LadderClimb(motions, skeleton, [HANDS.left, HANDS.right], ANIMATION.climb)
    skeleton.update(motions.sample('guard', 0, this.layer))
    this.guardStance = this.legs.map(({ end }) => skeleton.positions[end]!.clone())
    this.feet = this.guardStance.map((position) => position.clone())
  }

  update (dt: number, state: PlayerPose): void {
    this.legs.forEach(({ end }, i) => this.feet[i]!.copy(this.skeleton.positions[end]!))
    const turned = wrapAngle(state.yaw - (this.lastYaw ?? state.yaw))
    this.lastYaw = state.yaw
    this.locomotion.advance(dt, state.speed)
    this.updateArmedTime(dt, state)
    this.updateStop(dt, state)
    this.updateLanding(dt, state)
    const previousAction = this.lastAction
    if (state.action === 'guard' && previousAction !== 'guard') {
      this.guardRaised = previousAction === 'guardHit' || previousAction === 'deflect'
    }
    this.lastAction = state.action

    this.updateGuardWalk(dt, state)
    const { key, duration } = this.transition(state)
    const stepped = this.updateGuardFeet(key, state)
    this.compose(dt, state)
    // 同じ攻撃や回避の出し直しは、時刻が巻き戻ることで分かる
    const restarted = state.action !== 'move' && state.actionTime < this.lastActionTime
    if (key !== this.key || restarted || stepped) this.inertia.begin(this.pose, duration, ANIMATION.maxCarrySpeed)
    this.key = key
    this.lastActionTime = state.actionTime
    this.inertia.apply(this.pose, dt)
    if (key !== GUARD_STAND) this.guardTurn.cancel()
    const placed = this.liftComboFoot(state) || this.guardStep.apply(dt, this.pose, this.guardStance, turned) ||
      (key === GUARD_STAND && this.guardTurn.apply(dt, this.pose, turned))
    if (placed) this.inertia.correct(this.pose)
  }

  /** 戦闘中は、見回しや剣を眺める仕草に入らないよう、静かに構える間だけを繰り返す。仕草の途中なら打ち切って構えに戻る */
  private updateArmedTime (dt: number, { inCombat }: PlayerPose): void {
    this.armedTime += dt
    if (inCombat) this.armedTime %= ANIMATION.armedIdle.calm
  }

  private updateGuardWalk (dt: number, state: PlayerPose): void {
    const moving = state.action === 'guard' && state.speed > ANIMATION.movingSpeed
    this.guardPaused = moving ? 0 : this.guardPaused + dt
    // 切り返す途中で速さが 0 を通る間は、構えに戻さず歩きを続ける
    const turning = state.action === 'guard' && state.wantsMove && this.guardPaused < ANIMATION.guardWalk.pause
    this.guardWalking = moving || (this.guardWalking && turning)
  }

  /** 構えて歩き始めるとき、切り返すとき、止まるときの足の踏み出しを決める。歩き始めか切り返しなら true を返す */
  private updateGuardFeet (key: string, state: PlayerPose): boolean {
    const x = Math.sin(state.moveAngle)
    const z = Math.cos(state.moveAngle)
    const started = key === GUARD_WALK && (key !== this.key || (state.speed > ANIMATION.movingSpeed && this.guardWalk.opposes(x, z)))
    if (started) this.guardWalk.start(x, z, this.feet)
    if (key !== this.key) {
      if (key === GUARD_STAND) this.guardStep.begin(this.feet)
      else this.guardStep.cancel()
    }
    return started
  }

  /** 演技の切り替わりを表す名前と、つなぐ時間 */
  private transition (state: PlayerPose): { key: string, duration: number } {
    const { blend } = ANIMATION
    const { action, armed } = state
    if (action === 'attack') {
      const duration = state.attack === 'light3' ? ANIMATION.combo.spinBlend : blend.attack
      return { key: `attack/${state.attack}`, duration }
    }
    if (action === 'cast') return { key: `cast/${state.spell}`, duration: blend.cast }
    if (action === 'interact') return { key: `interact/${state.gesture}`, duration: blend.interact }
    if (action === 'guard') {
      if (this.guardWalking) return { key: GUARD_WALK, duration: blend.guardWalk }
      return { key: GUARD_STAND, duration: this.key === GUARD_WALK ? blend.guardSettle : blend.guard }
    }
    if (state.climb) return { key: 'climb', duration: blend.climb }
    // 梯子の前へ歩み寄る間は、ふだんの歩きを使う
    if (action !== 'move' && action !== 'climb') return { key: `${action}/${armed && action !== 'draw' && action !== 'sheathe'}`, duration: blend[action] }
    if (this.landing) return { key: `land/${this.landing.clip}`, duration: blend.land }
    if (this.stopping < Infinity) return { key: 'stop', duration: blend.stop }
    const moving = state.speed > ANIMATION.movingSpeed
    // 戦闘が始まって仕草を打ち切ったときも、姿勢の差をなめらかに消す
    const stance = !armed ? 'free' : state.inCombat ? 'alert' : 'armed'
    return { key: `move/${stance}/${moving}`, duration: moving ? blend.move : blend.idle }
  }

  private compose (dt: number, state: PlayerPose): void {
    const { motions, pose, layer } = this
    const time = state.actionTime
    switch (state.action) {
      case 'attack':
        this.composeAttack(state.attack, time)
        return
      case 'dodge':
        motions.sample('dodge', time, pose)
        return
      case 'cast':
        motions.sample(CAST_CLIPS[state.spell], time, pose)
        return
      case 'interact':
        motions.sample(state.gesture, time, pose)
        return
      case 'guard': {
        if (this.guardWalking) {
          this.guardWalk.sample(dt, Math.sin(state.moveAngle) * state.speed, Math.cos(state.moveAngle) * state.speed, pose)
          this.guardRaised = true
          return
        }
        const raise = motions.clip('guardRaise').duration
        if (time < raise && !this.guardRaised) motions.sample('guardRaise', time, pose)
        else motions.sample('guard', this.locomotion.idleTime, pose)
        return
      }
      case 'deflect':
        motions.sample('guard', this.locomotion.idleTime, pose)
        this.sweep.apply(pose, time)
        return
      case 'reel':
        motions.sample('guardBreak', time, pose)
        return
      case 'guardHit':
      case 'guardBreak':
      case 'dead':
        motions.sample(state.action, time, pose)
        return
      case 'hurt':
        motions.sample(state.armed ? 'hurtArmed' : 'hurt', time, pose)
        return
      case 'draw':
      case 'sheathe':
      case 'drink': {
        // 立ち止まっていれば全身、歩いていれば上半身だけで演じる
        this.composeMove(dt, state, state.action === 'drink' && state.armed)
        motions.sample(state.action, time, layer)
        const moving = smoothstep(0.2, 1.4, this.locomotion.speed)
        pose.blend(layer, 1 - moving).blend(layer, 1, this.upperBody)
        return
      }
      case 'climb':
        if (state.climb) {
          motions.sample('idle', this.locomotion.idleTime, pose)
          this.ladder.apply(pose, state.climb, state.position, state.yaw)
        } else this.composeMove(dt, state, false)
        return
      default:
        this.composeMove(dt, state, state.armed)
    }
  }

  private composeAttack (attack: AttackId, time: number): void {
    const { motions, pose, layer } = this
    if (attack !== 'light1' && attack !== 'light2' && attack !== 'light3') {
      motions.sample(attack, time, pose)
      return
    }
    const { activeFrom, activeTo } = ATTACKS[attack]
    const { firstLead, spinStartSpeed, spinAccelerateAt } = ANIMATION.combo
    if (attack === 'light1' && time < activeFrom) {
      // 最初の左足が既に浮いている所を短くし、接地までに元の時刻と速さへ戻す
      motions.sample(attack, time + firstLead * (1 - time / activeFrom) ** 2, pose)
    } else if (attack === 'light3' && time < activeFrom) {
      // 二段目からのひねりに跳び斬りの回転が重なる。踏み切りでは回転を抑え、空中で追いつく
      const delay = (1 - spinStartSpeed) * (1 - smoothstep(spinAccelerateAt, activeFrom, time))
      motions.sample(attack, time * (1 - delay), pose)
      pose.root.copy(motions.sample(attack, time, layer).root)
    } else {
      motions.sample(attack, time, pose)
    }
    // 袈裟斬りに合わせて左腕だけ盾を引き、返しから着地まで剣の通り道を空ける
    const pull = attack === 'light1' ? smoothstep(activeFrom, activeTo, time) : 1
    pose.blend(this.armedReady, 1 - pull, this.shieldArm).blend(this.shieldPulled, pull, this.shieldArm)
  }

  /** 二段目の踏み替え。つなぎで消える右足の浮きを、足首の向きと水平方向の軌道を保って補う */
  private liftComboFoot ({ action, attack, actionTime }: PlayerPose): boolean {
    if (action !== 'attack' || attack !== 'light2') return false
    const phase = actionTime / ATTACKS.light2.activeFrom
    if (phase <= 0 || phase >= 1) return false
    const { pose, skeleton } = this
    const right = this.legs[1]!
    skeleton.update(pose)
    const target = this.feet[1]!.copy(skeleton.positions[right.end]!)
    target.y += ANIMATION.combo.stepLift * Math.sin(Math.PI * phase) ** 2
    skeleton.reach(pose, right, target)
    return true
  }

  private composeMove (dt: number, state: PlayerPose, armed: boolean): void {
    const { motions, pose, layer } = this
    if (this.landing) {
      motions.sample(this.landing.clip, this.landing.time, pose)
    } else if (this.stopping < Infinity) {
      motions.sample('stop', this.stopping, pose)
      // 抜刀していれば、足だけで踏ん張り、上半身は構えを保つ
      if (armed) pose.blend(motions.sample('armedIdle', this.armedTime, layer), 1, this.upperBody)
    } else {
      if (armed) this.locomotion.sample(dt, ANIMATION.gaits.armed, pose, this.armedTime, this.armedStance)
      else this.locomotion.sample(dt, ANIMATION.gaits.free, pose)
      const { weight, duration } = ANIMATION.landing.absorb
      if (this.absorbing < duration) {
        pose.blend(motions.sample('land', this.absorbing, layer), weight * Math.sin((this.absorbing / duration) * Math.PI))
      }
    }
    if (this.air > 0.01) pose.blend(motions.sample('fall', this.locomotion.idleTime, layer), this.air)
  }

  private updateStop (dt: number, state: PlayerPose): void {
    const { from, delay } = ANIMATION.stop
    const free = state.action === 'move' && state.grounded
    const wasReleased = this.released
    this.released = state.wantsMove ? 0 : wasReleased + dt
    if (!free || state.wantsMove) this.stopping = Infinity
    else if (this.stopping < Infinity) this.stopping += dt
    // 体はもう減速し始めているため、待った分だけ演技を進めて始める
    else if (wasReleased < delay && this.released >= delay && this.locomotion.speed > from) this.stopping = this.released
    if (this.stopping >= this.motions.clip('stop').duration) this.stopping = Infinity
  }

  private updateLanding (dt: number, state: PlayerPose): void {
    const { fall, landing } = ANIMATION
    this.airborne = state.grounded ? 0 : this.airborne + dt
    this.absorbing += dt
    const falling = this.airborne > fall.delay
    const wasFalling = this.air > 0.3
    this.air = damp(this.air, falling ? 1 : 0, falling ? fall.enter : fall.leave, dt)
    if (!state.grounded) this.fallSpeed = Math.max(this.fallSpeed, -state.verticalSpeed)
    else if (this.fallSpeed > 0) {
      if (wasFalling && this.fallSpeed > landing.softSpeed && state.action === 'move') this.land(state)
      this.fallSpeed = 0
    }
    if (!this.landing) return
    this.landing.time += dt
    const limit = state.wantsMove ? landing.cancelAfter : this.motions.clip(this.landing.clip).duration
    if (this.landing.time >= limit || state.action !== 'move') this.landing = null
  }

  private land (state: PlayerPose): void {
    const hard = this.fallSpeed > ANIMATION.landing.hardSpeed
    if (state.wantsMove && !hard) {
      this.absorbing = 0
      return
    }
    this.landing = { clip: hard ? 'hardLand' : 'land', time: 0 }
    // 落下の姿勢との差は、演技の切り替えとしてまとめて消す
    this.air = 0
  }
}
