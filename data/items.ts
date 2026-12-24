import { PLAYER_COMBAT } from './combat'

export type ItemKind = 'sword' | 'shield' | 'armor' | 'potion' | 'quest' | 'relic'
export type EquipSlot = 'sword' | 'shield' | 'armor'
export type ItemId =
  | 'ironSword' | 'steelSword' | 'blackSword'
  | 'kiteShield' | 'wardenShield'
  | 'leatherArmor' | 'mailArmor' | 'plateArmor'
  | 'potion' | 'herbScale'
  | 'balanceShard' | 'plumbBob' | 'starPlate' | 'counterweight'

export interface ItemData {
  name: string
  kind: ItemKind
  description: string
  /** 武器の攻撃力。盾と鎧では防御力 */
  power?: number
  /** 店で買う値段 */
  price?: number
  /** 商人が引き取る値段。古代の遺物だけが売れる */
  value?: number
}

export const ITEMS: Record<ItemId, ItemData> = {
  ironSword: { name: '鉄の剣', kind: 'sword', power: 10, description: '破片拾いなら誰もが提げている、飾り気のない剣。' },
  steelSword: { name: '鋼の長剣', kind: 'sword', power: 13, price: 180, description: 'ドゥランが折り返して鍛えた幅広の刃。重さを乗せて斬れる。' },
  blackSword: {
    // 銘は未定。決まったら、ここの名前を変える
    name: '黒の剣', kind: 'sword', power: 14,
    description: '神々が鍛えた魔剣の、数ある分身の一振り。斬ったものの魂を啜り、使い手の活力に変える。何を斬るかによって、天秤は法にも混沌にも傾く。'
  },
  kiteShield: { name: '使い古しの盾', kind: 'shield', power: 4, description: '戦場跡で拾った長盾。へこみの数だけ持ち主が替わった。' },
  wardenShield: { name: '秤守の丸盾', kind: 'shield', power: 8, price: 140, description: '天秤を守る者のための丸盾。中央の青銅は、小さな秤皿を伏せたもの。' },
  leatherArmor: { name: '革鎧', kind: 'armor', power: 6, description: '脂を塗り重ねた革の鎧。雨には強いが、刃にはそれなり。' },
  mailArmor: { name: '鎖と鋼の鎧', kind: 'armor', power: 12, price: 220, description: '鎖帷子に鋼の板を重ねた鎧。街道を行く隊商の護衛が着る。' },
  plateArmor: { name: '磨き鋼の鎧', kind: 'armor', power: 18, price: 420, description: '継ぎ目を真鍮で留めた全身の鋼。大きな獣の爪でも、すぐには通さない。' },
  potion: { name: '赤い薬', kind: 'potion', price: 20, description: '苦い根と蜜を煮詰めた薬。傷の痛みを忘れさせ、体力を取り戻す。' },
  herbScale: { name: '片皿の小秤', kind: 'quest', description: '薬草を量る小さな秤。腕に「兄さんへ」と彫られ、皿が一枚なくなっている。' },
  balanceShard: { name: '天秤の破片', kind: 'relic', value: 45, description: '爪ほどの青銅。掌に載せると、水平に持っていても、ひとりでに片側へ滑っていく。' },
  plumbBob: { name: '石工の下げ振り', kind: 'relic', value: 60, description: '石の傾きを確かめる、糸と錘の道具。王国の刻印がある。錘は、真下を指そうとしない。' },
  starPlate: { name: '星刻の銅板', kind: 'relic', value: 85, description: '天秤が架かっている場所を、星で示したという板。' },
  counterweight: { name: '天秤の分銅', kind: 'relic', value: 160, description: '獣が抱え込んでいた青銅の分銅。日によって、重さが違う。' }
}

/** 旅の始まりに持っている物 */
export const STARTING_GEAR = {
  gold: 25,
  items: { ironSword: 1, kiteShield: 1, leatherArmor: 1, potion: PLAYER_COMBAT.potion.count },
  equipment: { sword: 'ironSword', shield: 'kiteShield', armor: 'leatherArmor' }
} as const satisfies { gold: number, items: Partial<Record<ItemId, number>>, equipment: Record<EquipSlot, ItemId> }

/** 同時に持てる薬の数 */
export const MAX_POTIONS = 9

/** 装備の値を、与えるダメージと受けるダメージの倍率に直すときの基準 */
export const GEAR_SCALE = {
  /** この攻撃力で、data/combat.ts のダメージのとおりになる */
  attack: 10,
  /** 受けるダメージは (defense + softness) ÷ (防御力 + softness)。旅の始まりの装備で等倍になる */
  defense: 10,
  softness: 40
} as const

/** 店の品ぞろえ */
export const SHOPS: Record<'merchant' | 'smith', { goods: readonly ItemId[], buysRelics: boolean }> = {
  merchant: { goods: ['potion', 'wardenShield'], buysRelics: true },
  smith: { goods: ['steelSword', 'mailArmor', 'plateArmor'], buysRelics: false }
}
