import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import type { BlockSpec, PillarSpec } from '../../data/testField'
import { clamp, lerp, smoothstep, valueNoise } from '../core/math'
import type { HeightMap } from '../rendering/AssetLibrary'

/** 石の画像1枚が覆う長さ (m) */
const TILE = 2.6
const CELL = 0.11
const RELIEF = 0.075
/** 抜け落ちる石の高さと長さ (m) */
const COURSE = 0.37
const STONE_LENGTH = 0.68

/** 頂点を貯めて、地面からの高さ rise を持つジオメトリにする */
class SurfaceBuilder {
  private readonly positions: number[] = []
  private readonly uvs: number[] = []
  private readonly rises: number[] = []
  private readonly indices: number[] = []

  grid (columns: number, rows: number, at: (i: number, j: number) => { point: Vector3, u: number, v: number, rise: number }): void {
    const start = this.rises.length
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        const { point, u, v, rise } = at(i, j)
        this.positions.push(point.x, point.y, point.z)
        this.uvs.push(u, v)
        this.rises.push(rise)
        if (i === columns || j === rows) continue
        const a = start + j * (columns + 1) + i
        const b = a + columns + 1
        this.indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }

  build (): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    geometry.setAttribute('rise', new Float32BufferAttribute(this.rises, 1))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    return geometry
  }
}

export interface BlockOptions {
  base: number
  /** 上端が崩れ落ちる最大の深さ (m) */
  ruin?: number
  seed?: number
  /** 下端を地面へ埋める深さ (m) */
  sunk?: number
  /** 隣の直方体と模様を続ける。階段のように並べる場合に使う */
  joined?: boolean
}

const FACES = [
  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  { normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }
] as const

/** 角の取れた石積みの直方体。画像の高さに沿って面を実際に凹凸させる */
export function createBlockGeometry (block: BlockSpec, heights: HeightMap, options: BlockOptions): BufferGeometry {
  const { base, ruin = 0, seed = 0, sunk = 0.35, joined = false } = options
  const size = new Vector3(block.width, block.height, block.depth)
  const half = size.clone().multiplyScalar(0.5)
  const radius = Math.min(joined ? 0.03 : 0.07, half.x * 0.4, half.y * 0.4, half.z * 0.4)
  const yaw = block.yaw ?? 0
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const longX = size.x > size.z
  const builder = new SurfaceBuilder()

  // 上の段から順に、石を1つずつ抜いて崩れた輪郭を作る
  const lossAt = (x: number, z: number): number => {
    if (ruin <= 0) return 0
    const along = (longX ? x : z) + 100
    let courses = 0
    while (courses * COURSE < ruin) {
      const stone = Math.floor((along + (courses % 2) * STONE_LENGTH * 0.5) / STONE_LENGTH)
      const decay = smoothstep(0.3, 0.85, valueNoise(stone * 0.31 + seed * 7.1, seed + 3)) * (ruin / COURSE)
      if (decay < courses + 0.35 + valueNoise(stone * 3.7 + courses * 5.3, seed) * 0.6) break
      courses++
    }
    return courses * COURSE + valueNoise(along * 2.1 + seed, seed + 9) * 0.09
  }

  for (const face of FACES) {
    const normal = new Vector3(...face.normal)
    const u = new Vector3(...face.u)
    const v = new Vector3(...face.v)
    const width = Math.abs(u.dot(size))
    const height = Math.abs(v.dot(size))
    const columns = Math.max(3, Math.round(width / CELL))
    const rows = Math.max(3, Math.round(height / CELL))
    builder.grid(columns, rows, (i, j) => {
      const s = (i / columns - 0.5) * width
      const t = (j / rows - 0.5) * height
      const point = u.clone().multiplyScalar(s).addScaledVector(v, t).addScaledVector(normal, Math.abs(normal.dot(half)))
      const inner = new Vector3(
        clamp(point.x, radius - half.x, half.x - radius),
        clamp(point.y, radius - half.y, half.y - radius),
        clamp(point.z, radius - half.z, half.z - radius)
      )
      const outward = point.clone().sub(inner).normalize()
      const textureU = joined
        ? (face.normal[0] ? point.z + block.z : point.x + block.x) / TILE
        : (s + face.normal[0] * 1.7 + seed * 0.37) / TILE + block.x * 0.21
      const textureV = joined
        ? (face.normal[1] ? point.z + block.z : t + half.y) / TILE
        : (face.normal[1] ? t : t + half.y) / TILE + block.z * 0.13
      const edge = Math.min(width / 2 - Math.abs(s), height / 2 - Math.abs(t))
      const relief = lerp(0.5, heights.sample(textureU, textureV), smoothstep(0, 0.16, edge))
      point.copy(inner).addScaledVector(outward, radius + (relief - 0.85) * (joined ? RELIEF * 0.4 : RELIEF))
      point.y = Math.min(point.y, half.y - lossAt(point.x, point.z) + (relief - 0.5) * 0.05)
      const rise = point.y + half.y
      // 地面との隙間が見えないよう、下端を少し埋める
      const y = base + (rise < 0.02 ? -sunk : rise)
      return {
        point: new Vector3(block.x + point.x * cos + point.z * sin, y, block.z - point.x * sin + point.z * cos),
        u: textureU, v: textureV, rise
      }
    })
  }
  return builder.build()
}

