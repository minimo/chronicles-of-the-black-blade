import type { Vec3 } from '../types'

/** 演出と音のきっかけになる出来事。ロジックは発生を知らせるだけで、結果を待たない */
export type CombatEvent =
  | { type: 'draw' | 'sheathe' | 'dodge' | 'heal' | 'growl' | 'lunge' | 'houndDeath' | 'death', position: Vec3 }
  | { type: 'swing', position: Vec3, heavy: boolean }
  | { type: 'hit', position: Vec3, direction: Vec3, heavy: boolean }
  | { type: 'guard' | 'guardBreak' | 'hurt', position: Vec3, direction: Vec3 }
