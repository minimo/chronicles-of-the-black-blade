import type { AltarId } from '../../data/balance'
import type { SpellId } from '../../data/magic'
import type { QuestId } from '../../data/quests'
import type { EnemyKind } from '../../data/world'
import type { Vec3 } from '../types'
import type { ItemCounts } from './Inventory'

/** 品物や金貨の出どころ。倒した敵、宝箱、依頼の礼 */
export type GainSource = 'foe' | 'chest' | { quest: QuestId }

/** 演出と音のきっかけになる出来事。ロジックは発生を知らせるだけで、結果を待たない */
export type CombatEvent =
  | { type: 'draw' | 'sheathe' | 'dodge' | 'heal' | 'death', position: Vec3 }
  /** 敵の唸り、飛びかかり、最期 */
  | { type: 'growl' | 'lunge' | 'foeDeath', kind: EnemyKind, position: Vec3 }
  | { type: 'swing', position: Vec3, heavy: boolean }
  /** 敵を斬った。kind は斬られた敵 */
  | { type: 'hit', kind: EnemyKind, position: Vec3, direction: Vec3, heavy: boolean }
  | { type: 'guard' | 'guardBreak' | 'hurt', position: Vec3, direction: Vec3 }
  /** ジャストガードで攻撃を弾いた。direction は弾かれた攻撃の向き */
  | { type: 'deflect', position: Vec3, direction: Vec3 }
  /** 亡霊が魔力を溜める、放つ、放った塊が弾ける、輪にして弾く */
  | { type: 'gather', position: Vec3, seconds: number }
  | { type: 'orb' | 'orbBurst' | 'shock', position: Vec3 }
  /** 大型の獣の咆哮と、地響き */
  | { type: 'roar', position: Vec3 }
  | { type: 'stomp', position: Vec3, heavy: boolean }
  /** 魔術を唱え始める、魔力が足りずに途切れる */
  | { type: 'chant', position: Vec3, spell: SpellId }
  | { type: 'fizzle', position: Vec3 }
  /** 魔力の弾丸を撃つ、弾ける。障壁を張る、障壁で受け止める、障壁が消える */
  | { type: 'bolt' | 'boltBurst' | 'barrier' | 'absorb' | 'barrierEnd', position: Vec3 }
  /** 黒の剣が、倒した相手の魂を啜る。position は倒れた相手の位置 */
  | { type: 'soul', position: Vec3 }
  /** 祭壇で祈る、加護が切れる */
  | { type: 'pray' | 'boonEnd', position: Vec3, altar: AltarId }
  /** 祠で祈るか焚き火で休む、宝箱を開ける、刻文に触れる、売り買い、装備の変更、道具を捨てる */
  | { type: 'rest' | 'openChest' | 'read' | 'trade' | 'equip' | 'discard', position: Vec3 }
  /** 荷物に入り切らず、宝箱を開けられない。剣を身に着けていないのに斬ろうとした */
  | { type: 'bagFull' | 'swordless', position: Vec3 }
  /** 家の戸が開く、閉じる */
  | { type: 'openDoor' | 'closeDoor', position: Vec3 }
  | { type: 'gain', position: Vec3, source: GainSource, gold: number, items: ItemCounts }
  | { type: 'quest', position: Vec3, id: QuestId, stage: 'active' | 'ready' | 'done' }
