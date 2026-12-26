import { Color } from 'three'
import type { Ground } from '../../data/audio'
import { depthInside, distanceToPath, gatherHomesteads, type Area, type Homestead } from '../../data/homesteads'
import { WORLD } from '../../data/world'
import { clamp, smoothstep, valueNoise } from '../core/math'
import { grassToneAt } from './grassTone'
import type { Terrain } from './Terrain'
import type { Footprint } from './worldLayout'

/** 1m あたりの点の数。境目の細かい乱れは描画側で足す */
const DENSITY = 1.024
/** 石畳がこの割合を超えた所には草を生やさない */
const PAVED_LIMIT = 90

/** 地面の種類の分布。色の塗り分けと、草の生え方の両方がこれを参照する */
export class GroundCover {
  /** 1辺の点の数 */
  readonly size: number
  /** 赤から順に、林の土、踏み固めた土、岩、石畳の割合。残りが草地 */
  readonly layers: Uint8Array<ArrayBuffer>
  /** 草の色と、草に覆われる割合。草を描かない遠くの地面を、草原と同じ色に見せる */
  readonly grass: Uint8Array<ArrayBuffer>
  /** 草の生えない所 */
  private readonly bare: Uint8Array
  private readonly yards: Homestead

  constructor (private readonly terrain: Terrain, footprints: readonly Footprint[]) {
    const size = this.size = Math.round(terrain.size * DENSITY)
    this.layers = new Uint8Array(size * size * 4)
    this.grass = new Uint8Array(size * size * 4)
    this.bare = new Uint8Array(size * size)
    this.yards = gatherHomesteads(terrain.county.homesteads)
    for (let iz = 0; iz < size; iz++) {
      for (let ix = 0; ix < size; ix++) this.paint(ix, iz)
    }
    footprints.forEach((footprint) => this.stamp(footprint))
    this.paintGrass()
  }

  /** 草を生やせるか。0 なら生えず、1 なら草地 */
  growthAt (x: number, z: number): number {
    const index = this.indexAt(x, z)
    if (this.bare[index]) return 0
    const at = index * 4
    return 1 - Math.min(1, (this.layers[at + 1]! * 1.1 + this.layers[at + 2]! * 1.3) / 255)
  }

  /** 草に覆われる割合。まだらに薄い所を作る */
  grassAt (x: number, z: number): number {
    return this.growthAt(x, z) * smoothstep(0.02, 0.42, valueNoise(x * 0.16 + 70, z * 0.16 + 70))
  }

  /** 林の中か。0 から 1 */
  woodsAt (x: number, z: number): number {
    return this.layers[this.indexAt(x, z) * 4]! / 255
  }

  /** 足元の地面の種類 */
  groundAt (x: number, z: number): Ground {
    const at = this.indexAt(x, z) * 4
    const [woods, dirt, rock, paved] = this.layers.subarray(at, at + 4) as unknown as [number, number, number, number]
    if (paved > 110 || rock > 140) return 'stone'
    if (dirt > 120) return 'dirt'
    return woods > 120 ? 'leaves' : 'grass'
  }

  private indexAt (x: number, z: number): number {
    return this.columnAt(z) * this.size + this.columnAt(x)
  }

  private columnAt (value: number): number {
    return clamp(Math.floor((value / this.terrain.size + 0.5) * this.size), 0, this.size - 1)
  }

  private coordinate (index: number): number {
    return ((index + 0.5) / this.size - 0.5) * this.terrain.size
  }

