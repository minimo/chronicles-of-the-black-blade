import { Group, Matrix4, Quaternion, Vector3 } from 'three'
import { ATTACKS, PLAYER_COMBAT } from '../../data/combat'
import { FOOT_HEIGHTS, GROUND_FIT, HERO_ANIMATION as ANIMATION } from '../../data/heroAnimation'
import { GroundFit } from '../animation/GroundFit'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { Skeleton, type Chain } from '../animation/Skeleton'
import { SkinnedModel } from '../animation/SkinnedModel'
import { clamp, damp, moveToward, smoothstep } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { disposeObject } from '../rendering/disposeObject'
import type { Equipment } from '../systems/Inventory'
import type { CharacterView } from './CharacterView'
import { ClothCape, type CapeCollider, type CapeFrame, type CapePlate } from './ClothCape'
import { Footsteps, type Footing } from './Footing'
import { HeroMotion } from './HeroMotion'
import { attachEquipment, createHeroRig, HANDS, SWORD_GRIP } from './heroRig'
import type { PlayerPose } from './Player'

/**
 * 盾は手首ではなく前腕に革帯で留める。手首の曲げやひねりには付いてこない。
 * roll は前腕の骨から見た手の甲の向き (rad)、残りは手首から見た盾の中心の位置 (m)
 */
const SHIELD_STRAP = { roll: -0.1, outward: 0.075, towardElbow: 0.02 }
/** 盾を背負う位置。肩と腰の後ろの2点に沿わせ、drop だけ肩から下げ、tilt だけ傾ける */
const SHIELD_BACK = {
  shoulder: new Vector3(0, 0.2, -0.215), waist: new Vector3(0, -0.05, -0.235), drop: 0.3, tilt: 0.22
}
/** 膝が盾に当たるとき、盾の下端を外へ逃がす。膝の太さ、盾の半幅、下端、境目のぼかし (m) と、傾ける上限 (rad) */
const KNEE_ROOM = { radius: 0.085, halfWidth: 0.12, bottom: -0.5, fade: 0.07, max: 0.55 }
/** マントを押し出す体の太さ (m)。胸、腹、左右の腿、左右のすね、腰の順 */
const CAPE_BODY = [0.165, 0.175, 0.13, 0.13, 0.075, 0.075, 0.19]
const UP = new Vector3(0, 1, 0)

interface Mount {
  position: Vector3
  rotation: Quaternion
}

const createMount = (): Mount => ({ position: new Vector3(), rotation: new Quaternion() })

/**
 * 主人公の見た目。演技から作った姿勢を人物の骨へ写し、剣、盾、マントを合わせる。
 * 素材を渡さなければ姿勢と装備の位置だけを計算する。当たり判定との照合にはこちらを使う。
 */
export class AdventurerView implements CharacterView {
  readonly rig = createHeroRig()
  readonly object = new Group()
  readonly palm = new Vector3()
  private readonly skeleton: Skeleton
  private readonly motion: HeroMotion
  private readonly model: SkinnedModel | null = null
  private readonly cape: ClothCape | null = null
  private readonly dress: ((equipment: Equipment) => void) | null = null
  private worn: Equipment | null = null
  private readonly capeColliders: CapeCollider[] = CAPE_BODY.map((radius) => ({ from: new Vector3(), to: new Vector3(), radius }))
  private readonly capeFrame: CapeFrame = { back: new Vector3(), up: new Vector3(), waist: new Vector3() }
  private readonly bones: Record<'hips' | 'spine' | 'chest' | 'leftForeArm' | 'leftHand' | 'rightHand', number>
  /** 基準姿勢での左の前腕の向きと、盾の表が向く方向 */
  private readonly strap = { arm: new Vector3(), front: new Vector3() }
  private readonly legs: Record<'left' | 'right', Chain>
  private readonly swordArm: Chain
  private readonly bodyParts: { group: Group, bone: number, offset: Vector3 }[]
  private readonly shoulders: { group: Group, bone: number }[]

