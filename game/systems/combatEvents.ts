import type { EnemyKind } from '../../data/world'
import type { Vec3 } from '../types'

/** 演出と音のきっかけになる出来事。ロジックは発生を知らせるだけで、結果を待たない */
export type CombatEvent =
  | { type: 'draw' | 'sheathe' | 'dodge' | 'heal' | 'death', position: Vec3 }
  /** 敵の唸り、飛びかかり、最期 */
  | { type: 'growl' | 'lunge' | 'foeDeath', kind: EnemyKind, position: Vec3 }
  | { type: 'swing', position: Vec3, heavy: boolean }
  | { type: 'hit', position: Vec3, direction: Vec3, heavy: boolean }
  | { type: 'guard' | 'guardBreak' | 'hurt', position: Vec3, direction: Vec3 }
  /** 亡霊が魔力を溜める、放つ、放った塊が弾ける、輪にして弾く */
  | { type: 'gather', position: Vec3, seconds: number }
  | { type: 'orb' | 'orbBurst' | 'shock', position: Vec3 }
  /** 大型の獣の咆哮と、地響き */
  | { type: 'roar', position: Vec3 }
  | { type: 'stomp', position: Vec3, heavy: boolean }
