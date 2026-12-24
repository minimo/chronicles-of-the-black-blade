import type { EnemyKind } from './world'

export type AltarId = 'law' | 'chaos'

/** 宇宙の均衡。負が法、正が混沌、0 付近が均衡 */
export const BALANCE = {
  limit: 100,
  /** 祈るたびに傾く量 */
  altar: { law: -14, chaos: 14 } satisfies Record<AltarId, number>,
  /** 倒すと傾く量。響きから生まれた物を鎮めると、法へ寄る */
  slain: { hound: 0, marauder: 0, wraith: -2, beast: -10 } satisfies Record<EnemyKind, number>,
  /** 哭き錆で命を吸うたびに傾く量と、戻る体力 */
  soulDrain: { shift: 1.5, heal: 7 },
  /** この値を超えて傾くと、法または混沌の地と呼ばれる */
  tilted: 30,
  /** 見た目が今の値に追い付く早さ (1/秒) */
  easing: 0.5
} as const

/** 祭壇で得る一時的な加護 */
export interface BoonData {
  name: string
  description: string
  duration: number
  /** 受けるダメージ、与えるダメージ、魔力の消費に掛ける倍率と、スタミナの回復の倍率 */
  taken: number
  dealt: number
  cost: number
  staminaRegen: number
}

export const BOONS: Record<AltarId, BoonData> = {
  law: { name: '静律の加護', description: '受ける傷が浅くなり、息が乱れない。', duration: 150, taken: 0.72, dealt: 1, cost: 1, staminaRegen: 1.5 },
  chaos: { name: '渦音の加護', description: '刃と魔術が荒ぶり、魔力をあまり使わない。', duration: 150, taken: 1, dealt: 1.28, cost: 0.6, staminaRegen: 1 }
}

/** 均衡に応じた光。法は冷たい白金、混沌は紫へ寄せる。0 のときは data/rendering.ts の値のまま */
export const BALANCE_LIGHT = {
  law: {
    sun: 0xe9eeff, sunIntensity: 1.12, sky: 1.18,
    /** 暗い所と明るい所の色、彩度の倍率、霧に重ねる色と濃さ */
    shadowTint: 0xc2d2ee, lightTint: 0xf6f8ff, saturation: 0.74, haze: 0xcfdcf2, hazeAmount: 0.1
  },
  chaos: {
    sun: 0xe2a6c0, sunIntensity: 0.74, sky: 0.86,
    shadowTint: 0xab9dd0, lightTint: 0xeadcef, saturation: 0.92, haze: 0x5a2f86, hazeAmount: 0.15
  }
} as const

/** 傾きに応じた、祭壇の光の倍率。自分の側へ傾き切ると toward、逆へ傾き切ると away */
export const ALTAR_GLOW = { toward: 2.3, away: 0.4 } as const

/** 傾くほど育つ結晶と異形の草。どちらも当たり判定はない */
export const GROWTH = {
  seed: 503,
  /** 生える候補の数と、道からの距離の範囲 (m) */
  count: 520,
  road: { min: 2.6, max: 15 },
  /** 芽を出し始める傾き (絶対値) の範囲。この幅だけ傾くと育ち切る */
  sprout: { from: 12, to: 88, span: 16 },
  scale: { min: 0.45, max: 1.15 },
  range: 85
} as const
