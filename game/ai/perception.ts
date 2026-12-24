import { wrapAngle } from '../core/math'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'

export interface Sight {
  distance: number
  halfAngle: number
  /** この距離までは視界の外でも気付く */
  hearing: number
}

const EYE_HEIGHT = 0.8
const TARGET_HEIGHT = 1.1

export function canPerceive (physics: PhysicsWorld, from: Vec3, yaw: number, target: Vec3, sight: Sight): boolean {
  const dx = target.x - from.x
  const dz = target.z - from.z
  const distance = Math.hypot(dx, dz)
  if (distance > sight.distance) return false
  if (distance > sight.hearing && Math.abs(wrapAngle(Math.atan2(dx, dz) - yaw)) > sight.halfAngle) return false
  return physics.hasLineOfSight(
    { x: from.x, y: from.y + EYE_HEIGHT, z: from.z },
    { x: target.x, y: target.y + TARGET_HEIGHT, z: target.z }
  )
}

/** 進みたい方向に障害物があれば、空いている最も近い方向を返す */
export function avoidObstacles (
  physics: PhysicsWorld, from: Vec3, yaw: number, probe: number, angles: readonly number[]
): number {
  const isClear = (angle: number) => {
    const start = { x: from.x, y: from.y + EYE_HEIGHT, z: from.z }
    // 上り坂を壁と誤認しないよう、探る先をわずかに持ち上げる
    const end = {
      x: start.x + Math.sin(angle) * probe, y: start.y + probe * 0.5, z: start.z + Math.cos(angle) * probe
    }
    return physics.hasLineOfSight(start, end)
  }
  if (isClear(yaw)) return yaw
  const offset = angles.find((angle) => isClear(yaw + angle))
  return offset === undefined ? yaw + Math.PI : yaw + offset
}
