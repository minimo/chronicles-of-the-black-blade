import type { Vec3Tuple } from '../game/types'

const DEG = Math.PI / 180
const TAU = Math.PI * 2

/** 直方体の石造物。x, z は中心、base は底面の高さ */
export interface BlockSpec {
  x: number
  z: number
  width: number
  depth: number
  height: number
  base?: number
  yaw?: number
}

export interface PillarSpec {
  x: number
  z: number
  radius: number
  height: number
}

export interface RampSpec {
  x: number
  z: number
  width: number
  length: number
  height: number
  /** 上り方向の角度。+Z を 0 とする */
  yaw: number
}

/** 置く物。model は素材の glb の中の名前。yaw 0 で正面が +Z を向く */
export interface Placement {
  model: string
  x: number
  z: number
  yaw?: number
  scale?: number
  /** 地面へ余分に沈める深さ (m) */
  sink?: number
  /** 部屋に置く家具。渡さなければ建物ごとの物 (data/dwellings.ts) */
  room?: string
}

export type EnemyKind = 'hound' | 'marauder' | 'wraith' | 'beast'

export interface EnemySpawn {
  kind: EnemyKind
  x: number
  z: number
  /** 渡さなければ、向きは乱数で決まる */
  yaw?: number
  /** 均衡の値がこの範囲にある間だけ現れる。法へ寄ると亡霊が減り、混沌へ寄ると増える */
  balance?: { from?: number, to?: number }
}

/** 当たり判定の形。座標は物の足元が原点 */
export interface Solid {
  /** [中心 x, y, z, 幅, 高さ, 奥行き, yaw] */
  boxes?: readonly (readonly number[])[]
  /** [中心 x, y, z, 半径, 高さ] */
  cylinders?: readonly (readonly number[])[]
  hulls?: readonly (readonly Vec3Tuple[])[]
}

// ---- 遺跡 ----

const STEP = { count: 8, height: 0.22, depth: 0.42 }
const PLATFORM = { x: 17, z: 2, size: 7, height: STEP.count * STEP.height }
const PILLAR_HEIGHTS = [4.6, 4.6, 2.1, 4.6, 1.2, 4.6, 3.3, 4.6]

const stairs: BlockSpec[] = Array.from({ length: STEP.count }, (_, i) => ({
  // 西側から基壇へ上る。各段は地面から積み上げた直方体
  x: PLATFORM.x - PLATFORM.size / 2 - STEP.depth * (STEP.count - i - 0.5),
  z: PLATFORM.z,
  width: STEP.depth,
  depth: 3.2,
  height: STEP.height * (i + 1)
}))

/** 王国が、神々の武具の破片を掘るために築いた神殿の跡 */
export const RUINS = {
  walls: [
    // 屋根の落ちた広間。南に入口、東に狭い通路がある
    { x: -4.4, z: -9, width: 6.2, depth: 0.9, height: 4.2 },
    { x: 4.4, z: -9, width: 6.2, depth: 0.9, height: 3.6 },
    { x: 0, z: -21, width: 15, depth: 0.9, height: 4.8 },
    { x: -7.05, z: -15, width: 0.9, depth: 11.1, height: 4.2 },
    { x: 7.05, z: -17, width: 0.9, depth: 7.1, height: 3.8 },
    { x: 9.6, z: -14.2, width: 0.9, depth: 12.5, height: 3.4 },
    // 単独の低い壁。カメラとの間に挟まる状況を作る
    { x: -4, z: 5.5, width: 4.5, depth: 0.8, height: 1.5, yaw: 0.35 }
  ] satisfies BlockSpec[] as BlockSpec[],
  platform: {
    x: PLATFORM.x, z: PLATFORM.z, width: PLATFORM.size, depth: PLATFORM.size, height: PLATFORM.height
  } satisfies BlockSpec as BlockSpec,
  stairs,
  ramp: {
    x: PLATFORM.x, z: PLATFORM.z + PLATFORM.size / 2 + 2.1, width: 3, length: 4.2,
    height: PLATFORM.height, yaw: 180 * DEG
  } satisfies RampSpec as RampSpec,
  pillars: PILLAR_HEIGHTS.map((height, i): PillarSpec => {
    const angle = (i / PILLAR_HEIGHTS.length) * TAU
    return { x: -17 + Math.cos(angle) * 5, z: 1 + Math.sin(angle) * 5, radius: 0.48, height }
  }),
  banners: [
    { x: -3.6, z: -8.5, y: 3.7 },
    { x: 3.6, z: -8.5, y: 3.3 }
  ],
  /** 壁の足元に崩れ落ちた石。perMeter は壁1mあたりの数 */
  rubble: { perMeter: 2.4, perPillar: 7, spread: 1.5, size: { min: 0.12, max: 0.6 } }
} as const

// ---- 村 ----

const VILLAGE = { x: -18, z: 152 }

