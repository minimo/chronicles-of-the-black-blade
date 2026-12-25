import { CAMERA } from '../../data/camera'
import { ROOM } from '../../data/dwellings'
import { clamp, damp, smoothstep, wrapAngle } from '../core/math'
import type { GameSettings, Vec3 } from '../types'
import type { PhysicsWorld } from './PhysicsWorld'

/** 自由旋回型の三人称追従カメラ。敵を選んでいる間と、ガードの間だけ、自動で向きを変える */
export class FollowCamera {
  readonly position: Vec3 = { x: 0, y: 0, z: 0 }
  yaw = 0
  pitch: number = CAMERA.pitch.initial

  private targetDistance: number = CAMERA.distance.initial
  private distance: number = CAMERA.distance.initial
  private readonly focus: Vec3 = { x: 0, y: 0, z: 0 }
  /** 障害物によって縮められたカメラ距離の割合 */
  private reach = 1
  /** 正面の敵を左右どちらへずらして映すか */
  private targetSide = 1
  /** 自動で旋回している速さ (rad/s) と、この更新で自動の旋回をしたか */
  private turnSpeed = 0
  private turning = false
  /** 主人公の向きを追い始めてから、操作で見回した角度 */
  private glance = 0
  /** 会話の相手へ寄っているか */
  private close = false

  constructor (
    private readonly physics: PhysicsWorld,
    private readonly groundHeight: (x: number, z: number) => number
  ) {}

  look (deltaX: number, deltaY: number, settings: GameSettings): void {
    const scale = CAMERA.sensitivity * settings.sensitivity
    const limit = CAMERA.maxLookDelta
    const turn = clamp(deltaX, -limit, limit) * scale
    this.yaw -= turn
    this.glance -= turn
    this.pitch = clamp(
      this.pitch + clamp(deltaY, -limit, limit) * scale * (settings.invertY ? -1 : 1),
      CAMERA.pitch.min, CAMERA.pitch.max
    )
  }

  zoom (steps: number): void {
    const { min, max, zoomStep } = CAMERA.distance
    this.targetDistance = clamp(this.targetDistance + steps * zoomStep, min, max)
  }

  /** 選択中の敵へ緩やかに向ける。主人公の移動と攻撃の向きには影響しない */
  track (dt: number, playerPosition: Vec3, target: Vec3): void {
    const dx = target.x - playerPosition.x
    const dz = target.z - playerPosition.z
    const { pitch, pitchDamping, nearDistance } = CAMERA.target
    const ease = smoothstep(nearDistance * 0.4, nearDistance * 2, Math.hypot(dx, dz))
    this.turn(dt, this.besideError(Math.atan2(dx, dz)) * ease)
    this.pitch = damp(this.pitch, pitch, pitchDamping * ease, dt)
  }

  /**
   * 主人公が向いている方向 facing へ回り込む。操作で見回した分は、戻さずに残す。
   * focusing は正面の敵を注視しているか
   */
  follow (dt: number, facing: number, focusing: boolean): void {
    this.turn(dt, focusing ? this.besideError(facing) : wrapAngle(facing + this.glance - this.yaw))
  }

  /** direction にいる敵が主人公の背に隠れないよう、少し横から映す向きまでの角度 */
  private besideError (direction: number): number {
    const { offset } = CAMERA.target
    const error = wrapAngle(direction - this.yaw)
    // 敵が大きく横へ動いたときだけ側を替え、行き来による揺れを防ぐ
    if (Math.abs(error) > offset * 1.6) this.targetSide = Math.sign(error)
    return error - this.targetSide * offset
  }

  /** 残りの角度 error を旋回する。速さも連続して変わる、行き過ぎない強さのばね (臨界減衰) で動かす */
  private turn (dt: number, error: number): void {
    const { rate, maxSpeed } = CAMERA.turn
    const decay = Math.exp(-rate * dt)
    const pull = (this.turnSpeed - rate * error) * dt
    this.yaw += clamp(error + (pull - error) * decay, -maxSpeed * dt, maxSpeed * dt)
    this.turnSpeed = clamp((this.turnSpeed - rate * pull) * decay, -maxSpeed, maxSpeed)
    this.turning = true
  }

