import { SITES, type Placement } from './world'

export type Crop = 'barley' | 'cabbage' | 'turnip' | 'herb'

/** 上から見た長方形の範囲。width は yaw 0 で x に沿う */
export interface Area {
  x: number
  z: number
  width: number
  depth: number
  yaw: number
}

/** 畑。畝は width の向きに延びる */
export interface Plot extends Area {
  crop: Crop
}

export type Side = 'north' | 'south' | 'east' | 'west'

/** 家畜の囲い。bays は x と z に並べる柵の枚数。gate は戸のある辺と、端から数えた位置 */
export interface PenSpec {
  x: number
  z: number
  bays: readonly [number, number]
  gate: readonly [Side, number]
}

/** 集落の暮らしを支える物。建物の周りに、後から足していく */
export interface Homestead {
  structures: Placement[]
  plots: Plot[]
  pens: Area[]
  /** 人が通って草の消えた小道 */
  paths: (readonly [number, number])[][]
}

/** 囲いの辺ごとの、外を向く水平角 */
const OUTWARD: Record<Side, number> = { north: Math.PI, south: 0, east: Math.PI / 2, west: -Math.PI / 2 }
/** 柵1枚の長さ (m) */
const BAY = 3.15
/** 斧置きと轍の洗い桶の大きさ。使う人の背丈に合わせて、村の物より小さい */
export const SMALL_TUB = 0.95

const at = (origin: { x: number, z: number }) => ({
  put: (model: string, dx: number, dz: number, yaw = 0, scale = 1): Placement => ({ model, x: origin.x + dx, z: origin.z + dz, yaw, scale }),
  plot: (crop: Crop, dx: number, dz: number, width: number, depth: number, yaw = 0): Plot => ({ crop, x: origin.x + dx, z: origin.z + dz, width, depth, yaw }),
  pen: (dx: number, dz: number, bays: PenSpec['bays'], gate: PenSpec['gate']): PenSpec => ({ x: origin.x + dx, z: origin.z + dz, bays, gate }),
  path: (...points: (readonly [number, number])[]) => points.map(([dx, dz]) => [origin.x + dx, origin.z + dz] as const)
})

const areaOf = ({ x, z, bays }: PenSpec): Area => ({ x, z, width: bays[0] * BAY, depth: bays[1] * BAY, yaw: 0 })

/** 囲いの四辺に柵を並べ、gate の1枚だけを、内側へ開く編み戸に替える */
function enclose ({ x, z, bays: [across, along], gate: [side, index] }: PenSpec): Placement[] {
  const [width, depth] = [across * BAY, along * BAY]
  const edge = (name: Side, count: number, place: (offset: number) => Pick<Placement, 'x' | 'z' | 'yaw'>) =>
    Array.from({ length: count }, (_, i): Placement => {
      const spot = place((i - (count - 1) / 2) * BAY)
      return name === side && i === index ? { model: 'pen_gate', ...spot, yaw: OUTWARD[name] } : { model: 'fence', ...spot }
    })
  return [
    ...edge('north', across, (offset) => ({ x: x + offset, z: z - depth / 2, yaw: 0 })),
    ...edge('south', across, (offset) => ({ x: x + offset, z: z + depth / 2, yaw: 0 })),
    ...edge('west', along, (offset) => ({ x: x - width / 2, z: z + offset, yaw: Math.PI / 2 })),
    ...edge('east', along, (offset) => ({ x: x + width / 2, z: z + offset, yaw: Math.PI / 2 }))
  ]
}

const village = at(SITES.village)
const axeRest = at(SITES.axeRest)
const wheelRuts = at(SITES.wheelRuts)

/** 家畜の囲い。家畜の居場所も同じ値から決める */
export const PENS = {
  villageSheep: village.pen(18.5, 33.5, [5, 4], ['north', 1]),
  villageCattle: village.pen(35.5, 16.5, [3, 4], ['west', 1]),
  axeRestGoats: axeRest.pen(-9.6, 15, [3, 2], ['east', 0]),
  wheelRutsCattle: wheelRuts.pen(15.5, -6.2, [3, 2], ['west', 1])
} as const
export type PenId = keyof typeof PENS

const yard = (pens: readonly PenSpec[], homestead: Omit<Homestead, 'pens'>): Homestead => ({
  ...homestead, structures: [...homestead.structures, ...pens.flatMap(enclose)], pens: pens.map(areaOf)
})

