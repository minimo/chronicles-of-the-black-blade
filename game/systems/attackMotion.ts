import PATHS from '../../data/attackPaths.json'
import { PLAYER_COMBAT, type AttackId } from '../../data/combat'
import { localToWorld } from '../core/math'
import type { Vec3, Vec3Tuple } from '../types'
import { mixNumber, mixTuple, sampleTrack } from './motionTracks'

export interface SwordPose {
  /** 剣を握る位置と刃の向き。足元を原点、正面を +Z とするローカル座標 */
  grip: Vec3Tuple
  blade: Vec3Tuple
}

/** 攻撃中の剣の位置と向き。画面の動きと同じ演技から書き出した値を読む */
export function sampleAttack (id: AttackId, time: number): SwordPose {
  const { grip, blade, step } = PATHS[id]
  const [x, y, z] = sampleTrack(blade, step, time, mixTuple)
  const length = Math.hypot(x, y, z) || 1
  return {
    grip: sampleTrack(grip, step, time, mixTuple),
    blade: [x / length, y / length, z / length]
  }
}

/** 動きの始まりから時刻までに体が前へ進む距離 (m)。後ろへ戻ることもある */
export function sampleAdvance (id: AttackId | 'dodge' | 'dead', time: number): number {
  const { advance, step } = PATHS[id]
  return sampleTrack(advance, step, time, mixNumber)
}

/** 跳躍攻撃で、低い方の足が地面から離れている高さ (m) */
export function sampleLeapHeight (time: number): number {
  return sampleTrack(PATHS.leap.lift, PATHS.leap.step, time, mixNumber)
}

/** 回避で実際に進む距離を設定値に合わせるための、動き全体の前進量 */
export const DODGE_TRAVEL = PATHS.dodge.advance.at(-1)!

export interface BladeSegment {
  base: Vec3
  tip: Vec3
}

/** 刃と敵の部位が接した点。gap は体の表面までの隙間 (m) で、触れていれば 0 以下 */
export interface BladeContact {
  point: Vec3
  part: string
  multiplier: number
  gap: number
}

/** 攻撃中の刃のワールド座標。当たり判定と残像が共有する */
export function bladeSegment (id: AttackId, time: number, origin: Vec3, yaw: number): BladeSegment {
  const { grip, blade } = sampleAttack(id, time)
  const { bladeFrom, bladeTo } = PLAYER_COMBAT.sword
  const along = (distance: number): Vec3Tuple => [
    grip[0] + blade[0] * distance, grip[1] + blade[1] * distance, grip[2] + blade[2] * distance
  ]
  return {
    base: localToWorld(along(bladeFrom), origin, yaw),
    tip: localToWorld(along(bladeTo), origin, yaw)
  }
}
