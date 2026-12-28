import { PLAYER_COMBAT } from './combat'

export type ItemKind = 'sword' | 'shield' | 'armor' | 'potion' | 'quest' | 'relic' | 'spoil'
export type EquipSlot = 'sword' | 'shield' | 'armor'
export type ItemId =
  | 'ironSword' | 'soldierSword' | 'steelSword' | 'blackSword'
  | 'kiteShield' | 'wardenShield'
  | 'leatherArmor' | 'mailArmor' | 'plateArmor'
  | 'potion' | 'woodenBird' | 'charcoal'
  | 'bronzeShard' | 'plumbBob' | 'starPlate' | 'bronzeFinger'
  | 'houndPelt' | 'houndTail' | 'silverClasp' | 'ironScrap' | 'wraithAsh' | 'shimmerDrop' | 'beastFang' | 'beastHorn'

export interface ItemData {
  name: string
  kind: ItemKind
  description: string
  /** 武器の攻撃力。盾と鎧では防御力 */
  power?: number
  /** 店で買う値段 */
  price?: number
  /** 商人が引き取る値段。古代の遺物、倒した敵の戦利品、店に並ぶ武具だけが売れる。武具は、買って売ると損をする値段にする */
  value?: number
}

export const ITEMS: Record<ItemId, ItemData> = {
  ironSword: { name: '鉄の剣', kind: 'sword', power: 10, description: '旅人なら誰もが提げている、飾り気のない剣。' },
  soldierSword: { name: '王国の長剣', kind: 'sword', power: 12, description: '滅びた王国の兵の長剣。長く櫃に眠っていたのに、刃は鈍っていない。' },
  steelSword: { name: '鋼の長剣', kind: 'sword', power: 13, price: 250, value: 80, description: 'ドゥランが折り返して鍛えた幅広の刃。重さを乗せて斬れる。' },
  blackSword: {
    // 中盤以降に登場させる。今はどこにも置いていない。銘は未定で、決まったらここの名前を変える
    name: '黒の剣', kind: 'sword', power: 14,
    description: '神々が鍛えた魔剣の、数ある分身の一振り。斬ったものの魂を啜り、使い手の活力に変える。何を斬るかによって、天秤は法にも混沌にも傾く。'
  },
  kiteShield: { name: '使い古しの盾', kind: 'shield', power: 4, description: '戦場跡で拾った長盾。へこみの数だけ持ち主が替わった。' },
  wardenShield: { name: '門番の丸盾', kind: 'shield', power: 8, price: 180, value: 60, description: '村の門を守る者のための丸盾。中央の青銅は、刃を滑らせるために丸く打ち出してある。' },
  leatherArmor: { name: '革鎧', kind: 'armor', power: 6, description: '脂を塗り重ねた革の鎧。雨には強いが、刃にはそれなり。' },
  mailArmor: { name: '鎖と鋼の鎧', kind: 'armor', power: 12, price: 310, value: 100, description: '鎖帷子に鋼の板を重ねた鎧。街道を行く隊商の護衛が着る。' },
  plateArmor: { name: '磨き鋼の鎧', kind: 'armor', power: 18, price: 600, value: 200, description: '継ぎ目を真鍮で留めた全身の鋼。大きな獣の爪でも、すぐには通さない。' },
  potion: { name: '赤い薬', kind: 'potion', price: 25, description: '苦い根と蜜を煮詰めた薬。傷の痛みを忘れさせ、体力を取り戻す。' },
  woodenBird: { name: '木彫りの小鳥', kind: 'quest', description: '掌に収まる木彫りの小鳥。腹に「兄さんへ」と彫られ、片方の翼が欠けている。' },
  charcoal: { name: '斧置きの炭', kind: 'quest', description: '窯で五日眠らせた、堅い炭の束。打ち合わせると、鉄のように澄んだ音がする。' },
  bronzeShard: { name: '神代の青銅片', kind: 'relic', value: 45, description: '神々の武具から欠けたという、爪ほどの青銅。どれだけ寒い夜でも、ほのかに温かい。' },
  plumbBob: { name: '石工の下げ振り', kind: 'relic', value: 60, description: '石の傾きを確かめる、糸と錘の道具。王国の刻印がある。錘は、真下を指そうとしない。' },
  starPlate: { name: '星刻の銅板', kind: 'relic', value: 85, description: '今の空には見当たらない星の並びを刻んだ板。王国の星見が残した物らしい。' },
  bronzeFinger: { name: '青銅の指', kind: 'relic', value: 160, description: '獣が抱え込んでいた、大人の腕ほどもある指。像の物にしては、関節が一つ多い。' },
  houndPelt: { name: '野犬の毛皮', kind: 'spoil', value: 8, description: '灰色の硬い毛皮。煮て虱を落とせば、寝床の敷物になる。' },
  houndTail: { name: '野犬の尾', kind: 'spoil', value: 6, description: '房になった尾。羊飼いが、囲いに吊るして野犬を遠ざけるのに使う。' },
  silverClasp: { name: '銀の留め金', kind: 'spoil', value: 24, description: '外套の襟を留める銀の金具。街道で奪われた物らしく、持ち主の名は削られている。' },
  ironScrap: { name: '鉄片', kind: 'spoil', value: 10, description: '折れた刃や馬具の欠片。赤錆の下に、まだ打てる鉄が残っている。' },
  wraithAsh: { name: '亡霊の灰', kind: 'spoil', value: 18, description: '形のほどけた亡霊が残す、冷たい灰。染料に混ぜると、布の色が褪せない。' },
  shimmerDrop: { name: '揺らぎの雫', kind: 'spoil', value: 45, description: '揺らぎが散らずに固まった粒。光にかざすと、中で煙が動き続けている。' },
  beastFang: { name: '青銅喰いの牙', kind: 'spoil', value: 45, description: '神々の武具を噛み砕いてきた牙。鉄のやすりを当てても、傷が付かない。' },
  beastHorn: { name: '青銅喰いの角', kind: 'spoil', value: 150, description: '根元まで青銅の染みた角。両腕で抱えるほど重く、叩くと低く長く唸る。' }
}