  /** 地面に合わせた、画面に出す姿勢。次のコマの演技に影響しないよう、元の姿勢とは分ける */
  private readonly shown: Pose
  private readonly fit: GroundFit | null = null
  private readonly footsteps: Footsteps | null = null
  private viewY: number | null = null
  private previousSpeed = 0
  private pitch = 0
  private roll = 0
  private swordHeld = 0
  private shieldHeld = 0
  private readonly plate: CapePlate = createMount()
  private readonly held = createMount()
  private readonly stored = createMount()
  private readonly turn = new Quaternion()
  private readonly lean = new Quaternion()
  private readonly basis = new Matrix4()
  private readonly axisX = new Vector3()
  private readonly axisY = new Vector3()
  private readonly axisZ = new Vector3()
  private readonly ankles = [new Vector3(), new Vector3()]

  constructor (motions: MotionSet, assets?: GameAssets, footing?: Footing) {
    const { rig } = this
    this.skeleton = new Skeleton(motions)
    this.motion = new HeroMotion(motions, this.skeleton)
    this.bones = {
      hips: motions.indexOf('Hips'), spine: motions.indexOf('Spine02'), chest: motions.indexOf('Spine'),
      leftForeArm: motions.indexOf('LeftForeArm'), leftHand: motions.indexOf('LeftHand'), rightHand: motions.indexOf('RightHand')
    }
    const { restPositions } = this.skeleton
    const { arm, front } = this.strap
    arm.subVectors(restPositions[this.bones.leftHand]!, restPositions[this.bones.leftForeArm]!).normalize()
    front.crossVectors(HANDS.left.handle, HANDS.left.finger)
    front.addScaledVector(arm, -front.dot(arm)).normalize().applyAxisAngle(arm, SHIELD_STRAP.roll)
    this.legs = {
      left: this.skeleton.chain('LeftUpLeg', 'LeftLeg', 'LeftFoot'),
      right: this.skeleton.chain('RightUpLeg', 'RightLeg', 'RightFoot')
    }
    this.swordArm = this.skeleton.chain('RightArm', 'RightForeArm', 'RightHand')
    this.shoulders = [{ group: rig.leftArm, bone: motions.indexOf('LeftArm') }, { group: rig.rightArm, bone: this.swordArm.upper }]
    this.bodyParts = ([['hips', rig.hips], ['spine', rig.spine], ['chest', rig.chest]] as const).map(([name, group]) => ({
      group, bone: this.bones[name], offset: group.position.clone().sub(restPositions[this.bones[name]]!)
    }))
    this.object.add(rig.root)
    this.shown = new Pose(motions.bones.length)
    if (footing) {
      const feet = ['Left', 'Right'].map((side) => [motions.indexOf(`${side}Foot`), motions.indexOf(`${side}ToeBase`)])
      this.fit = new GroundFit(this.skeleton, [this.legs.left, this.legs.right], footing.groundHeight, GROUND_FIT)
      this.footsteps = new Footsteps(this.skeleton, 'hero', feet, FOOT_HEIGHTS.human, footing)
    }
    if (!assets) return
    this.model = new SkinnedModel(assets.hero, motions)
    rig.root.add(this.model.object)
    this.dress = attachEquipment(rig, assets, this.model.object)
    this.cape = new ClothCape(assets.cloth)
    this.object.add(this.cape.object)
  }

  wear (equipment: Equipment): void {
    // 装備を替えるたびに、新しい組が渡される
    if (equipment === this.worn) return
    this.worn = equipment
    this.dress?.(equipment)
  }

