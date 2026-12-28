import type { EquipSlot, ItemId } from './items'
import type { QuestId } from './quests'

/** 1段鍛えるのに要る物 */
export interface ForgeStep {
  gold: number
  materials: readonly { id: ItemId, count: number }[]
}

/**
 * 鍛冶屋で武具を鍛える値。鍛えなくても困らない追加の楽しみなので、敵の強さは +0 の武具を基準に決め、
 * 依頼や行き先の条件には使わない
 */
export const SMITHING: {
  quest: QuestId
  gain: Record<EquipSlot, number>
  limits: Partial<Record<ItemId, number>>
  steps: Record<EquipSlot, readonly ForgeStep[]>
  markup: number
} = {
  /** 果たすと、鍛えてもらえるようになる依頼 */
  quest: 'charcoal',
  /** 1段ごとに上がる攻撃力か防御力 */
  gain: { sword: 1, shield: 1, armor: 2 },
  /** 武具ごとの最高の段階。ここにない物は鍛えられない。剣の攻撃力が 17 になると、野犬を強攻撃1回で倒せてしまう */
  limits: { ironSword: 2, soldierSword: 3, steelSword: 3, kiteShield: 2, wardenShield: 3, leatherArmor: 2, mailArmor: 3, plateArmor: 3 },
  /** +1、+2、+3 の順。青銅喰いは一度しか倒せないので、+3 にできる数は限られる */
  steps: {
    sword: [
      { gold: 40, materials: [{ id: 'ironScrap', count: 2 }] },
      { gold: 80, materials: [{ id: 'ironScrap', count: 3 }, { id: 'wraithAsh', count: 2 }] },
      { gold: 140, materials: [{ id: 'beastFang', count: 1 }] }
    ],
    shield: [
      { gold: 30, materials: [{ id: 'houndPelt', count: 3 }] },
      { gold: 60, materials: [{ id: 'ironScrap', count: 2 }, { id: 'silverClasp', count: 1 }] },
      { gold: 100, materials: [{ id: 'beastHorn', count: 1 }] }
    ],
    armor: [
      { gold: 40, materials: [{ id: 'houndPelt', count: 4 }] },
      { gold: 80, materials: [{ id: 'silverClasp', count: 2 }, { id: 'houndTail', count: 2 }] },
      { gold: 140, materials: [{ id: 'beastFang', count: 1 }] }
    ]
  },
  /** 商人が引き取る値段に、1段ごとに上乗せする割合。上がる額は、鍛えるのに払う金貨より少なくする */
  markup: 0.1
}