  /** 自動の旋回をやめたとき、その場で止めずに勢いを抜く */
  private coast (dt: number): void {
    if (!this.turning) {
      this.yaw += this.turnSpeed * dt
      this.turnSpeed = damp(this.turnSpeed, 0, CAMERA.turn.release, dt)
      this.glance = 0
    }
    this.turning = false
  }

  /** 会話の相手を、主人公の肩越しに映す */
  frame (dt: number, playerPosition: Vec3, partner: Vec3): void {
    const { pitch, offset, damping } = CAMERA.talk
    const direction = Math.atan2(partner.x - playerPosition.x, partner.z - playerPosition.z)
    const error = wrapAngle(direction - this.yaw)
    // 今いる側から回り込ませ、相手の後ろを横切らない
    this.yaw += (error - (error < 0 ? -1 : 1) * offset) * (1 - Math.exp(-damping * dt))
    this.pitch = damp(this.pitch, pitch, damping, dt)
    this.close = true
  }

  /** 会話を終え、元の距離へ戻す */
  release (): void {
    this.close = false
  }

  /** 追従の遅れを残さず、指定した向きと位置へ切り替える */
  snapTo (playerPosition: Vec3, yaw: number): void {
    this.yaw = yaw
    this.pitch = CAMERA.pitch.initial
    this.turnSpeed = 0
    this.glance = 0
    this.reach = 1
    Object.assign(this.focus, playerPosition)
    this.focus.y += CAMERA.focusHeight
  }

  /** indoors の間は、壁に押し込まれないよう距離を詰める */
  update (dt: number, playerPosition: Vec3, indoors = false): void {
    this.coast(dt)
    const { horizontal, vertical } = CAMERA.followDamping
    const head = { x: playerPosition.x, y: playerPosition.y + CAMERA.focusHeight, z: playerPosition.z }
    this.focus.x = damp(this.focus.x, head.x, horizontal, dt)
    this.focus.y = damp(this.focus.y, head.y, vertical, dt)
    this.focus.z = damp(this.focus.z, head.z, horizontal, dt)
    this.distance = this.close
      ? damp(this.distance, Math.min(this.targetDistance, CAMERA.talk.distance), CAMERA.talk.damping, dt)
      : damp(this.distance, indoors ? Math.min(this.targetDistance, ROOM.cameraDistance) : this.targetDistance, CAMERA.distance.damping, dt)

    const flat = Math.cos(this.pitch) * this.distance
    const desired = {
      x: this.focus.x - Math.sin(this.yaw) * flat,
      y: this.focus.y + Math.sin(this.pitch) * this.distance,
      z: this.focus.z - Math.cos(this.yaw) * flat
    }

    // 頭の位置から球を飛ばし、障害物の手前で止める。縮むときは即座に、戻るときは緩やかに
    const allowed = Math.min(
      this.physics.sweepSphere(head, desired, CAMERA.collision.radius),
      this.groundReach(head, desired)
    )
    this.reach = allowed < this.reach
      ? allowed
      : Math.min(allowed, damp(this.reach, 1, CAMERA.collision.recovery, dt))

    this.position.x = head.x + (desired.x - head.x) * this.reach
    this.position.y = head.y + (desired.y - head.y) * this.reach
    this.position.z = head.z + (desired.z - head.z) * this.reach
  }

  /**
   * 地表との余裕を保てる割合 [0, 1] を返す。
   * Rapier の球スイープは heightfield との接触をまれに見落とすため、高さデータで補う。
   */
  private groundReach (from: Vec3, to: Vec3): number {
    const { groundSamples, groundClearance } = CAMERA.collision
    const isClear = (t: number) => {
      const x = from.x + (to.x - from.x) * t
      const z = from.z + (to.z - from.z) * t
      return from.y + (to.y - from.y) * t >= this.groundHeight(x, z) + groundClearance
    }
    for (let i = 1; i <= groundSamples; i++) {
      if (isClear(i / groundSamples)) continue
      let clear = (i - 1) / groundSamples
      let blocked = i / groundSamples
      for (let step = 0; step < 8; step++) {
        const middle = (clear + blocked) / 2
        if (isClear(middle)) clear = middle
        else blocked = middle
      }
      return clear
    }
    return 1
  }

  distanceTo (playerPosition: Vec3): number {
    return Math.hypot(
      this.position.x - playerPosition.x,
      this.position.y - playerPosition.y - CAMERA.focusHeight,
      this.position.z - playerPosition.z
    )
  }
}
