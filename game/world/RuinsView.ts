import {
  DoubleSide, Euler, Group, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type IUniform, type MeshStandardMaterial
} from 'three'
import type { Ruins } from '../../data/county'
import { PALETTE } from '../../data/rendering'
import { createRandom, lerp, smoothstep, valueNoise } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'
import { merge } from './instancing'
import { createBlockGeometry, createFacetGeometry, createPillarGeometry } from './stonework'
import { createStoneMaterial } from './surfaceMaterials'
import type { Terrain } from './Terrain'
import { createRampPoints } from './worldLayout'

/** 宝箱と石板のまわりで、瓦礫を置かない半径 (m) */
const CLEARING = 1.1

/** 石造りの遺跡。広間、柱の輪、基壇、瓦礫、垂れ幕 */
export class RuinsView {
  readonly object = new Group()
  private readonly random: () => number

  constructor (
    private readonly ruins: Ruins, private readonly terrain: Terrain, private readonly assets: GameAssets, private readonly time: IUniform<number>
  ) {
    this.random = createRandom(terrain.county.seed + 1)
    this.addStonework()
    this.addBanners()
  }

  private addMesh (geometry: BufferGeometry, material: MeshStandardMaterial): Mesh {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.object.add(mesh)
    return mesh
  }

  private addStonework (): void {
    const { walls, platform, stairs, pillars, ramp } = this.ruins
    const { wall, floor } = this.assets
    const height = (x: number, z: number) => this.terrain.heightAt(x, z)
    const parts = [
      ...walls.map((block, i) => createBlockGeometry(block, wall.height, {
        base: height(block.x, block.z), ruin: block.height > 2 ? 1.3 : 0.42, seed: i + 1
      })),
      ...[platform, ...stairs].map((block, i) => createBlockGeometry(block, wall.height, { base: height(block.x, block.z), seed: i + 20, joined: true })),
      ...pillars.map((pillar, i) => createPillarGeometry(pillar, wall.height, height(pillar.x, pillar.z), i + 1)),
      ...pillars.flatMap((pillar, i) => {
        const { x, z, radius } = pillar
        const slab = { x, z, width: radius * 2.05, depth: radius * 2.05, height: 0.26, yaw: i * 0.13 }
        const base = height(x, z)
        return pillar.height > 4
          ? [createBlockGeometry(slab, wall.height, { base }), createBlockGeometry(slab, wall.height, { base: base + pillar.height - 0.26 })]
          : [createBlockGeometry(slab, wall.height, { base })]
      })
    ]
    parts.push(...this.createRubble())
    const rampBase = height(ramp.x, ramp.z)
    const values = createRampPoints(ramp, rampBase)
    const corners = Array.from({ length: values.length / 3 }, (_, i) => new Vector3().fromArray(values, i * 3))
    parts.push(createFacetGeometry(corners, [[1, 0, 4, 5], [0, 2, 4, 4], [3, 1, 5, 5], [2, 3, 5, 4]], rampBase))
    const stone = createStoneMaterial(wall, 0.86)
    // 斜路は面の向きが一定でないため、裏側も描く
    stone.side = DoubleSide
    this.addMesh(merge(parts), stone)

    // 基壇の床石。物理の高さから数mmだけ浮かせる
    const top = rampBase + platform.height
    const half = platform.width / 2 - 0.16
    const deck = createFacetGeometry([
      new Vector3(platform.x - half, top, platform.z + half), new Vector3(platform.x + half, top, platform.z + half),
      new Vector3(platform.x + half, top, platform.z - half), new Vector3(platform.x - half, top, platform.z - half)
    ], [[0, 1, 2, 3]], top - 2)
    this.addMesh(deck, createStoneMaterial(floor, 0.8))
  }

  /** 壁と折れた柱の足元に転がる石。小さいため当たり判定は持たない */
  private createRubble (): BufferGeometry[] {
    const { walls, pillars, rubble } = this.ruins
    const random = this.random
    const stone = (x: number, z: number, size: number): BufferGeometry => {
      const width = size * lerp(0.8, 1.5, random())
      const geometry = createBlockGeometry(
        { x: 0, z: 0, width, depth: size, height: size * lerp(0.55, 0.85, random()) }, this.assets.wall.height, { base: 0, seed: random() * 50, sunk: 0 }
      )
      const tilt = new Quaternion().setFromEuler(new Euler((random() - 0.5) * 0.9, random() * 6.28, (random() - 0.5) * 0.9))
      const y = this.terrain.heightAt(x, z) - size * 0.22
      return geometry.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), tilt, new Vector3(1, 1, 1)))
    }
    const { chests, inscriptions } = this.terrain.county
    const relics = [...Object.values(chests), ...Object.values(inscriptions)]
    const scattered = (count: number, at: () => [number, number]) => Array.from({ length: count }, () => {
      const [x, z] = at()
      const geometry = stone(x, z, lerp(rubble.size.min, rubble.size.max, random() ** 2.2))
      if (relics.every((relic) => Math.hypot(relic.x - x, relic.z - z) > CLEARING)) return [geometry]
      geometry.dispose()
      return []
    }).flat()
    return [
      ...walls.flatMap((wall) => {
        const length = Math.max(wall.width, wall.depth)
        const sin = Math.sin(wall.yaw ?? 0)
        const cos = Math.cos(wall.yaw ?? 0)
        return scattered(Math.round(length * rubble.perMeter), () => {
          const side = random() < 0.5 ? -1 : 1
          const along = (random() - 0.5) * length
          const away = side * (Math.min(wall.width, wall.depth) / 2 + 0.1 + random() ** 2 * rubble.spread)
          const [lx, lz] = wall.width > wall.depth ? [along, away] : [away, along]
          return [wall.x + lx * cos + lz * sin, wall.z - lx * sin + lz * cos]
        })
      }),
      ...pillars.filter((pillar) => pillar.height <= 4).flatMap((pillar) => scattered(rubble.perPillar, () => {
        const angle = random() * Math.PI * 2
        const away = pillar.radius + 0.2 + random() ** 1.5 * rubble.spread
        return [pillar.x + Math.sin(angle) * away, pillar.z + Math.cos(angle) * away]
      }))
    ]
  }

  private addBanners (): void {
    const material = createClothMaterial(this.assets.cloth, { color: PALETTE.banner, hem: 1, wind: { time: this.time, length: 2.3 } })
    for (const { x, z, y } of this.ruins.banners) {
      this.addMesh(createBannerGeometry(1, 2.3, x), material).position.set(x, y - 0.5, z)
    }
  }
}

/** 裾のほつれた垂れ布。上端が原点で、下へ垂れる */
export function createBannerGeometry (width: number, length: number, seed: number): BufferGeometry {
  const geometry = new PlaneGeometry(width, length, 16, 30).translate(0, -length / 2, 0)
  const position = geometry.attributes.position!
  for (let i = 0; i < position.count; i++) {
    const drop = -position.getY(i) / length
    const px = position.getX(i)
    position.setZ(i, Math.sin(px * 11 + drop * 2 + seed) * 0.016 * (0.5 + drop) + 0.07)
    // 裾をほつれた形にする
    const frayed = length - (valueNoise(px * 7 + seed, 4) * 0.5 + valueNoise(px * 25, seed) * 0.16) * smoothstep(0.7, 1, drop) * (length / 2.3)
    position.setY(i, Math.max(position.getY(i), -frayed))
  }
  const uv = geometry.attributes.uv!
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  geometry.computeVertexNormals()
  return geometry
}
