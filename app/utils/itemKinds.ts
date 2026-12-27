import type { ItemKind } from '~~/data/items'

export const KINDS: Record<ItemKind, string> = { sword: '剣', shield: '盾', armor: '鎧', potion: '道具', quest: '依頼の品', relic: '古代の遺物', spoil: '戦利品' }

/** 品物の後ろに差す光の色 */
export const TINTS: Record<ItemKind, string> = { sword: '#343a41', shield: '#3b332a', armor: '#383532', potion: '#3f1d18', quest: '#3f3623', relic: '#23382f', spoil: '#3b2a1e' }