export const HOMESTEADS: Record<'village' | 'axeRest' | 'wheelRuts', Homestead> = {
  village: yard([PENS.villageSheep, PENS.villageCattle], {
    structures: [
      // 水まわりと台所
      village.put('washtub', -10.6, 7.6, 2.2), village.put('oven', -5.6, 15.6, Math.PI + 0.35), village.put('clothesline', -6.5, -24.5, 0.2),
      village.put('dryrack', 9.8, -16.6, 0.2),
      // 畑と蜂
      village.put('scarecrow', -26.2, 27.6, 2.6), village.put('barrow', -14.8, 33.4, 0.7), village.put('tools', -7.4, 29.6, 0.1), village.put('skeps', 9.6, -26.6, 0.1),
      // 家畜
      village.put('coop', 17.2, 21.8, -1.9), village.put('trough', 31.8, 11.6, Math.PI / 2), village.put('manger', 39.2, 19.4, Math.PI / 2),
      village.put('trough', 12.4, 39, 0), village.put('manger', 24.6, 33, Math.PI / 2), village.put('haystack', 27.8, 24.2), village.put('dungheap', 28.6, 19.6, 0.4),
      // 仕事場と厠
      village.put('grindstone', -15.6, 7.6, 0.9), village.put('chopblock', -22.6, -14.4, 0.8), village.put('outhouse', -31, -6, 1.4),
      village.put('outhouse', 29.6, -9.6, -1.2)
    ],
    plots: [
      village.plot('barley', -25.6, 27.2, 11, 8.8), village.plot('cabbage', -7.6, 34.4, 6.2, 5.8), village.plot('turnip', 0.6, 34.4, 6.2, 5.8),
      village.plot('herb', 8.4, -21.6, 4.4, 3.4, 0.08)
    ],
    paths: [
      village.path([-9, 9.6], [-14.2, 18], [-18.4, 23], [-18.6, 31.4], [-11, 30.8], [-3, 30.6], [3.6, 30.4]), village.path([5, 12], [10, 17], [15.3, 26.4]),
      village.path([14, 2.6], [24, 4.4], [28.8, 8.4], [29.8, 14.6]), village.path([-8.4, -3.6], [-10.6, -10.6], [-8, -16.4], [-6.5, -22.6]), village.path([2.4, -18.6], [8, -18.8], [13.4, -19.4]),
      village.path([-12, 0.4], [-19, 2], [-26, 1], [-29.8, -3.6])
    ]
  }),
  axeRest: yard([PENS.axeRestGoats], {
    structures: [
      axeRest.put('well', 5.4, -3.8, -0.7), axeRest.put('washtub', 2.4, -5.6, 0.4, SMALL_TUB), axeRest.put('kiln', 15, -9.4, -1), axeRest.put('sawbuck', -5.8, -9, 0.3),
      axeRest.put('chopblock', -1.6, -9.8, 0.4), axeRest.put('tools', -9.4, -3.2, 0.2), axeRest.put('dryrack', 6.9, 15.2, 2.9), axeRest.put('clothesline', 10.8, 11.8, 0.05),
      axeRest.put('coop', 3.8, 17.8, -1.4), axeRest.put('trough', -13.4, 15.6, Math.PI / 2), axeRest.put('outhouse', -16.4, -1.6, 1.5), axeRest.put('barrow', 16.8, -5, 2.1)
    ],
    plots: [axeRest.plot('cabbage', 10.4, 17.6, 5, 2.9), axeRest.plot('turnip', 10.4, 21.4, 5, 2.9)],
    paths: [axeRest.path([3, -0.6], [8, -1.8], [10.6, -5.6], [12.2, -7.4]), axeRest.path([-3, 5], [-3.6, 11], [-3, 16.4], [-1, 17.6]), axeRest.path([5, 6], [6.4, 13], [7, 19.6])]
  }),
  wheelRuts: yard([PENS.wheelRutsCattle], {
    structures: [
      wheelRuts.put('washtub', -8.9, 10.2, 1.1, SMALL_TUB), wheelRuts.put('trough', -2.4, -9.4, 0.06), wheelRuts.put('manger', 18.4, -8.4, 0), wheelRuts.put('trough', 14, -8.6, 0),
      wheelRuts.put('wheels', 0.2, -3, 0.3), wheelRuts.put('grindstone', 6.4, -7.6, 0.4), wheelRuts.put('coop', 16.2, 18.4, -1.5), wheelRuts.put('clothesline', 4.6, 20.2, 0.15),
      wheelRuts.put('outhouse', -6.8, 18.2, 2.9), wheelRuts.put('dungheap', 20.6, 1.4, 1.2), wheelRuts.put('tools', -9.6, 14.8, -0.1), wheelRuts.put('oven', -8.6, -3.6, 0.9)
    ],
    plots: [wheelRuts.plot('turnip', 21.8, 13, 5.2, 3.6), wheelRuts.plot('cabbage', 21.8, 17.6, 5.2, 3.6)],
    paths: [wheelRuts.path([6, 9.4], [10.6, 12.2], [12.4, 16.6], [18.4, 15.2]), wheelRuts.path([-5, 10.6], [-6, 15.6]), wheelRuts.path([8, 1], [10, -4.8])]
  })
}

const ALL = Object.values(HOMESTEADS)
export const PLOTS: readonly Plot[] = ALL.flatMap(({ plots }) => plots)
export const PEN_AREAS: readonly Area[] = ALL.flatMap(({ pens }) => pens)
export const PATHS = ALL.flatMap(({ paths }) => paths)

/** 作物の植え方。row と gap は畝と株の間隔、sway は風で揺れる大きさ (m) */
export const CROPS: Record<Crop, { model: string, row: number, gap: number, scale: readonly [number, number], sway: number, height: number }> = {
  barley: { model: 'crop_barley', row: 0.8, gap: 0.5, scale: [0.85, 1.15], sway: 0.16, height: 1.1 },
  cabbage: { model: 'crop_cabbage', row: 0.84, gap: 0.62, scale: [0.75, 1.1], sway: 0, height: 0.3 },
  turnip: { model: 'crop_turnip', row: 0.74, gap: 0.42, scale: [0.75, 1.15], sway: 0.03, height: 0.35 },
  herb: { model: 'crop_herb', row: 0.72, gap: 0.46, scale: [0.8, 1.2], sway: 0.05, height: 0.46 }
}

/** 点が範囲の中にあるとき正、外にあるとき負の、縁までの距離 */
export function depthInside ({ x, z, width, depth, yaw }: Area, px: number, pz: number): number {
  const dx = px - x
  const dz = pz - z
  const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw))
  const along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw))
  return Math.min(width / 2 - across, depth / 2 - along)
}

/** 道や小道の線分までの距離 */
export function distanceToPath (path: readonly (readonly [number, number])[], x: number, z: number): number {
  let nearest = Infinity
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1]!
    const [bx, bz] = path[i]!
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    nearest = Math.min(nearest, Math.hypot(ax + dx * t - x, az + dz * t - z))
  }
  return nearest
}
