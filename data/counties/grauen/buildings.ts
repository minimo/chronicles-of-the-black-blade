import type { County, Point, Ruins } from '../../county'
import type { BlockSpec, PillarSpec, Placement } from '../../world'
import { SITES } from './sites'

const TAU = Math.PI * 2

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
export const RUINS: Ruins = {
  x: 0, z: 0, radius: 60,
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
  ],
  platform: { x: PLATFORM.x, z: PLATFORM.z, width: PLATFORM.size, depth: PLATFORM.size, height: PLATFORM.height },
  stairs,
  ramp: {
    x: PLATFORM.x, z: PLATFORM.z + PLATFORM.size / 2 + 2.1, width: 3, length: 4.2,
    height: PLATFORM.height, yaw: Math.PI
  },
  pillars: PILLAR_HEIGHTS.map((height, i): PillarSpec => {
    const angle = (i / PILLAR_HEIGHTS.length) * TAU
    return { x: -17 + Math.cos(angle) * 5, z: 1 + Math.sin(angle) * 5, radius: 0.48, height }
  }),
  banners: [
    { x: -3.6, z: -8.5, y: 3.7 },
    { x: 3.6, z: -8.5, y: 3.3 }
  ],
  paving: { side: [7.6, 6.2], north: [-21.4, -20.4], south: [-6.6, -9.2] },
  rubble: { perMeter: 2.4, perPillar: 7, spread: 1.5, size: { min: 0.12, max: 0.6 } }
}

// ---- 村 ----

/** 村の中心から見た位置に、正面を中心へ向けて置く */
const around = (model: string, dx: number, dz: number, turn = 0): Placement => ({
  model, x: SITES.village.x + dx, z: SITES.village.z + dz, yaw: Math.atan2(-dx, -dz) + turn
})
const inVillage = (model: string, dx: number, dz: number, yaw = 0, more: Pick<Placement, 'scale' | 'sink'> = {}): Placement =>
  ({ model, x: SITES.village.x + dx, z: SITES.village.z + dz, yaw, ...more })

/** 中心から radius の円に沿って並べる。角度は +Z を 0 とし、正面は外を向く */
function ring (model: string, center: Point, radius: number, from: number, to: number, count: number, broken: readonly number[] = []): Placement[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = from + ((to - from) * (i + 0.5)) / count
    return {
      model: broken.includes(i) ? `${model}_broken` : model,
      x: center.x + Math.sin(angle) * radius, z: center.z + Math.cos(angle) * radius, yaw: angle
    }
  })
}

const VILLAGE_GATE = { x: -14, z: 116 }
const WALL_RADIUS = Math.hypot(VILLAGE_GATE.x - SITES.village.x, VILLAGE_GATE.z - SITES.village.z)
const GATE_ANGLE = Math.atan2(VILLAGE_GATE.x - SITES.village.x, VILLAGE_GATE.z - SITES.village.z)
const SECTION = 4 / WALL_RADIUS
const GATE_GAP = 2.3 / WALL_RADIUS

/** 広場の女神像の倍率と、台座の高さ (m)。台座は tools/assets/build_structures.py の goddess_base */
const GODDESS = { scale: 1.6, base: 1.04 }

/** 灯守の村。女神に灯を供えてきた人々が、柵の内側に身を寄せる */
const village: Placement[] = [
  { model: 'gate_wood', ...VILLAGE_GATE, yaw: GATE_ANGLE },
  ...ring('palisade', SITES.village, WALL_RADIUS, GATE_ANGLE - GATE_GAP - SECTION * 11, GATE_ANGLE - GATE_GAP, 11, [3, 8]),
  ...ring('palisade', SITES.village, WALL_RADIUS, GATE_ANGLE + GATE_GAP, GATE_ANGLE + GATE_GAP + SECTION * 12, 12, [5, 10, 11]),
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

const at = (origin: Point) => (model: string, dx: number, dz: number, yaw = 0, scale = 1, room?: string): Placement => ({
  model, x: origin.x + dx, z: origin.z + dz, yaw, scale, ...(room && { room })
})
const axeRest = at(SITES.axeRest)
const wheelRuts = at(SITES.wheelRuts)
const camp = at(SITES.camp)
const fort = at(SITES.fort)
const lair = at(SITES.lair)
const field = at(SITES.field)

export const STRUCTURES: County['sites'] = {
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
  law: [{ model: 'law_altar', ...SITES.law, yaw: -0.98 }],
  chaos: [{ model: 'chaos_altar', ...SITES.chaos, yaw: 0.7 }],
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
}

export const FURNISHINGS: County['furnishings'] = [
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
]

/** 砦の跡に残る塔、城壁、門 */
export const MASONRY: County['masonry'] = [
  { model: 'tower', x: 161, z: -178, yaw: 0.4, sink: 1 },
  { model: 'curtain', x: 143.5, z: -183, yaw: 0.12, sink: 1 },
  { model: 'curtain', x: 129.5, z: -174, yaw: 1.25, sink: 2.2 }
]

export const TORCHES: County['torches'] = [
  // 遺跡
  { x: -1.9, z: -7.9 }, { x: 1.9, z: -7.9 }, { x: 13, z: 4.6 }, { x: -14.6, z: 3 },
  // 村の門と広場
  { x: -17.6, z: 114.4 }, { x: -10.2, z: 114 }, { x: -9, z: 141 }, { x: -29, z: 144 }, { x: -27, z: 166 }, { x: -8, z: 168 },
  // 斧置きの集落と、轍の集落
  { x: SITES.axeRest.x - 3.2, z: SITES.axeRest.z - 10.6 }, { x: SITES.axeRest.x + 7.6, z: SITES.axeRest.z + 9.4 },
  { x: SITES.wheelRuts.x + 3.2, z: SITES.wheelRuts.z - 10.8 }, { x: SITES.wheelRuts.x - 8.8, z: SITES.wheelRuts.z - 1.6 },
  // 街道、野営地、砦、ねぐらの入口
  { x: -9.8, z: 78 }, { x: 85, z: 71.5 }, { x: 102, z: 71.5 }, { x: 139, z: -148 }, { x: 155, z: -153 }, { x: 14.5, z: -157 }, { x: 25.5, z: -157 }
]

export const CAMPFIRES: County['campfires'] = [
  { x: SITES.village.x + 5, z: SITES.village.z + 6, height: 0.12, size: 1.25 },
  { ...SITES.camp, height: 0.12, size: 1.2 },
  { ...SITES.axeRest, height: 0.12, size: 1.1 },
  { x: SITES.fort.x + 0.5, z: SITES.fort.z + 6, height: 0.12, size: 1 }
]

/** 広場の女神に供えた灯 */
export const OFFERINGS: County['offerings'] = [{
  x: SITES.village.x, z: SITES.village.z, yaw: GATE_ANGLE,
  lamps: [{ side: -0.8, front: 1.72, height: 0.52 }, { side: 0.05, front: 1.78, height: 0.52 }, { side: 0.78, front: 1.7, height: 0.52 }]
}]
