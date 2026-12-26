import type { Placement } from './world'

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
export const BAY = 3.15

/** 集落の中心から見た位置で書くための道具 */
export const settingAt = (origin: { x: number, z: number }) => ({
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

/** 囲いの分の柵と戸を足す */
export const homestead = (pens: readonly PenSpec[], rest: Omit<Homestead, 'pens'>): Homestead => ({
  ...rest, structures: [...rest.structures, ...pens.flatMap(enclose)], pens: pens.map(areaOf)
})

/** 郡にある集落の分を、種類ごとに1つにまとめる */
export function gatherHomesteads (homesteads: Record<string, Homestead>): Homestead {
  const all = Object.values(homesteads)
  return {
    structures: all.flatMap(({ structures }) => structures), plots: all.flatMap(({ plots }) => plots),
    pens: all.flatMap(({ pens }) => pens), paths: all.flatMap(({ paths }) => paths)
  }
}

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