/** 村の中心から見た位置に、正面を中心へ向けて置く */
const around = (model: string, dx: number, dz: number, turn = 0): Placement => ({
  model, x: VILLAGE.x + dx, z: VILLAGE.z + dz, yaw: Math.atan2(-dx, -dz) + turn
})
const inVillage = (model: string, dx: number, dz: number, yaw = 0, more: Pick<Placement, 'scale' | 'sink'> = {}): Placement =>
  ({ model, x: VILLAGE.x + dx, z: VILLAGE.z + dz, yaw, ...more })

/** 中心から radius の円に沿って並べる。角度は +Z を 0 とし、正面は外を向く */
function ring (model: string, center: { x: number, z: number }, radius: number, from: number, to: number, count: number, broken: readonly number[] = []): Placement[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = from + ((to - from) * (i + 0.5)) / count
    return {
      model: broken.includes(i) ? `${model}_broken` : model,
      x: center.x + Math.sin(angle) * radius, z: center.z + Math.cos(angle) * radius, yaw: angle
    }
  })
}

const VILLAGE_GATE = { x: -14, z: 116 }
const WALL_RADIUS = Math.hypot(VILLAGE_GATE.x - VILLAGE.x, VILLAGE_GATE.z - VILLAGE.z)
const GATE_ANGLE = Math.atan2(VILLAGE_GATE.x - VILLAGE.x, VILLAGE_GATE.z - VILLAGE.z)
const SECTION = 4 / WALL_RADIUS
const GATE_GAP = 2.3 / WALL_RADIUS

/** 広場の女神像の倍率と、台座の高さ (m)。台座は tools/assets/build_structures.py の goddess_base */
const GODDESS = { scale: 1.6, base: 1.04 }

/** 灯守の村。女神に灯を供えてきた人々が、柵の内側に身を寄せる */
const village: Placement[] = [
  { model: 'gate_wood', ...VILLAGE_GATE, yaw: GATE_ANGLE },
  ...ring('palisade', VILLAGE, WALL_RADIUS, GATE_ANGLE - GATE_GAP - SECTION * 11, GATE_ANGLE - GATE_GAP, 11, [3, 8]),
  ...ring('palisade', VILLAGE, WALL_RADIUS, GATE_ANGLE + GATE_GAP, GATE_ANGLE + GATE_GAP + SECTION * 12, 12, [5, 10, 11]),
  inVillage('goddess_base', 0, 0, GATE_ANGLE),
  inVillage('well', -8, 5, 0.6),
  around('house_b', -21, -6),
  around('house_a', 20, -9),
  around('house_a', -13, -20, 0.1),
  around('house_c', 16, -22, -0.1),
  around('barn', 22, 12),
  around('smithy', -21, 12, 0.15),
  around('house_a', 5, 24, -0.12),
  around('house_c', -12, 25, 0.1),
  around('stall', 9, -8, 0.2),
  around('stall', -6, -10, -0.15),
  inVillage('cart', 11, 4, 1.1),
  inVillage('haystack', -32.6, 20.6),
  inVillage('woodpile', -26, -10.5, 1.3),
  inVillage('woodpile', 0.5, 27.4, 0.3),
  ...Array.from({ length: 11 }, (_, i) => inVillage('fence', -34 + i * 3.15, 40 + Math.sin(i * 0.9) * 0.4, 0.05)),
  ...Array.from({ length: 6 }, (_, i) => inVillage('fence', -35.8 - i * 0.2, 38 - i * 3.15, Math.PI / 2 + 0.06))
]

// ---- そのほかの場所 ----

/** 斧置きの集落。黒枝の森の入口にあり、木こりと炭焼きが暮らす */
const AXE_REST = { x: -126, z: 101 }
/** 轍の集落。東の街道沿いで、行き交う荷車を直し、泊める */
const WHEEL_RUTS = { x: 184, z: 92 }
const CAMP = { x: 97, z: 62 }
const FORT = { x: 150, z: -165 }
const LAIR = { x: 20, z: -188 }
const LAW = { x: 140, z: -60 }
const CHAOS = { x: -165, z: -70 }
const FIELD = { x: -72, z: -138 }
const at = (origin: { x: number, z: number }) => (model: string, dx: number, dz: number, yaw = 0, scale = 1, room?: string): Placement => ({
  model, x: origin.x + dx, z: origin.z + dz, yaw, scale, ...(room && { room })
})
const axeRest = at(AXE_REST)
const wheelRuts = at(WHEEL_RUTS)
const camp = at(CAMP)
const fort = at(FORT)
const lair = at(LAIR)
const field = at(FIELD)

/** 主な場所の中心 */
export const SITES = {
  village: VILLAGE, axeRest: AXE_REST, wheelRuts: WHEEL_RUTS, camp: CAMP, fort: FORT, lair: LAIR, law: LAW, chaos: CHAOS, field: FIELD
} as const

/** 人の住む所と、その広さ (m) */
export const SETTLEMENTS = [{ ...VILLAGE, radius: 41 }, { ...AXE_REST, radius: 17 }, { ...WHEEL_RUTS, radius: 19 }] as const