/** 旅の始まりに持っている物 */
export const STARTING_GEAR = {
  gold: 25,
  items: { ironSword: 1, kiteShield: 1, leatherArmor: 1, potion: PLAYER_COMBAT.potion.count },
  equipment: { sword: 'ironSword', shield: 'kiteShield', armor: 'leatherArmor' }
} as const satisfies { gold: number, items: Partial<Record<ItemId, number>>, equipment: Record<EquipSlot, ItemId> }

/** 荷物の枠の数。種類ごとに1枠を使い、武具だけは同じ物でも1つずつ枠を使う。身に着けている武具も数える */
export const BAG_SLOTS = 48

/** 重ねずに、1つずつ枠を使う物。空いた枠の分だけ、同じ物をいくつでも持てる */
export const GEAR_KINDS: readonly ItemKind[] = ['sword', 'shield', 'armor']

/** 1つの枠に重ねて持てる数。武具のほかは2つ目の枠を使わないので、持てる数の上限でもある */
export const STACK_LIMITS: Record<ItemKind, number> = { sword: 1, shield: 1, armor: 1, potion: 9, quest: 1, relic: 9, spoil: 20 }

/** 使える物と、捨てられる物。依頼の品は、失うと依頼を果たせなくなるので捨てられない */
export const USABLE_KINDS: readonly ItemKind[] = ['potion']
export const DISCARDABLE_KINDS: readonly ItemKind[] = ['sword', 'shield', 'armor', 'potion', 'relic', 'spoil']

/** 装備の値を、与えるダメージと受けるダメージの倍率に直すときの基準 */
export const GEAR_SCALE = {
  /** この攻撃力で、data/combat.ts のダメージのとおりになる */
  attack: 10,
  /** 受けるダメージは (defense + softness) ÷ (防御力 + softness)。旅の始まりの装備で等倍になる */
  defense: 10,
  softness: 40
} as const

/** 店の品ぞろえ。buys は、値段 (value) の付いた物を引き取るか */
export const SHOPS: Record<'merchant' | 'smith', { goods: readonly ItemId[], buys: boolean }> = {
  merchant: { goods: ['potion', 'wardenShield'], buys: true },
  smith: { goods: ['steelSword', 'mailArmor', 'plateArmor'], buys: false }
}
