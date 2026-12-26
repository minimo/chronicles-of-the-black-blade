/** 主な場所の中心 */
export const SITES = {
  /** 灯守の村 */
  village: { x: -18, z: 152 },
  /** 斧置きの集落。黒枝の森の入口にあり、木こりと炭焼きが暮らす */
  axeRest: { x: -126, z: 101 },
  /** 轍の集落。東の街道沿いで、行き交う荷車を直し、泊める */
  wheelRuts: { x: 184, z: 92 },
  /** 略奪者の野営地 */
  camp: { x: 97, z: 62 },
  /** 見張り塔の跡 */
  fort: { x: 150, z: -165 },
  /** 青銅喰いの窪 */
  lair: { x: 20, z: -188 },
  /** 風哭き丘の頂 */
  windHill: { x: 140, z: -60 },
  /** 黒枝の森の奥の、枯れ木の窪地 */
  hollow: { x: -165, z: -70 },
  /** 旗立つ野 */
  field: { x: -72, z: -138 }
} as const

/** 人の住む所と、その広さ (m) */
export const SETTLEMENTS = [{ ...SITES.village, radius: 41 }, { ...SITES.axeRest, radius: 17 }, { ...SITES.wheelRuts, radius: 19 }] as const
