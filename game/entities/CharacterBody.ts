import type RAPIER from '@dimforge/rapier3d-compat'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { lerp, lerpAngle, wrapAngle } from '../core/math'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'

/** 望んだ距離のうち、これ以上進めていれば引っかかっていないとみなす割合 */
const FREE_PROGRESS = 0.97
/** 法線の上向き成分がこれ以下の面は、垂直な壁とみなす */
const WALL_NORMAL = 0.05
/** 計算し直すときに体を浮かせる高さ (m) */
const RETRY_LIFT = 0.005
/** 計算し直して、進んだ割合がこれより増えたときだけ採る。壁を押し続ける間のわずかな差で採ると、足元が浮き沈みする */
const RETRY_GAIN = 0.02
const WALKABLE_NORMAL = Math.cos(PLAYER.controller.maxClimbAngle)

/** 主人公と敵に共通の体。すべての移動を Rapier のキャラクターコントローラーに通す */
export class CharacterBody {
  position: Vec3
  yaw: number
  /** 実際に移動した水平速度 */
  speed = 0
  verticalSpeed = 0
  grounded = true

  private readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly controller: RAPIER.KinematicCharacterController
  private readonly halfHeight: number
  private previousPosition: Vec3
  private previousYaw: number
  private impulseX = 0
  private impulseZ = 0
  private pushX = 0
  private pushZ = 0

  constructor (
    private readonly physics: PhysicsWorld,
    spawn: Vec3,
    yaw: number,
    readonly radius: number,
    readonly height: number,
    private readonly impulseDamping: number
  ) {
    this.halfHeight = height / 2
    const { body, collider } = physics.addCharacter(this.centerOf(spawn), radius, height)
    this.body = body
    this.collider = collider

    const settings = PLAYER.controller
    this.controller = physics.raw.createCharacterController(settings.offset)
    this.controller.enableAutostep(settings.stepHeight, settings.stepMinWidth, false)
    this.controller.enableSnapToGround(settings.snapToGround)
    this.controller.setMaxSlopeClimbAngle(settings.maxClimbAngle)
    this.controller.setMinSlopeSlideAngle(settings.minSlideAngle)

    this.position = { ...spawn }
    this.previousPosition = { ...spawn }
    this.yaw = yaw
    this.previousYaw = yaw
  }

  /** 補間の起点を更新する。ヒットストップ中もこれを呼び、描画の揺れを防ぐ */
  beginStep (): void {
    this.previousPosition = this.position
    this.previousYaw = this.yaw
  }

  turnToward (targetYaw: number, maxDelta: number): number {
    const delta = wrapAngle(targetYaw - this.yaw)
    const applied = Math.abs(delta) <= maxDelta ? delta : Math.sign(delta) * maxDelta
    this.yaw = wrapAngle(this.yaw + applied)
    return applied
  }

  /** 減衰しながら続く衝撃を加える (m/s) */
  addImpulse (x: number, z: number): void {
    this.impulseX += x
    this.impulseZ += z
  }

  /** 他のキャラクターとの重なりを解く。次の移動で適用する (m) */
  push (x: number, z: number): void {
    this.pushX += x
    this.pushZ += z
  }

  move (dt: number, velocityX: number, velocityZ: number): void {
    const config = PLAYER.movement
    this.verticalSpeed = this.grounded
      ? -config.groundStickSpeed
      : Math.max(-config.maxFallSpeed, this.verticalSpeed - SIMULATION.gravity * dt)

    const wasGrounded = this.grounded
    const movement = this.slide(
      (velocityX + this.impulseX) * dt + this.pushX, this.verticalSpeed * dt, (velocityZ + this.impulseZ) * dt + this.pushZ, wasGrounded
    )
    this.position = {
      x: this.position.x + movement.x,
      y: this.position.y + movement.y,
      z: this.position.z + movement.z
    }
    this.body.setNextKinematicTranslation(this.centerOf(this.position))
    this.speed = Math.hypot(movement.x - this.pushX, movement.z - this.pushZ) / dt

    const decay = Math.exp(-this.impulseDamping * dt)
    this.impulseX *= decay
    this.impulseZ *= decay
    this.pushX = 0
    this.pushZ = 0
  }