  update (dt: number, state: PlayerPose): void {
    const { rig, motion, skeleton } = this
    // 階段では体を一段ごとに跳ねさせず、高さを滑らかに追従させる。梯子では、手足が横木からずれるので遅らせない
    const targetY = state.position.y
    this.viewY = this.viewY === null || !state.grounded || state.climb || Math.abs(this.viewY - targetY) > 1
      ? targetY
      : damp(this.viewY, targetY, ANIMATION.heightDamping, dt)
    rig.root.position.set(state.position.x, this.viewY, state.position.z)
    rig.root.rotation.y = state.yaw

    // 前のコマで地面に合わせた分を戻してから、演技の続きを計算する
    skeleton.update(motion.pose)
    motion.update(dt, state)
    skeleton.update(motion.pose)
    this.leanBody(dt, state)
    const pose = this.shown.copy(motion.pose)
    if (state.grounded) this.footsteps?.update(state.position, state.yaw, clamp(state.speed / ANIMATION.fullStride, 0.15, 1))
    const planted = state.grounded && !state.climb && state.action !== 'dodge' && state.action !== 'dead'
    this.fit?.apply(dt, pose, rig.root.position, state.yaw, planted ? 1 : 0)
    for (const { group, bone, offset } of this.bodyParts) {
      skeleton.turnOf(bone, group.quaternion)
      group.position.copy(offset).applyQuaternion(group.quaternion).add(skeleton.positions[bone]!)
    }
    this.graspHilt(pose, state)
    // 剣を握りに行くときは上腕も動く。肩当ては補正後の腕に付ける
    for (const { group, bone } of this.shoulders) {
      skeleton.turnOf(bone, group.quaternion)
      group.position.copy(skeleton.positions[bone]!)
    }
    this.placeEquipment(dt, state)
    this.model?.apply(pose)
    rig.root.updateMatrixWorld(true)
    skeleton.turnOf(this.bones.leftHand, this.turn)
    rig.root.localToWorld(this.palm.copy(HANDS.left.grip).applyQuaternion(this.turn).add(skeleton.positions[this.bones.leftHand]!))
    this.updateCape(dt)
  }

  /** 加速する向きと曲がる内側へ、足首を支点に体を傾ける */
  private leanBody (dt: number, state: PlayerPose): void {
    const { lean } = ANIMATION
    const walking = state.action === 'move' && state.grounded
    const acceleration = dt > 0 ? (state.speed - this.previousSpeed) / dt : 0
    this.previousSpeed = state.speed
    const pitch = walking ? clamp(acceleration * lean.acceleration, -lean.maxPitch, lean.maxPitch) : 0
    const roll = walking ? clamp(-state.yawRate * state.speed * lean.turn, -lean.maxRoll, lean.maxRoll) : 0
    this.pitch = damp(this.pitch, pitch, lean.damping, dt)
    this.roll = damp(this.roll, roll, lean.damping, dt)
    if (Math.abs(this.pitch) + Math.abs(this.roll) < 0.002) return

    const { skeleton, legs, ankles, motion: { pose } } = this
    const chains = [legs.left, legs.right]
    chains.forEach((leg, i) => ankles[i]!.copy(skeleton.positions[leg.end]!))
    const feet = chains.map((leg) => skeleton.rotations[leg.end]!.clone())
    this.lean.setFromAxisAngle(this.axisX.set(1, 0, 0), this.pitch)
      .multiply(this.turn.setFromAxisAngle(this.axisZ.set(0, 0, 1), this.roll))
    pose.root.applyQuaternion(this.lean)
    skeleton.setRotation(pose, 0, this.turn.copy(this.lean).multiply(skeleton.rotations[0]!))
    skeleton.update(pose)
    chains.forEach((leg, i) => {
      skeleton.reach(pose, leg, ankles[i]!)
      skeleton.setRotation(pose, leg.end, feet[i]!)
    })
    skeleton.update(pose)
  }

  /** 抜刀と納刀で剣が持ち替わる瞬間に、右手を腰の柄へ届かせる */
  private graspHilt (pose: Pose, { action, actionTime, attack }: PlayerPose): void {
    if (this.worn?.sword === null) return
    const at = action === 'draw' || action === 'sheathe' ? PLAYER_COMBAT[action].attachAt
      : action === 'attack' ? ATTACKS[attack].drawAt : undefined
    if (at === undefined) return
    const { lead, follow, wrist } = ANIMATION.grasp
    const weight = smoothstep(at - lead, at, actionTime) * (1 - smoothstep(at, at + follow, actionTime))
    if (weight <= 0) return
    const { skeleton, bones, stored, held, lean: toward, axisX: target } = this
    this.findScabbard()
    // 握った剣が鞘と平行になるよう、手首を先に回す
    this.holdSword()
    toward.copy(held.rotation).invert().premultiply(stored.rotation)
    this.turn.identity().slerp(toward, weight * wrist)
    skeleton.setRotation(pose, bones.rightHand, this.turn.multiply(skeleton.rotations[bones.rightHand]!))
    skeleton.update(pose)

    skeleton.turnOf(bones.rightHand, this.turn)
    target.set(0, SWORD_GRIP, 0).applyQuaternion(stored.rotation).add(stored.position)
      .sub(this.axisY.copy(HANDS.right.grip).applyQuaternion(this.turn))
    skeleton.reach(pose, this.swordArm, target.lerpVectors(skeleton.positions[bones.rightHand]!, target, weight))
  }

