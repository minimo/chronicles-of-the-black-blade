import type { ItemId } from './items'
import type { EnemyKind } from './world'

export interface Loot {
  /** 金貨の範囲。人でない敵は金貨を持たない */
  gold: { min: number, max: number } | null
  /** 落とす品物と、落とす割合 (0 から 1)。それぞれを別々に決める */
  items: readonly { id: ItemId, chance: number, count?: number }[]
}

/** 倒した敵が落とす物。獣と亡霊は体の一部や残した物を必ず落とし、商人に売って金貨に換える */
export const LOOT: Record<EnemyKind, Loot> = {
  hound: { gold: null, items: [{ id: 'houndPelt', chance: 1 }, { id: 'houndTail', chance: 0.4 }] },
  marauder: { gold: { min: 12, max: 20 }, items: [{ id: 'potion', chance: 0.2 }, { id: 'silverClasp', chance: 0.35 }] },
  wraith: { gold: null, items: [{ id: 'wraithAsh', chance: 1 }, { id: 'shimmerDrop', chance: 0.25 }] },
  beast: { gold: null, items: [{ id: 'beastHorn', chance: 1 }, { id: 'beastFang', chance: 1, count: 2 }] }
}
