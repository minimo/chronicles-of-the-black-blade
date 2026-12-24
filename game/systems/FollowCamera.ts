import { CAMERA } from '../../data/camera'
import { clamp, damp, smoothstep, wrapAngle } from '../core/math'
import type { GameSettings, Vec3 } from '../types'
import type { PhysicsWorld } from './PhysicsWorld'

/** 自由旋回型の三人称追従カメラ。主人公の向きからは独立している */
export class FollowCamera {
  readonly position: Vec3 = { x: 0, y: 0, z: 0 }
  yaw = 0
  pitch: number = CAMERA.pitch.initial

  private targetDistance: number = CAMERA.distance.initial
  private distance: number = CAMERA.distance.initial
  private readonly focus: Vec3 = { x: 0, y: 0, z: 0 }
  /** 障害物によって縮められたカメラ距離の割合 */
  private reach = 1
  /** 選択中の敵を左右どちらへずらして映すか */
  private targetSide = 1

  constructor (
    private readonly physics: PhysicsWorld,
    private readonly groundHeight: (x: number, z: number) => number
  ) {}

  look (deltaX: number, deltaY: number, settings: GameSettings): void {
    const scale = CAMERA.sensitivity * settings.sensitivity
    const limit = CAMERA.maxLookDelta
    this.yaw -= clamp(deltaX, -limit, limit) * scale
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
    const { damping, pitch, offset, nearDistance } = CAMERA.target
    const rate = damping * smoothstep(nearDistance * 0.4, nearDistance * 2, Math.hypot(dx, dz))
    const error = wrapAngle(Math.atan2(dx, dz) - this.yaw)
    // 敵が大きく横へ動いたときだけ側を替え、行き来による揺れを防ぐ
    if (Math.abs(error) > offset * 1.6) this.targetSide = Math.sign(error)
    this.yaw += (error - this.targetSide * offset) * (1 - Math.exp(-rate * dt))
    this.pitch = damp(this.pitch, pitch, rate * 0.4, dt)
  }

  /** 追従の遅れを残さず、指定した向きと位置へ切り替える */
  snapTo (playerPosition: Vec3, yaw: number): void {
    this.yaw = yaw
    this.pitch = CAMERA.pitch.initial
    this.reach = 1
    Object.assign(this.focus, playerPosition)
    this.focus.y += CAMERA.focusHeight
  }

  update (dt: number, playerPosition: Vec3): void {
    const { horizontal, vertical } = CAMERA.followDamping
    const head = { x: playerPosition.x, y: playerPosition.y + CAMERA.focusHeight, z: playerPosition.z }
    this.focus.x = damp(this.focus.x, head.x, horizontal, dt)
    this.focus.y = damp(this.focus.y, head.y, vertical, dt)
    this.focus.z = damp(this.focus.z, head.z, horizontal, dt)
    this.distance = damp(this.distance, this.targetDistance, CAMERA.distance.damping, dt)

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