  /** 鞘に収めた剣の位置と向き */
  private findScabbard (): void {
    const { stored, rig: { scabbard, hips } } = this
    stored.position.copy(scabbard.position).applyQuaternion(hips.quaternion).add(hips.position)
    stored.rotation.copy(hips.quaternion).multiply(scabbard.quaternion)
  }

  private placeEquipment (dt: number, state: PlayerPose): void {
    const { rig } = this
    const { mount } = ANIMATION
    const drinking = state.action === 'drink'
    this.swordHeld = moveToward(this.swordHeld, state.armed ? 1 : 0, dt / mount.sword)
    this.shieldHeld = moveToward(this.shieldHeld, state.armed && !drinking ? 1 : 0, dt / mount.shield)
    rig.flask.visible = drinking

    this.holdSword()
    this.findScabbard()
    this.settle(rig.sword, this.swordHeld, 0)
    this.holdShield()
    this.carryShield()
    this.settle(rig.shield, this.shieldHeld, 0.28)
    if (drinking) this.holdFlask()
  }

  /** 収納場所と手の間に置く。detour は持ち替えの途中で体の外側を回る距離 */
  private settle (item: Group, ratio: number, detour: number): void {
    const { held, stored } = this
    const t = smoothstep(0, 1, ratio)
    item.position.lerpVectors(stored.position, held.position, t)
    item.position.x += Math.sin(t * Math.PI) * detour
    item.quaternion.slerpQuaternions(stored.rotation, held.rotation, t)
  }

  private holdSword (): void {
    const { skeleton, bones, held, axisX, axisY, axisZ } = this
    const { grip, handle, finger } = HANDS.right
    skeleton.turnOf(bones.rightHand, this.turn)
    // 剣は刃が -Y、平たい面が X を向く
    axisY.copy(handle).negate()
    axisX.crossVectors(handle, finger).normalize()
    held.rotation.setFromRotationMatrix(this.basis.makeBasis(axisX, axisY, axisZ.crossVectors(axisX, axisY))).premultiply(this.turn)
    held.position.copy(grip).addScaledVector(axisY, -SWORD_GRIP).applyQuaternion(this.turn).add(skeleton.positions[bones.rightHand]!)
  }

  /** 盾の長い方を腕と直角に留め、腕が傾いた分は重みで鉛直へ戻す */
  private holdShield (): void {
    const { skeleton, bones, strap, held, axisX, axisY, axisZ } = this
    skeleton.turnOf(bones.leftForeArm, this.turn)
    const arm = axisX.copy(strap.arm).applyQuaternion(this.turn)
    // 盾は表が -Z、上が +Y
    axisZ.copy(strap.front).applyQuaternion(this.turn).negate()
    held.position.copy(skeleton.positions[bones.leftHand]!)
      .addScaledVector(arm, -SHIELD_STRAP.towardElbow).addScaledVector(axisZ, -SHIELD_STRAP.outward)
    axisY.crossVectors(axisZ, arm)
    // 鉛直からのずれの正弦を角度に使う。腕がどこを向いても連続し、急に裏返らない
    axisY.applyAxisAngle(axisZ, -UP.dot(arm))
    held.rotation.setFromRotationMatrix(this.basis.makeBasis(axisX.crossVectors(axisY, axisZ), axisY, axisZ))
    held.rotation.multiply(this.turn.setFromAxisAngle(axisX.set(1, 0, 0), this.kneeTilt()))
  }

  /** 前へ出た膝が盾を突き抜けないために必要な傾き。触れ始めは 0 なので急に動かない */
  private kneeTilt (): number {
    const { skeleton, legs, held, axisY: local } = this
    const { radius, halfWidth, bottom, fade, max } = KNEE_ROOM
    const inverse = this.turn.copy(held.rotation).invert()
    let tilt = 0
    for (const leg of [legs.left, legs.right]) {
      local.copy(skeleton.positions[leg.lower]!).sub(held.position).applyQuaternion(inverse)
      const within = (1 - smoothstep(halfWidth, halfWidth + fade, Math.abs(local.x))) *
        smoothstep(bottom - fade, bottom, local.y) * (1 - smoothstep(-fade * 2, -fade, local.y))
      if (within > 0 && local.z < radius) tilt = Math.max(tilt, Math.atan2(radius - local.z, -local.y) * within)
    }
    return Math.min(tilt, max)
  }

