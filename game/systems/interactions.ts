import { INTERACTION } from '../../data/places'
import { wrapAngle } from '../core/math'
import type { Vec3 } from '../types'

export type SpotKind = keyof typeof INTERACTION.reach
/** 手を伸ばす演技。話しかけるときは使わない */
export type Gesture = keyof typeof INTERACTION.gestures

/** 触れたり話しかけたりできる物 */
export interface Spot {
  kind: SpotKind
  name: string
  gesture: Gesture | null
  /** 届く距離 (m) */
  reach: number
  /** 動く相手もいるため、使うたびに求める */
  position: () => Vec3
  /** もう用が済んだ物なら false */
  available: () => boolean
  /** 剣を納めずに、体の向きも問わず、歩きながらでも使える */
  handy?: boolean
  /** 今は荷物に入らない物。ほかに使える物があれば、そちらを先に選ぶ */
  refused?: boolean
  act: () => void
}

export const reachOf = (kind: SpotKind): number => INTERACTION.reach[kind]

/** 荷物に入らない物を、どの使える物よりも後に回すための値 */
const REFUSED = 100

/** 手の届く物から、最も近い物を選ぶ。落とし物のほかは、目の前にある物だけ */
export function findSpot (spots: readonly Spot[], from: Vec3, yaw: number): { spot: Spot, yaw: number } | null {
  let best: { spot: Spot, yaw: number, score: number } | null = null
  for (const spot of spots) {
    if (!spot.available()) continue
    const { x, y, z } = spot.position()
    const dx = x - from.x
    const dz = z - from.z
    const distance = Math.hypot(dx, dz)
    if (distance > spot.reach || Math.abs(y - from.y) > 2.4) continue
    const direction = Math.atan2(dx, dz)
    const angle = spot.handy ? 0 : Math.abs(wrapAngle(direction - yaw))
    if (angle > INTERACTION.halfAngle) continue
    const score = distance + angle * 0.6 + (spot.refused ? REFUSED : 0)
    if (!best || score < best.score) best = { spot, yaw: direction, score }
  }
  return best
}
