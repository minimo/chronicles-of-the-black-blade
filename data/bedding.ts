import type { PersonModel } from './people'

/** 寝台に掛ける布団。長さは m で、高さは寝る面、奥行きは寝台の中央から足のほうへ測る */
export const BEDDING = {
  /** 布の網目の細かさ */
  step: 0.025,
  /** 体のない所での布の高さと、寝台の幅から脇へはみ出す幅 */
  surface: 0.058,
  overhang: 0.045,
  /** 布の重さ。大きいほど、体の脇や脚の間へ沈む (1/m) */
  sag: 9,
  /** 体の太さに足す、布の厚み */
  padding: 0.018,
  /** 首の付け根から襟元までと、足元の端 */
  collar: 0.15,
  foot: 0.915,
  /** 襟元より足側の体は布団に隠れるので、この距離のうちに寝る面まで平らにして、突き抜けを防ぐ */
  tuck: 0.06,
  /** 襟元の線の乱れと、脇へ寄るほど足のほうへ下がる幅 */
  slant: { wave: 0.03, side: 0.05 },
  /** 脇に垂れる布の、角の丸み、下端の高さ、下端の乱れ、襞の深さ */
  drop: { round: 0.03, to: -0.15, uneven: 0.035, flute: 0.016 },
  /** 皺の深さ。crest は体に載った所、loose は体から離れて垂れた所 */
  wrinkle: { crest: 0.006, loose: 0.026 },
  /** 襟元で折り返した敷布の幅と厚み */
  cuff: { width: 0.13, thick: 0.013 },
  /** 引き上げるのと引き下げるのにかかる時間、横になってから引き上げ始めるまでの時間 (秒) */
  pull: { up: 1.3, down: 0.6, delay: 0.7 },
  /** 寝息で上下する割合と、1息の長さ (秒) */
  breath: { depth: 0.014, period: 4.4 },
  /** 布目1枚が覆う長さ */
  tile: 1.6,
  /** 部屋の中の明るさに合わせて頂点に付ける色。hollow は窪みに足す陰 */
  shade: { base: 0.72, hollow: 5, min: 0.42, max: 0.86 },
  /** 骨を包む体の太さ。人ごとの girth を掛ける */
  limbs: { torso: 0.12, hips: 0.115, arm: 0.055, hand: 0.045, thigh: 0.08, shin: 0.06, toe: 0.05 },
  girth: { merchant: 1, smith: 1.25, keeper: 1.05, herbalist: 1 } satisfies Record<PersonModel, number>
} as const

export interface Eye {
  /** 中心。骨を動かす前のモデルを正面から見た位置 (m) */
  at: readonly [number, number]
  /** 目頭から目尻までと、上下の幅の半分 */
  half: readonly [number, number]
}

/** 眠る間に閉じる目。目は顔の画像に描かれているため、まぶたの色で塗って閉じる */
export const EYELIDS = {
  /** 閉じるのと開くのにかかる時間、横になってから閉じ始めるまでの時間 (秒) */
  close: 1.1,
  open: 0.25,
  delay: 0.6,
  lash: 0x1f130d,
  /** 体のモデルに付いている顔の値。別に作った頭の値は villagerHeads.json にある。eyes は両目、front は顔の表とみなす奥行き、upper と lower はまぶたの上下の肌の色 */
  faces: {
    merchant: {
      eyes: [{ at: [-0.0439, 0.8289], half: [0.0225, 0.0125] }, { at: [0.0376, 0.8269], half: [0.0195, 0.0155] }],
      front: 0.03, upper: 0x935a40, lower: 0xa46046
    },
    smith: {
      eyes: [{ at: [-0.04, 0.8416], half: [0.0125, 0.007] }, { at: [0.0325, 0.8416], half: [0.0125, 0.0065] }],
      front: -0.1, upper: 0x95644e, lower: 0xa66b51
    },
    keeper: {
      eyes: [{ at: [-0.0353, 0.8233], half: [0.0195, 0.0105] }, { at: [0.0432, 0.8228], half: [0.0195, 0.0105] }],
      front: 0, upper: 0xa87c68, lower: 0xc08771
    },
    herbalist: {
      eyes: [{ at: [-0.0447, 0.69], half: [0.0205, 0.0125] }, { at: [0.0416, 0.6898], half: [0.0225, 0.0138] }],
      front: 0.04, upper: 0x99755f, lower: 0xaa7863
    }
  } satisfies Record<PersonModel, { eyes: readonly [Eye, Eye], front: number, upper: number, lower: number }>
} as const
