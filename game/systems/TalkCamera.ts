import { CAMERA } from '../../data/camera'
import { clamp, closestSegmentPoints, damp, lerp, lerpAngle, smoothstep, wrapAngle } from '../core/math'
import type { Vec3 } from '../types'
import type { PhysicsWorld } from './PhysicsWorld'

/** カメラの位置と向き */
export interface CameraView {
  readonly position: Vec3
  readonly yaw: number
  readonly pitch: number
}

/** 会話の相手 */
export interface TalkSubject {
  face: Vec3
  /** 腰掛けていて主人公へ向き直らない相手の、体の向き。向き直る相手なら null */
  facing: number | null
  /** 話しかけた主人公の位置 */
  from: Vec3
  /** 近くにいるほかの人の足元。カメラをその体に埋めない */
  others: readonly Vec3[]
}

/** 会話の間だけ、追従カメラから相手の顔へ寄る。画面に映す位置と向きは、いつもここから取る */
export class TalkCamera implements CameraView {
  readonly position: Vec3 = { x: 0, y: 0, z: 0 }
  yaw = 0
  pitch = 0

  /** 顔へ寄る動きの進み具合。0 で追従カメラのまま、1 で寄りきった所 */
  private progress = 0
  /** 主人公から見た向きに対する、回り込みの角度。話し始めに決め、話している間は変えない */
  private angle: number | null = null
  private readonly face: Vec3 = { x: 0, y: 0, z: 0 }
  private readonly shot = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 }

  constructor (private readonly physics: PhysicsWorld) {}

  /** aspect は画面の縦に対する横の比 */
  update (dt: number, follow: CameraView, subject: TalkSubject | null, aspect: number): void {
    const { enter, leave } = CAMERA.talk
    this.progress = clamp(this.progress + (subject ? dt / enter : -dt / leave), 0, 1)
    if (subject) this.frame(dt, subject, aspect)
    else this.angle = null

    const weight = smoothstep(0, 1, this.progress)
    const { position, yaw, pitch } = this.shot
    this.position.x = lerp(follow.position.x, position.x, weight)
    this.position.y = lerp(follow.position.y, position.y, weight)
    this.position.z = lerp(follow.position.z, position.z, weight)
    this.yaw = lerpAngle(follow.yaw, yaw, weight)
    this.pitch = lerp(follow.pitch, pitch, weight)
  }

  /** 主人公が画面を遮るほど近いか */
  isBlockedBy (playerPosition: Vec3): boolean {
    const { x, y, z } = this.position
    const distance = Math.hypot(x - playerPosition.x, y - playerPosition.y - CAMERA.focusHeight, z - playerPosition.z)
    return distance <= lerp(CAMERA.hideCharacterDistance, CAMERA.talk.hideDistance, this.progress)
  }

  reset (): void {
    this.progress = 0
    this.angle = null
  }

  private frame (dt: number, { face, facing, from, others }: TalkSubject, aspect: number): void {
    const { distance, damping, aside, above } = CAMERA.talk
    const direction = Math.atan2(face.x - from.x, face.z - from.z)
    if (this.angle === null) {
      Object.assign(this.face, face)
      this.angle = this.chooseAngle(direction, facing, others)
    }
    this.face.x = damp(this.face.x, face.x, damping, dt)
    this.face.y = damp(this.face.y, face.y, damping, dt)
    this.face.z = damp(this.face.z, face.z, damping, dt)

    const { shot } = this
    const yaw = direction + this.angle
    const away = distance * this.reachAt(yaw)
    shot.position.x = this.face.x - Math.sin(yaw) * away
    shot.position.y = this.face.y
    shot.position.z = this.face.z - Math.cos(yaw) * away
    // 右に選択肢、下に台詞を出すため、顔を左上へ寄せて映す
    const half = Math.tan(CAMERA.fov * Math.PI / 360)
    shot.yaw = yaw - Math.atan(aside * half * aspect)
    shot.pitch = Math.atan(above * half)
  }

  /** 遮る物のない角度を、並び順に探す。どれも遮られるなら、最も離れられる角度にする */
  private chooseAngle (direction: number, facing: number | null, others: readonly Vec3[]): number {
    // 向き直らない相手は、横顔や後ろ姿にならないよう、体の正面に近い側から先に試す
    const side = facing !== null && wrapAngle(facing + Math.PI - direction) > 0 ? -1 : 1
    const angles = CAMERA.talk.angles.map((angle) => angle * side)
    let best = angles[0]!
    let bestReach = -1
    for (const angle of angles) {
      const yaw = direction + angle
      const reach = this.isCrowded(yaw, others) ? 0 : this.reachAt(yaw)
      if (reach > bestReach + 0.01) {
        best = angle
        bestReach = reach
      }
    }
    return best
  }

  /** 顔から yaw の手前へ離れるとき、壁や物の前で止まるまでの割合 [0, 1] */
  private reachAt (yaw: number): number {
    return this.physics.sweepSphere(this.face, this.behind(yaw), CAMERA.talk.radius)
  }

  /** 顔とカメラの間に、ほかの人が入るか */
  private isCrowded (yaw: number, others: readonly Vec3[]): boolean {
    const { clearance, bodyHeight } = CAMERA.talk
    return others.some((foot) =>
      closestSegmentPoints(this.face, this.behind(yaw), foot, { ...foot, y: foot.y + bodyHeight }).distance < clearance)
  }

  private behind (yaw: number): Vec3 {
    const { distance } = CAMERA.talk
    return { x: this.face.x - Math.sin(yaw) * distance, y: this.face.y, z: this.face.z - Math.cos(yaw) * distance }
  }
}