  /** 重さを受けずに target へ動く。梯子の上り下りに使う。たどり着けなかった分は、次の呼び出しで取り戻す */
  glide (dt: number, target: Vec3): void {
    const { x, y, z } = this.position
    // 床の縁を離れるときに、下の地面へ吸い寄せられないようにする
    this.controller.disableSnapToGround()
    const movement = this.compute(target.x - x, target.y - y, target.z - z)
    this.controller.enableSnapToGround(PLAYER.controller.snapToGround)
    this.position = { x: x + movement.x, y: y + movement.y, z: z + movement.z }
    this.body.setNextKinematicTranslation(this.centerOf(this.position))
    this.speed = Math.hypot(movement.x, movement.z) / dt
    this.verticalSpeed = 0
    this.grounded = true
    this.impulseX = this.impulseZ = this.pushX = this.pushZ = 0
  }

  /**
   * 衝突を解いた移動量を求める。
   * 接地中は地面へ軽く押し付けて動かすが、Rapier は平らな地面でも、これを衝突とみなして前進ごと捨てることがある。
   * 走っている体が1コマだけ止まって見えるため、地面にしか触れていないのに進めなければ、押し付けずに計算し直す。
   */
  private slide (x: number, y: number, z: number, wasGrounded: boolean): Vec3 {
    const movement = this.compute(x, y, z)
    this.grounded = this.controller.computedGrounded()
    const wanted = Math.hypot(x, z)
    const progress = (moved: Vec3) => (moved.x * x + moved.z * z) / (wanted * wanted)
    if (!wasGrounded || wanted < 1e-4 || progress(movement) >= FREE_PROGRESS || this.touchesSteepSlope()) return movement
    const retried = this.compute(x, RETRY_LIFT, z)
    if (progress(retried) <= progress(movement) + RETRY_GAIN) return movement
    // 浮かせたのは計算の都合で、足は地面を離れていない
    this.grounded = true
    return retried
  }

  private compute (x: number, y: number, z: number): Vec3 {
    this.controller.computeColliderMovement(this.collider, { x, y, z }, undefined, this.collider.collisionGroups())
    const { x: movedX, y: movedY, z: movedZ } = this.controller.computedMovement()
    return { x: movedX, y: movedY, z: movedZ }
  }

  /** 直前の計算で、登れない急斜面に触れたか。ここで押し付けを外すと、滑り落ちるはずの斜面に張り付いてしまう */
  private touchesSteepSlope (): boolean {
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const up = this.controller.computedCollision(i)?.normal1.y ?? 1
      if (up > WALL_NORMAL && up < WALKABLE_NORMAL) return true
    }
    return false
  }

  positionAt (alpha: number): Vec3 {
    return {
      x: lerp(this.previousPosition.x, this.position.x, alpha),
      y: lerp(this.previousPosition.y, this.position.y, alpha),
      z: lerp(this.previousPosition.z, this.position.z, alpha)
    }
  }

  yawAt (alpha: number): number {
    return lerpAngle(this.previousYaw, this.yaw, alpha)
  }

  teleport (position: Vec3, yaw: number): void {
    this.position = { ...position }
    this.yaw = yaw
    this.beginStep()
    this.speed = 0
    this.verticalSpeed = 0
    this.grounded = true
    this.impulseX = 0
    this.impulseZ = 0
    this.pushX = 0
    this.pushZ = 0
    this.body.setTranslation(this.centerOf(position), true)
  }

  dispose (): void {
    this.physics.raw.removeCharacterController(this.controller)
    this.physics.raw.removeRigidBody(this.body)
  }

  private centerOf (feet: Vec3): Vec3 {
    return { x: feet.x, y: feet.y + this.halfHeight, z: feet.z }
  }
}