export const WORLD = {
  seed: 7319,
  /** 村の門を出た所。北の遺跡を望む */
  spawn: { x: -11.5, z: 107, yaw: Math.PI - 0.12 },
  /** この高さより下に落ちたら開始地点へ戻す */
  killHeight: -40,

  terrain: {
    size: 500,
    segments: 250,
    /** 緩やかな起伏。scale は細かさ、height は高低差 (m) */
    undulation: [
      { scale: 0.0105, height: 12, offset: 50 },
      { scale: 0.034, height: 3.2, offset: 9 },
      { scale: 0.075, height: 1.5, offset: 50 }
    ],
    /** 大きな丘。height を負にすると窪地になる */
    uplands: [
      { x: 150, z: -70, height: 24, spread: 40 },
      { x: 205, z: 12, height: 19, spread: 34 },
      { x: 92, z: -118, height: 11, spread: 26 },
      { x: 168, z: -168, height: 8, spread: 36 },
      { x: -58, z: -62, height: 7, spread: 24 },
      { x: 62, z: 152, height: 9, spread: 26 },
      { x: 135, z: 145, height: 15, spread: 32 },
      { x: -215, z: 125, height: 14, spread: 36 },
      { x: -165, z: -70, height: -8, spread: 26 }
    ],
    /** 平らにならす所。radius までを height にそろえ、blend の幅で周りへつなぐ */
    flats: [
      { x: 0, z: 0, radius: 25, blend: 24, height: 0 },
      { ...VILLAGE, radius: 41, blend: 26, height: 1.5 },
      { ...LAW, radius: 9, blend: 20, height: 25 },
      { ...CHAOS, radius: 9, blend: 15, height: -7.5 },
      { ...CAMP, radius: 15, blend: 14, height: 3 },
      { ...FORT, radius: 19, blend: 18, height: 9 },
      { ...LAIR, radius: 29, blend: 12, height: 1 },
      { ...AXE_REST, radius: 14, blend: 17, height: -1.9 },
      { ...WHEEL_RUTS, radius: 16, blend: 17, height: 2.3 }
    ],
    /** ならした後に盛り上げる、遺跡のそばの丘 */
    hills: [
      { x: 32, z: -30, height: 6, spread: 9 },
      // 登坂限界を超える急斜面。登れないことの確認にも使う
      { x: -34, z: 32, height: 15, spread: 6 }
    ],
    /** 獣のねぐらを囲む岩壁。south の側だけが開いている */
    basin: { ...LAIR, inner: 29, crest: 37, outer: 54, height: 13, opening: 0.2, openingBlend: 0.17 },
    rim: { start: 226, end: 245, height: 27 },
    /** 急な所に加える岩の尾根。歩ける緩やかな所には効かない */
    ridges: [{ scale: 0.13, height: 7 }, { scale: 0.052, height: 13 }],
    /** 遺跡の中では、道のために地面をならさない */
    roadFree: { x: 0, z: 0, radius: 26, blend: 8 }
  },

  /** 人の通う道。点を滑らかにつなぐ */
  roads: {
    /** 踏み固めた幅の半分と、地面をならす幅の半分 (m) */
    width: 1.5,
    shoulder: 7,
    lines: [
      // 村から遺跡へ
      [[-18, 146], [-15.5, 130], [-14, 116], [-11, 102], [-6, 84], [2, 58], [3, 36], [0, 20], [0, -8]],
      // 東西を貫く街道
      [[-240, 98], [-190, 94], [-130, 88], [-70, 78], [-6, 84], [45, 87], [92, 78], [150, 82], [240, 70]],
      // 遺跡から東の丘の祭壇へ
      [[3, 34], [30, 22], [52, 2], [78, -20], [104, -34], [133, -56]],
      // 西の森の奥へ
      [[-70, 78], [-98, 52], [-128, 20], [-146, -18], [-150, -46], [-159, -62]],
      // 遺跡の西を回って獣のねぐらへ
      [[1, 28], [-26, 20], [-46, -8], [-44, -46], [-24, -84], [4, -118], [20, -148], [20, -176]],
      // 祭壇の丘から古い砦を経てねぐらの手前へ
      [[140, -66], [146, -100], [146, -140], [130, -152], [84, -146], [44, -140], [18, -136]],
      // 村の中と東の街道への近道
      [[-18, 146], [-6, 151], [6, 152], [20, 150], [33, 139], [43, 122], [52, 104], [58, 87]],
      // 古戦場への踏み跡
      [[-24, -84], [-50, -108], [-68, -128]]
    ] as readonly (readonly (readonly [number, number])[])[]
  },

  /** 踏み荒らされて土が見える所と、石を敷いた所 */
  clearings: [
    { ...VILLAGE, radius: 13, kind: 'dirt' },
    { ...AXE_REST, radius: 7.5, kind: 'dirt' },
    { ...WHEEL_RUTS, radius: 9, kind: 'dirt' },
    { ...CAMP, radius: 9, kind: 'dirt' },
    { ...LAIR, radius: 25, kind: 'dirt' },
    { ...CHAOS, radius: 14, kind: 'dirt' },
    { ...FIELD, radius: 10, kind: 'dirt' },
    { ...LAW, radius: 9.5, kind: 'paved' },
    { ...FORT, radius: 13, kind: 'paved' },
    { x: -17, z: 1, radius: 6.4, kind: 'paved' }
  ] as const,
  /** 祭壇の力が周りの草木の色を変える */
  influence: {
    law: { ...LAW, inner: 8, outer: 34 },
    chaos: { ...CHAOS, inner: 10, outer: 46 }
  },

  /** まとめて描く場所ごとの構造物。structures.glb にある物 */
  sites: {
    village,
    axeRest: [
      axeRest('house_a', -10.5, 3, 1.8), axeRest('house_c', 0.5, 11.5, Math.PI - 0.1), axeRest('house_c', 11, 3.5, -1.75),
      axeRest('woodpile', -6.2, -5.6, 1.2), axeRest('woodpile', -8, -6.4, 1.2), axeRest('woodpile', 5.4, 12.6, 0.1), axeRest('woodpile', 11.6, -2.6, -1.4),
      axeRest('fence', -12.6, -3.4, 1.3), axeRest('fence', 13.6, 8.8, 0.9), axeRest('signpost', 4.6, -10.4, -0.3)
    ],
    wheelRuts: [
      wheelRuts('house_b', 0.5, 13, Math.PI + 0.06, 1, 'inn_room'), wheelRuts('house_c', -13, 3, 1.75), wheelRuts('barn', 14, 4.5, -1.8),
      wheelRuts('well', -6.4, 8.4, 0.5), wheelRuts('cart', 7.6, 0.2, 0.25), wheelRuts('cart_broken', 3.4, -4.6, 1.75),
      wheelRuts('haystack', 14.6, 13.4), wheelRuts('woodpile', -8.6, 13.4, 0.2), wheelRuts('signpost', -6.4, -11.2, 0.35),
      wheelRuts('fence', -14.4, -3.6, 1.45), wheelRuts('fence', -14, 8.8, 1.6), wheelRuts('fence', 9.4, 16.6, 0.1)
    ],
    road: [
      { model: 'signpost', x: -9.5, z: 80, yaw: 0.4 },
      { model: 'menhir_b', x: -2.5, z: 45, yaw: 0.6 },
      { model: 'menhir_a', x: 8, z: 42, yaw: 2.2 },
      { model: 'cart_broken', x: 47, z: 90.5, yaw: 1.9 },
      { model: 'menhir_a', x: 61, z: -8, yaw: 1 },
      { model: 'menhir_c', x: 104, z: -26, yaw: 0.2 },
      { model: 'menhir_b', x: 118, z: -47, yaw: 2 },
      { model: 'menhir_c', x: -101, z: 56, yaw: 1.2 },
      { model: 'fence', x: -30, z: 84, yaw: 0.08 },
      { model: 'fence', x: -33.2, z: 84.4, yaw: 0.12 },
      { model: 'fence', x: -39.5, z: 84.8, yaw: 0.05 },
      { model: 'fence', x: 20, z: 90, yaw: -0.04 },
      { model: 'fence', x: 23.2, z: 90.2, yaw: -0.08 }
    ],
    /** 丘を巡る立石の輪 */
    circle: Array.from({ length: 7 }, (_, i) => {
      const angle = (i / 7) * TAU + 0.3
      return {
        model: `menhir_${'abc'[i % 3]}`, x: 84 + Math.sin(angle) * 6.5, z: -112 + Math.cos(angle) * 6.5, yaw: angle, sink: 0.2
      }
    }),
    /** 捨てられた狩人の小屋。斜面にあるため、戸口の前が高くならない向きに置く */
    hunter: [
      { model: 'hut', x: -112, z: 55, yaw: 1.45 },
      { model: 'woodpile', x: -106.5, z: 58.5, yaw: 1 },
      { model: 'fence', x: -104, z: 51, yaw: 1.9 }
    ],
    /** 街道を見張る略奪者の野営地 */
    camp: [
      camp('lookout', 9, -7, -0.7),
      camp('tent', -6, -8, 0.6), camp('tent', 3, -11, -0.15), camp('tent', 10, 4, -1.9),
      camp('stakes', -11, 7, 0.5), camp('stakes', -13.5, 2.5, 1.3), camp('stakes', 3, 12, 0.1),
      camp('standard', -8, 8.5, 0.3), camp('standard', 6, 10, -0.2), camp('debris', -2, 9),
      camp('woodpile', -11, -4, 1.9)
    ],
    /** 谷を守っていた砦の跡 */
    fort: [
      fort('standard', -4, 10, 0.4), fort('standard', 7, 8, -0.3), fort('stakes', -9, 13, 0.4), fort('debris', 2, 3), fort('tent', 6, -2, 0.5)
    ],
    law: [{ model: 'law_altar', ...LAW, yaw: -0.98 }],
    chaos: [{ model: 'chaos_altar', ...CHAOS, yaw: 0.7 }],
    /** 神々の武具の破片を奪い合った兵の旗が残る */
    field: [
      field('standard', 0, 0, 0.3), field('standard', -8, 5, -0.4), field('standard', 9, -6, 0.8), field('standard', -4, -11, 1.4),
      field('standard', 13, 7, -0.1), field('standard', -15, -6, 0.6), field('stakes', 5, 6, 0.4), field('stakes', -10, -2, 1.7), field('stakes', 2, -7, 2.6),
      field('bones', -3, 3, 1.1), field('debris', 4, 0), field('debris', -7, -7), field('debris', 9, 3), field('cart_broken', 14, -1, 0.7)
    ],
    /** 青銅喰いの窪。神々の争いで落ちた大盾と、獣が集めた骨 */
    lair: [
      lair('fallen_shield', 3, -19, 0.12), lair('bones', -17, -8, 0.8), lair('bones', 18, 2, -1.9), lair('bones', -13, 14, 2.4),
      lair('debris', -8, -14), lair('debris', 9, -9), lair('debris', 14, 12), lair('debris', -18, 5), lair('debris', -3, 17),
      lair('menhir_c', -7.5, 27, 0.4), lair('menhir_c', 8, 27.5, 2.1)
    ]
  } satisfies Record<string, Placement[]> as Record<string, Placement[]>,

  /** 数の多い小物。furnishings.glb と ruins.glb にある物 */
  furnishings: [
    { model: 'statue', x: -17, z: 1, yaw: 1.4, scale: 1.55 },
    { model: 'log', x: -11.5, z: 9.5, yaw: 0.6 },
    { model: 'log', x: 24, z: 14, yaw: -0.9, scale: 1.1 },
    { model: 'stump', x: -8.5, z: 17 },
    { model: 'stump', x: 13, z: 19, yaw: 2, scale: 1.15 },
    // 村。女神像は台座の上に立てる
    inVillage('statue', 0, 0, GATE_ANGLE, { scale: GODDESS.scale, sink: -GODDESS.base }),
    inVillage('firepit', 5, 6), inVillage('stool', 6.8, 5.2, 1), inVillage('stool', 5.4, 7.9, 2), inVillage('stool', 3.3, 6.8, 0.3),
    inVillage('barrel', 11.6, -9.6), inVillage('barrel', 12.2, -8.8), inVillage('crate', 7.2, -10.8, 0.5), inVillage('basket', 6.4, -9.6, 0.3),
    inVillage('crate', -8.4, -9.4, 0.9), inVillage('barrel', -8.9, -12), inVillage('basket', -4.4, -11.8, 1.4), inVillage('bucket', -6.4, 4.8),
    inVillage('barrel', -15, 13.6), inVillage('barrel', -14.7, 14.5), inVillage('crate', -17.5, 17.2, 0.3), inVillage('table', -2.5, 11, 0.4),
    inVillage('barrel', 14.6, 9), inVillage('crate', 15.6, 16.2, 1.2), inVillage('crate', 15.4, 16.7, 1.35), inVillage('bucket', 13.8, 9.6),
    inVillage('stump', -24.2, -12.6, 0.4), inVillage('crate', 8.3, 18.6, 0.2), inVillage('barrel', 0.6, 19.8),
    // 斧置きの集落と、轍の集落
    axeRest('firepit', 0, 0), axeRest('log', -2.3, 0.9, 1.2, 0.8), axeRest('stool', 1.5, -0.9, 2), axeRest('stool', 1.2, 1.3, 0.4),
    axeRest('stump', -3.4, -6.6, 0.4, 1.1), axeRest('stump', -1.2, -7.4, 1.7), axeRest('log', -11, -8.4, 1.3, 1.2), axeRest('log', 8.6, -7.4, 1.1, 1.3),
    axeRest('barrel', -6.6, 6.2), axeRest('bucket', -6.8, 5.2), axeRest('basket', 3.6, 8.2, 0.7), axeRest('crate', 7.6, 6.4, 0.5),
    wheelRuts('table', -2.6, 7.6, 1.5), wheelRuts('stool', -3.9, 7.2, 1), wheelRuts('stool', -1.4, 8, 2.2), wheelRuts('stool', -2.8, 5.9, 0.4),
    wheelRuts('barrel', 4.8, 8.6), wheelRuts('barrel', 5.6, 8.9), wheelRuts('crate', 9.2, 9.8, 0.4), wheelRuts('crate', 9.1, 9.1, 0.55),
    wheelRuts('crate', 1, -7.4, 1.9), wheelRuts('basket', -9.2, 6.4, 0.6), wheelRuts('bucket', -5, 7.6), wheelRuts('barrel', -10.2, -0.4),
    // 街道の荷車、野営地、小屋
    { model: 'crate', x: 49.6, z: 92, yaw: 0.6 }, { model: 'crate', x: 44.6, z: 88.6, yaw: 2 }, { model: 'barrel', x: 50.6, z: 89.2 },
    camp('firepit', 0, 0), camp('stool', 1.6, 0.8, 1), camp('log', -2.4, -1.6, 0.9), camp('crate', -8.6, -5.4, 0.3), camp('crate', -8.2, -6.1, 0.5),
    camp('barrel', 6.6, -9), camp('barrel', 7.4, -9.6), camp('crate', 7.6, 6.4, 1.5), camp('table', 3.6, -4.6, 0.3), camp('barrel', -5, 3.6),
    fort('firepit', 0.5, 6), fort('crate', 4, 2.4, 0.7), fort('barrel', 9.4, 1.2), fort('log', -2.6, 5.2, 1.7),
    { model: 'stump', x: -104, z: 61.5, yaw: 1 }, { model: 'barrel', x: -109.55, z: 57.2 },
    // 倒木と切り株
    { model: 'log', x: -92, z: 40, yaw: 0.4, scale: 1.4 }, { model: 'log', x: -137, z: -6, yaw: 2.1, scale: 1.3 }, { model: 'log', x: 30, z: 60, yaw: 1.2 },
    { model: 'stump', x: -84, z: 62, scale: 1.3 }, { model: 'stump', x: -122, z: 36, scale: 1.2 }, { model: 'log', x: -56, z: -96, yaw: 0.8, scale: 1.2 },
    { model: 'statue', x: 137, z: -156, yaw: -0.4, scale: 1.4 },
    // 葉を落とした古木
    { model: 'oldtree', x: 16, z: 104, yaw: 0.8, scale: 2.4, sink: 0.3 }, { model: 'oldtree', x: -132, z: 34, yaw: 2, scale: 3.2, sink: 0.4 },
    { model: 'oldtree', x: -184, z: -58, yaw: 1.1, scale: 3, sink: 0.5 }, { model: 'oldtree', x: -148, z: -86, yaw: 4, scale: 2.8, sink: 0.5 },
    { model: 'oldtree', x: -56, z: -126, yaw: 3, scale: 2.7, sink: 0.4 }, { model: 'oldtree', x: 56, z: -36, yaw: 5, scale: 2.3, sink: 0.3 },
    { model: 'oldtree', x: 4, z: -138, yaw: 0.4, scale: 2.5, sink: 0.4 }, { model: 'oldtree', x: 118, z: 100, yaw: 2.4, scale: 2.6, sink: 0.4 },
    { model: 'oldtree', x: -62, z: 116, yaw: 1.6, scale: 2.2, sink: 0.3 }
  ] satisfies Placement[] as Placement[],

  /** 砦の跡に残る塔、城壁、門 */
  masonry: [
    { model: 'tower', x: 161, z: -178, yaw: 0.4, sink: 1 },
    { model: 'curtain', x: 143.5, z: -183, yaw: 0.12, sink: 1 },
    { model: 'curtain', x: 129.5, z: -174, yaw: 1.25, sink: 2.2 }
  ] satisfies Placement[] as Placement[],

  /** 人は止まるが、カメラと視線は遮らない細い物 */
  thinModels: [
    'standard', 'signpost', 'fence', 'stakes', 'pen_gate', 'clothesline', 'dryrack', 'scarecrow', 'tools', 'washtub', 'trough', 'manger', 'sawbuck', 'chopblock',
    'wheels', 'grindstone', 'barrow', 'skeps'
  ] as readonly string[],
  /** 物ごとの当たり判定。構造物の分は structureSolids.json にある */
  solids: {
    statue: { boxes: [[0, 0.8, 0, 1.1, 1.6, 1.1, 0]] },
    log: { boxes: [[0, 0.3, 0, 3.6, 0.6, 0.6, 0]] },
    stump: { cylinders: [[0, 0.2, 0, 0.42, 0.4]] },
    barrel: { cylinders: [[0, 0.44, 0, 0.36, 0.88]] },
    crate: { boxes: [[0, 0.18, 0, 0.84, 0.36, 0.42, 0]] },
    table: { boxes: [[0, 0.28, 0, 1.8, 0.56, 0.68, 0]] },
    firepit: { cylinders: [[0, 0.16, 0, 0.7, 0.34]] },
    oldtree: { cylinders: [[0, 1, 0, 0.3, 2]] },
    tower: { cylinders: [[0, 6.5, 0, 7.7, 14]] },
    curtain: { boxes: [[0, 4.3, 0, 14.8, 8.6, 2.2, 0]] },
    chest: { boxes: [[0, 0.3, 0, 0.98, 0.6, 0.56, 0]] },
    tablet: { boxes: [[0, 0.62, 0, 0.92, 1.24, 0.2, 0]] }
  } satisfies Record<string, Solid> as Record<string, Solid>,

  torches: [
    // 遺跡
    { x: -1.9, z: -7.9 }, { x: 1.9, z: -7.9 }, { x: 13, z: 4.6 }, { x: -14.6, z: 3 },
    // 村の門と広場
    { x: -17.6, z: 114.4 }, { x: -10.2, z: 114 }, { x: -9, z: 141 }, { x: -29, z: 144 }, { x: -27, z: 166 }, { x: -8, z: 168 },
    // 斧置きの集落と、轍の集落
    { x: AXE_REST.x - 3.2, z: AXE_REST.z - 10.6 }, { x: AXE_REST.x + 7.6, z: AXE_REST.z + 9.4 },
    { x: WHEEL_RUTS.x + 3.2, z: WHEEL_RUTS.z - 10.8 }, { x: WHEEL_RUTS.x - 8.8, z: WHEEL_RUTS.z - 1.6 },
    // 街道、野営地、砦、ねぐらの入口
    { x: -9.8, z: 78 }, { x: 85, z: 71.5 }, { x: 102, z: 71.5 }, { x: 139, z: -148 }, { x: 155, z: -153 }, { x: 14.5, z: -157 }, { x: 25.5, z: -157 }
  ],
  torch: { height: 1.7, poleRadius: 0.09 },
  /** 薪の炎。height は地面からの高さ */
  campfires: [
    { x: VILLAGE.x + 5, z: VILLAGE.z + 6, height: 0.12, size: 1.25 },
    { ...CAMP, height: 0.12, size: 1.2 },
    { ...AXE_REST, height: 0.12, size: 1.1 },
    { x: FORT.x + 0.5, z: FORT.z + 6, height: 0.12, size: 1 }
  ],
  /** 広場の女神に供えた灯。side は女神から見た左右、front は前への距離、height は地面からの高さ (m) */
  offerings: {
    x: VILLAGE.x, z: VILLAGE.z, yaw: GATE_ANGLE,
    lamps: [{ side: -0.8, front: 1.72, height: 0.52 }, { side: 0.05, front: 1.78, height: 0.52 }, { side: 0.78, front: 1.7, height: 0.52 }]
  },
  /** 祭壇から漏れる光 */
  glows: [
    { ...LAW, height: 2.6, color: 0xd8e6ff, intensity: 22, distance: 16 },
    { ...CHAOS, height: 1.9, color: 0x9b52ff, intensity: 34, distance: 17 }
  ],

  forests: {
    seed: 41,
    /** 円の範囲と本数。何もない草原にもまばらに生える */
    groves: [
      { x: -145, z: 22, radius: 74, count: 330 },
      { x: -192, z: -62, radius: 46, count: 105 },
      { x: -118, z: -78, radius: 38, count: 62 },
      { x: -30, z: -28, radius: 14, count: 16 },
      { x: -36, z: -204, radius: 34, count: 46 },
      { x: 82, z: -206, radius: 30, count: 34 },
      { x: 192, z: 134, radius: 40, count: 58 },
      { x: -104, z: 186, radius: 40, count: 50 },
      { x: 62, z: 196, radius: 34, count: 34 },
      { x: 205, z: -110, radius: 32, count: 30 },
      { x: 0, z: 0, radius: 222, count: 170 }
    ],
    spacing: 3.6,
    maxSlope: 34 * DEG,
    scale: { min: 0.72, max: 1.2 },
    trunkRadius: 0.3,
    colliderHeight: 5,
    /** 道と構造物から離す距離 (m) */
    clearance: { road: 4.6, structure: 3.2 },
    /** 開けた景色を残す所 */
    open: [
      { x: 0, z: 14, radius: 25 }, { x: -6, z: 92, radius: 22 }, { ...VILLAGE, radius: 40 }, { ...LAW, radius: 24 }, { ...CHAOS, radius: 11 },
      { ...LAIR, radius: 34 }, { ...CAMP, radius: 16 }, { ...FORT, radius: 24 }, { ...FIELD, radius: 20 }, { x: 84, z: -112, radius: 16 }
    ],
    /** 立体の木と1枚絵の木を入れ替える距離 (m)。この幅で溶かし合わせる */
    detail: { from: 44, to: 52 },
    capacity: 220
  },

  rocks: {
    seed: 97,
    count: 210,
    spacing: 5,
    radius: { min: 0.35, max: 1.7 },
    /** 岩の周りに残す、道と構造物からの距離 (m) */
    clearance: { road: 3.4, structure: 1.4 },
    chunk: 60,
    /** 外周の岩壁に埋める大岩 */
    crags: [
      { count: 210, from: 225, to: 229, sink: 0.35, scale: { min: 1.6, max: 5 } },
      { count: 150, from: 232, to: 239, sink: 0.62, scale: { min: 5, max: 11 } },
      { count: 80, from: 241, to: 247, sink: 0.5, scale: { min: 5, max: 11 } }
    ],
    /** 急斜面を覆う岩。数と、中心からの距離 */
    outcrops: [
      { x: -34, z: 32, count: 4, from: 0.5, to: 2.5, sink: 0.35, scale: { min: 1.8, max: 2.8 }, opening: 0 },
      { x: -34, z: 32, count: 13, from: 9, to: 12.5, sink: 0.3, scale: { min: 1, max: 3 }, opening: 0 },
      { ...LAIR, count: 38, from: 30, to: 33, sink: 0.4, scale: { min: 1.6, max: 4.2 }, opening: 0.3 },
      { ...LAIR, count: 24, from: 35, to: 42, sink: 0.66, scale: { min: 5, max: 9 }, opening: 0.36 }
    ]
  },

  /** 並びが決まった後で、木と岩を取り除く所。初めから避けて並べると、離れた森や岩の並びまで変わってしまう */
  cleared: [{ ...AXE_REST, radius: 17 }, { ...WHEEL_RUTS, radius: 20 }],

  /** 当たり判定のない下草。数は 1m² あたりの試行回数 */
  plants: {
    seed: 11,
    viewDistance: 58,
    /** この距離 (m) から先は、遠いほど間引く。minimum は最も遠い所で残す割合 */
    thinning: { from: 14, minimum: 0.22 },
    /** 1フレームに草を生やし直す時間の上限 (ミリ秒) */
    budget: 2.5,
    grass: { density: 6.2, cell: 14, maxSlope: 38 * DEG },
    clumps: { density: 0.26, cell: 28, maxSlope: 34 * DEG },
    ferns: { density: 0.075, cell: 28, maxSlope: 36 * DEG },
    shrubs: { density: 0.014, cell: 28, maxSlope: 34 * DEG }
  },

  /** 歩ける範囲の外に広がる山並みと森 */
  backdrop: { outer: 620, rings: 30, trees: 2100, height: 120 },
  landmarks: [
    { model: 'tower', x: 268, z: -276, yaw: 0.4, scale: 2, sink: 3 },
    { model: 'gate', x: -286, z: -190, yaw: 1.2, scale: 2, sink: 3 },
    { model: 'curtain', x: 238, z: -300, yaw: 1.72, scale: 2, sink: 4 }
  ] satisfies Placement[] as Placement[],

  enemies: [
    // 草原
    { kind: 'hound', x: 22, z: 92 }, { kind: 'hound', x: 26, z: 97 },
    { kind: 'hound', x: -72, z: 108, balance: { to: 60 } }, { kind: 'hound', x: -77, z: 104, balance: { to: 44 } },
    // 遺跡のまわり
    { kind: 'hound', x: 23, z: -16 }, { kind: 'hound', x: 26, z: -12 }, { kind: 'hound', x: -20, z: -14 },
    { kind: 'wraith', x: 0, z: -14.5 }, { kind: 'wraith', x: -13.2, z: -1.6, balance: { from: -40 } }, { kind: 'wraith', x: 5, z: -31, balance: { from: -24 } },
    // 森と古戦場
    { kind: 'hound', x: -112, z: 38 }, { kind: 'hound', x: -118, z: 34, balance: { to: 52 } }, { kind: 'hound', x: -148, z: -8, balance: { to: 36 } },
    { kind: 'hound', x: -78, z: -134 }, { kind: 'hound', x: -66, z: -143 }, { kind: 'hound', x: -82, z: -144 },
    // 街道の待ち伏せと野営地
    { kind: 'marauder', x: 44, z: 84, yaw: -1.4 }, { kind: 'marauder', x: 51, z: 85.5, yaw: -1.2 },
    { kind: 'marauder', x: 88, z: 72, yaw: -1.2 }, { kind: 'marauder', x: 98.6, z: 60, yaw: -0.7 }, { kind: 'marauder', x: 101, z: 66, yaw: 1.8 },
    // 砦の跡
    { kind: 'marauder', x: 147, z: -156, yaw: 0.2 }, { kind: 'marauder', x: 153.5, z: -159, yaw: -0.8 },
    // 混沌の祭壇
    { kind: 'wraith', x: -160, z: -79 }, { kind: 'wraith', x: -173, z: -64 },
    // 混沌へ傾くほど、街道や森にも亡霊が迷い出る
    { kind: 'wraith', x: 13, z: 71, balance: { from: 22 } }, { kind: 'wraith', x: -94, z: 68, balance: { from: 30 } },
    { kind: 'wraith', x: -36, z: -66, balance: { from: 38 } }, { kind: 'wraith', x: 112, z: -88, balance: { from: 46 } },
    { kind: 'wraith', x: -182, z: 96, balance: { from: 54 } }, { kind: 'wraith', x: 70, z: 94, balance: { from: 62 } },
    // 法へ傾くほど、街道に兵くずれの見張りが立つ
    { kind: 'marauder', x: 10, z: 54, yaw: 0.3, balance: { to: -26 } }, { kind: 'marauder', x: 54, z: -4, yaw: -1, balance: { to: -38 } },
    { kind: 'marauder', x: -52, z: 80, yaw: 1.3, balance: { to: -50 } }, { kind: 'marauder', x: 116, z: 76, yaw: -1.5, balance: { to: -62 } },
    { kind: 'beast', x: LAIR.x + 1, z: LAIR.z - 4, yaw: 0 }
  ] satisfies EnemySpawn[] as EnemySpawn[]
} as const
