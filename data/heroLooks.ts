import type { ItemId } from './items'

/** 鎧の見た目。主人公のモデルの、金属の部分だけを染め直す */
export interface ArmorLook {
  color: number
  /** 元の色から染め替える割合 */
  cover: number
  /** 元の画像の明暗を強める倍率 */
  shade: number
  metalness: number
  roughness: number
}

export const ARMOR_LOOKS: Partial<Record<ItemId, ArmorLook>> = {
  leatherArmor: { color: 0x7a4c2c, cover: 1, shade: 2.4, metalness: 0.02, roughness: 0.62 },
  mailArmor: { color: 0x7d8086, cover: 0.75, shade: 1.5, metalness: 0.82, roughness: 0.58 },
  plateArmor: { color: 0xe6e8ee, cover: 0.85, shade: 2.6, metalness: 1, roughness: 0.27 }
}

/** 鎧を外したときの見た目。形は変えられないため、鎧の下に着る、綿を詰めた布の色に染める */
export const UNARMORED_LOOK: ArmorLook = { color: 0x8a7a62, cover: 1, shade: 1.7, metalness: 0, roughness: 0.95 }

/** 鉄の剣の素材を作り替える倍率と色 */
export const BLADE_LOOKS = {
  ironSword: { width: 1.15, thickness: 1.1, color: 0xffffff, roughness: 0.85, shine: 1.5 },
  soldierSword: { width: 1.42, thickness: 1.2, color: 0xd8cfbd, roughness: 0.68, shine: 1.8 },
  steelSword: { width: 1.75, thickness: 1.25, color: 0xf4f6ff, roughness: 0.5, shine: 2.1 }
} as const