  private paint (ix: number, iz: number): void {
    const x = this.coordinate(ix)
    const z = this.coordinate(iz)
    const { roads } = WORLD
    const detail = valueNoise(x * 0.5, z * 0.5)
    const broad = valueNoise(x * 0.21 + 13, z * 0.21 + 13)
    const road = this.terrain.roads.distanceTo(x, z)

    let dirt = Math.max(1 - smoothstep(roads.width * 0.6, roads.width * 2, road + (detail - 0.5) * 1.6), smoothstep(0.76, 0.92, detail) * 0.5)
    let paved = this.ruinPaving(x, z)
    for (const area of this.terrain.county.clearings) {
      const distance = Math.hypot(x - area.x, z - area.z)
      if (distance > area.radius + 4) continue
      const share = smoothstep(area.radius, area.radius * 0.6, distance + (broad - 0.5) * area.radius * 0.7)
      if (area.kind === 'paved') paved = Math.max(paved, share * smoothstep(0.1, 0.45, valueNoise(x * 0.45 + 31, z * 0.45 + 31) + 0.12))
      else dirt = Math.max(dirt, share * 0.95)
    }
    const yard = this.yardAt(x, z, broad)
    dirt = Math.max(dirt, yard)
    const slope = this.terrain.slopeAt(x, z)
    const stone = smoothstep(0.52, 0.82, slope + (detail - 0.5) * 0.3)
    paved *= 1 - stone
    const woods = smoothstep(0.42, 0.7, valueNoise(x * 0.09 + 20, z * 0.09 + 20) * 0.8 + this.forestShare(x, z) * 0.6)
    const rest = (1 - stone) * (1 - paved)

    const index = iz * this.size + ix
    this.layers[index * 4] = rest * (1 - dirt) * woods * 255
    this.layers[index * 4 + 1] = rest * dirt * 255
    this.layers[index * 4 + 2] = stone * 255
    this.layers[index * 4 + 3] = paved * 255
    if (paved * 255 > PAVED_LIMIT || road < roads.width * 0.62 + broad * 0.5 || yard > 0.96) this.bare[index] = 1
  }

  /** 畑、囲い、小道で土が見える割合。畑は草を生やさず、囲いは踏み荒らされてまだらになる */
  private yardAt (x: number, z: number, broad: number): number {
    const near = (area: Area) => Math.abs(area.x - x) < 16 && Math.abs(area.z - z) < 16
    const { plots, pens, paths } = this.yards
    let dirt = 0
    for (const plot of plots) if (near(plot)) dirt = Math.max(dirt, smoothstep(-0.9, 0.1, depthInside(plot, x, z)))
    for (const pen of pens) if (near(pen)) dirt = Math.max(dirt, smoothstep(-0.6, 1, depthInside(pen, x, z)) * (0.35 + broad * 0.6))
    for (const path of paths) {
      if (Math.abs(path[0]![0] - x) > 40 || Math.abs(path[0]![1] - z) > 40) continue
      dirt = Math.max(dirt, smoothstep(1.7, 0.5, distanceToPath(path, x, z) + (broad - 0.5) * 0.9) * 0.88)
    }
    return dirt
  }

  private paintGrass (): void {
    const color = new Color()
    const { size, terrain: { county: { altars } } } = this
    for (let iz = 0; iz < size; iz++) {
      for (let ix = 0; ix < size; ix++) {
        const x = this.coordinate(ix)
        const z = this.coordinate(iz)
        const at = (iz * size + ix) * 4
        grassToneAt(altars, x, z, color)
        this.grass[at] = color.r * 255
        this.grass[at + 1] = color.g * 255
        this.grass[at + 2] = color.b * 255
        this.grass[at + 3] = this.grassAt(x, z) * 255
      }
    }
  }

  /** 遺跡の広間の床 */
  private ruinPaving (x: number, z: number): number {
    const { ruins } = this.terrain.county
    if (!ruins) return 0
    const { side, north, south } = ruins.paving
    const inside = Math.min(smoothstep(...side, Math.abs(x - ruins.x)), smoothstep(...north, z) * smoothstep(...south, z))
    if (inside === 0) return 0
    return inside * smoothstep(0.16, 0.52, valueNoise(x * 0.45 + 31, z * 0.45 + 31) + 0.1)
  }

  private forestShare (x: number, z: number): number {
    let share = 0
    for (const grove of this.terrain.county.forests.groves) {
      if (grove.sparse) continue
      share = Math.max(share, smoothstep(grove.radius, grove.radius * 0.6, Math.hypot(x - grove.x, z - grove.z)))
    }
    return share
  }

  /** 構造物の足元に草が生えないようにする */
  private stamp ({ x, z, width, depth, yaw }: Footprint): void {
    const step = this.terrain.size / this.size
    const reach = Math.hypot(width, depth) / 2 + step
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    for (let iz = this.columnAt(z - reach); iz <= this.columnAt(z + reach); iz++) {
      for (let ix = this.columnAt(x - reach); ix <= this.columnAt(x + reach); ix++) {
        const dx = this.coordinate(ix) - x
        const dz = this.coordinate(iz) - z
        const across = Math.abs(dx * cos - dz * sin)
        const along = Math.abs(dx * sin + dz * cos)
        if (across < width / 2 + step * 0.3 && along < depth / 2 + step * 0.3) this.bare[iz * this.size + ix] = 1
      }
    }
  }
}
