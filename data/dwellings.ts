/** 部屋に置く家具。建物の名前から引く。Placement の room で、別の部屋に差し替えられる。null は、中の物まで建物と一体に作ってあるもの */
export const ROOM_MODELS: Record<string, string | null> = {
  house_a: 'house_a_room', house_b: 'house_b_room', house_c: 'house_c_room', hut: 'hut_room', barn: 'barn_room', watchtower: null
}

/** 中に入ると音が響く建物と、残響の強さ */
export const ROOM_ECHO: Record<string, number> = { watchtower: 0.34 }

/** 人の住んでいない建物。炉に火がなく、煙も出ない */
export const ABANDONED: readonly string[] = ['hut']

/** 人が近づくと内側へ開き、離れると閉じる戸 */
export const DOOR = {
  /** 開き始める距離と、閉じ始める距離 (m)。戸口の中心から測る */
  openWithin: 1.75,
  closeBeyond: 2.7,
  /** 戸口と高さがこれより違う者には反応しない (m) */
  reach: 1.6,
  openTime: 0.5,
  closeTime: 0.9,
  /** 開ききった角度 (rad) */
  angle: 2.55,
  thickness: 0.12,
  /** 主人公からこの距離より遠い戸は動かさない (m) */
  activeDistance: 95
} as const

export const ROOM = {
  /** 部屋に入ってから、画面と音が屋内のものに変わりきるまでの早さ */
  easing: 3.2,
  /** 屋外に比べた環境光の強さ */
  light: 0.85,
  /** 屋内でのカメラの距離の上限 (m) */
  cameraDistance: 2.6,
  /** 屋外に比べた風の音の大きさ */
  wind: 0.28,
  /** 開いた戸口から見える家具を描く、家からの距離 (m) */
  drawDistance: 24,
  /** 炉の火と、それが照らす光。forward は薪の手前へ炎を寄せる距離、reach は炉から部屋の中へ光源を寄せる距離、up は火からの高さ (m) */
  hearth: { size: 0.62, forward: 0.17, color: 0xffa45e, intensity: 15, distance: 9, flicker: 0.24, reach: 0.75, up: 0.75 },
  /** 壁に掛けた松明。inward は、壁が白く飛ばないよう、炎から部屋の中へ光源を寄せる距離 (m) */
  lamp: { size: 0.55, color: 0xffa45e, intensity: 22, distance: 9.5, flicker: 0.28, inward: 0.45, up: 0.2 }
} as const

/** 煙突や炭窯から立つ煙 */
export const SMOKE = {
  /** 1か所あたりの煙の数、立ちのぼる高さ、風下へ流れる距離、太さ (m) */
  puffs: 14,
  rise: 7.5,
  drift: 4.2,
  size: { from: 0.45, to: 2.6 },
  /** ひと塊が消えるまでの時間 (秒) */
  life: 11,
  opacity: 0.2,
  color: 0x9a9793,
  range: 170,
  /** 物ごとの濃さと太さの倍率。ここにない物は 1 */
  strength: { kiln: 1.7, oven: 0.7, smithy: 1.2 } as Record<string, number>
} as const