/** [高さの割合または m, 半径の割合] の輪郭。台座の繰形、胴の膨らみ、柱頭の広がり */
function pillarRadius (y: number, height: number, isWhole: boolean): number {
  const molding = 1 - smoothstep(0.24, 0.5, y) * 0.22 + Math.max(0, Math.sin((y - 0.28) * 14)) * 0.05 * (1 - smoothstep(0.42, 0.52, y))
  const taper = 1 - (y / 4.6) * 0.1
  const capital = isWhole ? smoothstep(height - 0.62, height - 0.3, y) * 0.24 : 0
  return (molding * taper + capital) * 0.98
}

export function createPillarGeometry (pillar: PillarSpec, heights: HeightMap, base: number, seed: number): BufferGeometry {
  const isWhole = pillar.height > 4
  const segments = 40
  const rows = Math.round(pillar.height / 0.1)
  const around = Math.PI * 2 * pillar.radius
  const tiles = Math.max(1, Math.round(around / TILE * 1.3))
  const builder = new SurfaceBuilder()
  const surface = (i: number, y: number) => {
    const angle = (i / segments) * Math.PI * 2
    const u = (i / segments) * tiles
    const v = y / TILE + seed * 0.31
    const flute = isWhole || y < pillar.height ? Math.cos(angle * 16) * 0.014 * smoothstep(0.5, 0.62, y) : 0
    const relief = (heights.sample(u, v) - 0.7) * 0.05
    // 折れた柱は、頂上を斜めに欠けさせる
    const broken = isWhole ? 0 : (0.5 + 0.5 * Math.cos(angle - seed)) * 0.5 + valueNoise(i * 0.5 + seed * 5, seed) * 0.28
    const top = pillar.height - broken
    const height = Math.min(y, top)
    const radius = pillar.radius * pillarRadius(height, pillar.height, isWhole) + relief + flute
    return {
      point: new Vector3(pillar.x + Math.sin(angle) * radius, base + (y < 0.01 ? -0.3 : height), pillar.z + Math.cos(angle) * radius),
      u, v, rise: height
    }
  }
  builder.grid(segments, rows, (i, j) => surface(i, (j / rows) * pillar.height))
  // 頂上の面。中央へ向かって荒く盛り上がる
  builder.grid(segments, 4, (i, j) => {
    const rim = surface(i, pillar.height)
    const t = j / 4
    const x = lerp(rim.point.x, pillar.x, t)
    const z = lerp(rim.point.z, pillar.z, t)
    const middle = base + pillar.height - (isWhole ? 0 : 0.42)
    const rough = isWhole ? 0 : (valueNoise(x * 6, z * 6) - 0.5) * 0.14 * Math.sin(t * Math.PI)
    return { point: new Vector3(x, lerp(rim.point.y, middle, t) + rough, z), u: x / TILE, v: z / TILE, rise: rim.rise }
  })
  return builder.build()
}

/** 頂点の並びから、向きに応じて石の画像を貼った面を作る */
export function createFacetGeometry (corners: Vector3[], quads: readonly (readonly [number, number, number, number])[], base: number): BufferGeometry {
  const builder = new SurfaceBuilder()
  for (const [a, b, c, d] of quads) {
    const [p, q, r, s] = [corners[a]!, corners[b]!, corners[c]!, corners[d]!]
    const width = Math.max(p.distanceTo(q), s.distanceTo(r))
    const height = Math.max(p.distanceTo(s), q.distanceTo(r))
    const columns = Math.max(1, Math.round(width / 0.4))
    const rows = Math.max(1, Math.round(height / 0.4))
    builder.grid(columns, rows, (i, j) => {
      const u = i / columns
      const v = j / rows
      const point = p.clone().lerp(q, u).lerp(s.clone().lerp(r, u), v)
      return { point, u: (u * width) / TILE, v: (v * height) / TILE, rise: point.y - base }
    })
  }
  return builder.build()
}
