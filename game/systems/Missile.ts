import { clamp, lerp } from '../core/math'
import type { Vec3 } from '../types'

const scale = ({ x, y, z }: Vec3, by: number): Vec3 => ({ x: x * by, y: y * by, z: z * by })

/** 2点の間の向き (単位ベクトル) と距離 */
export function toward (from: Vec3, to: Vec3): Vec3 & { distance: number } {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z
  const distance = Math.hypot(dx, dy, dz) || 1
  return { x: dx / distance, y: dy / distance, z: dz / distance, distance }
}

/** 飛んでいく魔力の塊。敵の物も主人公の物も、同じ動き方をする */
export class Missile {
  age = 0
  spent = false
  protected previous: Vec3
  velocity: Vec3

  /** direction は単位ベクトル */
  constructor (public position: Vec3, direction: Vec3, private readonly speed: number) {
    this.previous = position
    this.velocity = scale(direction, speed)
  }

  /** 描画の補間の起点を今の位置に合わせる */
  hold (): void {
    this.previous = this.position
  }

  /** この更新の終わりにいるはずの位置 */
  next (dt: number): Vec3 {
    const { position, velocity } = this
    return { x: position.x + velocity.x * dt, y: position.y + velocity.y * dt, z: position.z + velocity.z * dt }
  }

  /** 進む向きを、最大で maxTurn (rad) だけ aim のほうへ曲げる */
  steer (aim: Vec3, maxTurn: number): void {
    const wanted = toward(this.position, aim)
    const current = scale(this.velocity, 1 / this.speed)
    const angle = Math.acos(clamp(current.x * wanted.x + current.y * wanted.y + current.z * wanted.z, -1, 1))
    if (angle < 1e-3) return
    const t = Math.min(1, maxTurn / angle)
    const mixed = { x: lerp(current.x, wanted.x, t), y: lerp(current.y, wanted.y, t), z: lerp(current.z, wanted.z, t) }
    this.velocity = scale(mixed, this.speed / Math.hypot(mixed.x, mixed.y, mixed.z))
  }

  positionAt (alpha: number): Vec3 {
    const { previous, position } = this
    return {
      x: lerp(previous.x, position.x, alpha), y: lerp(previous.y, position.y, alpha), z: lerp(previous.z, position.z, alpha)
    }
  }
}
