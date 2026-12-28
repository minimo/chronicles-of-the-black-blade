import type { ItemId } from '../../data/items'
import type { SpellId } from '../../data/magic'
import type { PersonId } from '../../data/people'
import type { QuestId } from '../../data/quests'
import type { EnemyKind } from '../../data/world'
import type { Vec3 } from '../types'
import type { Drop } from './Drops'
import type { ItemCounts } from './Inventory'

/** 品物や金貨の出どころ。敵が地面に落とした物、宝箱、依頼の礼、依頼のために住人から預かった物 */
export type GainSource = 'ground' | 'chest' | { quest: QuestId } | { person: PersonId }

/** 演出と音のきっかけになる出来事。ロジックは発生を知らせるだけで、結果を待たない */
export type CombatEvent =
  | { type: 'draw' | 'sheathe' | 'dodge' | 'heal' | 'death', position: Vec3 }
  /** 敵の唸り、飛びかかり、最期 */
  | { type: 'growl' | 'lunge', kind: EnemyKind, position: Vec3 }
  /** home は、倒れた敵が居着いていた所 */
  | { type: 'foeDeath', kind: EnemyKind, position: Vec3, home: Vec3 }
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
  /** 祠で祈るか焚き火で休む、宝箱を開ける、刻文に触れる、売り買い、武具を鍛える、装備の変更、持ち物を捨てる */
  | { type: 'rest' | 'openChest' | 'read' | 'trade' | 'forge' | 'equip' | 'discard', position: Vec3 }
  /** 荷物に入り切らず、宝箱を開けられないか、落とし物を拾えない。剣を身に着けていないのに斬ろうとした */
  | { type: 'bagFull' | 'swordless', position: Vec3 }
  /** 家の戸が開く、閉じる */
  | { type: 'openDoor' | 'closeDoor', position: Vec3 }
  /** 地面に落ちた物を拾った。position は落ちていた所 */
  | { type: 'pickUp', position: Vec3, drop: Drop }
  /** この旅で初めての品物を、拾うか受け取った。続く gain より先に、1種類ずつ知らせる。金貨と、店で買った物では起こらない */
  | { type: 'discover', position: Vec3, source: GainSource, id: ItemId }
  | { type: 'gain', position: Vec3, source: GainSource, gold: number, items: ItemCounts }
  | { type: 'quest', position: Vec3, id: QuestId, stage: 'active' | 'ready' | 'done' }