  /** 盾を背負う。背中が曲がっても浮かないよう、肩と腰を結ぶ線に沿わせる */
  private carryShield (): void {
    const { rig, stored, axisX, axisY, axisZ } = this
    const { shoulder, waist, drop, tilt } = SHIELD_BACK
    stored.position.copy(shoulder).applyQuaternion(rig.chest.quaternion).add(rig.chest.position)
    axisY.copy(waist).applyQuaternion(rig.hips.quaternion).add(rig.hips.position).sub(stored.position).negate().normalize()
    axisZ.set(0, 0, 1).applyQuaternion(rig.chest.quaternion)
    axisZ.addScaledVector(axisY, -axisZ.dot(axisY)).normalize()
    stored.position.addScaledVector(axisY, -drop)
    axisY.applyAxisAngle(axisZ, tilt)
    stored.rotation.setFromRotationMatrix(this.basis.makeBasis(axisX.crossVectors(axisY, axisZ), axisY, axisZ))
  }

  private holdFlask (): void {
    const { skeleton, bones, rig } = this
    const { grip, handle } = HANDS.left
    skeleton.turnOf(bones.leftHand, this.turn)
    rig.flask.position.copy(grip).applyQuaternion(this.turn).add(skeleton.positions[bones.leftHand]!)
    rig.flask.quaternion.setFromUnitVectors(UP, handle).premultiply(this.turn)
  }

  private updateCape (dt: number): void {
    const { cape, rig, skeleton, legs } = this
    if (!cape) return
    const [torso, belly, leftThigh, rightThigh, leftShin, rightShin, pelvis] = this.capeColliders
    rig.hips.localToWorld(pelvis!.from.set(-0.075, -0.03, -0.005))
    rig.hips.localToWorld(pelvis!.to.set(0.075, -0.03, -0.005))
    rig.chest.localToWorld(torso!.from.set(0, 0.13, -0.015))
    rig.spine.localToWorld(torso!.to.set(0, 0, -0.005))
    rig.spine.localToWorld(belly!.from.set(0, 0, 0))
    rig.hips.localToWorld(belly!.to.set(0, 0, 0))
    for (const [leg, thigh, shin] of [[legs.left, leftThigh!, leftShin!], [legs.right, rightThigh!, rightShin!]] as const) {
      rig.root.localToWorld(thigh.from.copy(skeleton.positions[leg.upper]!))
      rig.root.localToWorld(thigh.to.copy(skeleton.positions[leg.lower]!))
      shin.from.copy(thigh.to)
      rig.root.localToWorld(shin.to.copy(skeleton.positions[leg.end]!))
    }
    const { back, up, waist } = this.capeFrame
    rig.hips.localToWorld(waist.set(0, 0, -0.1))
    up.copy(UP).transformDirection(rig.chest.matrixWorld)
    // 立っている間は前かがみでも布がまっすぐ垂れるよう水平にし、転がる間は背中の向きに従う
    back.set(0, 0, -1).transformDirection(rig.chest.matrixWorld)
    back.y *= 1 - smoothstep(0.1, 0.5, up.y)
    back.normalize()
    cape.update(dt, (side, out) => {
      rig.chest.localToWorld(out.set(side * 0.18, 0.235 - side * side * 0.02, -0.135 + side * side * 0.045))
    }, this.capeFrame, this.capeColliders, rig.root.position.y, this.shieldHeld < 0.5 && this.worn?.shield !== null ? this.capePlate() : null)
  }

  /** 背負った盾の、ワールド座標での位置と向き */
  private capePlate (): CapePlate {
    const { plate, rig: { root, shield } } = this
    root.localToWorld(plate.position.copy(shield.position))
    plate.rotation.copy(root.quaternion).multiply(shield.quaternion)
    return plate
  }

  dispose (): void {
    this.cape?.dispose()
    disposeObject(this.object)
    this.object.removeFromParent()
  }
}
