import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three'
import { WORLD } from '../../data/world'
import { createRandom, lerp, smoothstep, valueNoise } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { transform } from './instancing'
import { createGroundMaterial } from './surfaceMaterials'
import type { Terrain } from './Terrain'
import { TREE_VARIANTS, type TreePlacement } from './worldLayout'

/** 歩ける範囲の外側。山並み、森、廃城を置いて奥行きを作る */
export class Backdrop {
  readonly object = new Group()
  /** 外側に生える木。描画は森とまとめて行う */
  readonly trees: TreePlacement[]
  /** 地形の縁と、山並みの外の端。郡の中心からの距離 (m) */
  private readonly inner: number
  private readonly outer: number

  constructor (private readonly terrain: Terrain, assets: GameAssets) {
    this.inner = terrain.size / 2
    this.outer = this.inner + WORLD.backdrop.width
    this.addHills(assets)
    this.addLandmarks(assets)
    this.trees = this.placeTrees()
  }

  /** 正方形の地形の縁から外へ、なだらかに山へつなぐ */
  private heightAt (x: number, z: number): number {
    const edge = Math.max(Math.abs(x), Math.abs(z))
    const scale = this.inner / Math.max(edge, this.inner)
    const border = this.terrain.heightAt(x * scale, z * scale)
    const away = smoothstep(0, WORLD.backdrop.width, edge - this.inner)
    const ridge = valueNoise(x * 0.011 + 40, z * 0.011 + 40) * 0.7 + valueNoise(x * 0.034 + 7, z * 0.034 + 7) * 0.3
    const near = Math.min(1, (edge - this.inner) / 20)
    const rough = (valueNoise(x * 0.09, z * 0.09) - 0.5) * 6 * near
    // 折れ目のある稜線を重ね、粘土のような丸みを消す
    const crease = [0.017, 0.041, 0.083].reduce((sum, scale, i) =>
      sum + (0.5 - Math.abs(valueNoise(x * scale + 61, z * scale + 61) * 2 - 1)) * [26, 13, 7][i]!, 0)
    return border * (1 - away) + rough + crease * near * (0.25 + away) + away * WORLD.backdrop.height * ridge ** 1.5 * 1.7
  }

  private addHills (assets: GameAssets): void {
    const { rings } = WORLD.backdrop
    // 内側の縁が地形の縁の頂点と一致するよう、同じ刻みで正方形の周囲をたどる
    const { segments } = this.terrain
    const spokes = segments * 4
    const positions: number[] = []
    const cover: number[] = []
    const indices: number[] = []
    for (let ring = 0; ring <= rings; ring++) {
      const edge = lerp(this.inner, this.outer, (ring / rings) ** 1.6)
      for (let spoke = 0; spoke <= spokes; spoke++) {
        const along = ((spoke % segments) / segments) * 2 - 1
        const side = Math.floor(spoke / segments) % 4
        const [ux, uz] = side === 0 ? [along, 1] : side === 1 ? [1, -along] : side === 2 ? [-along, -1] : [-1, along]
        const x = ux! * edge
        const z = uz! * edge
        positions.push(x, this.heightAt(x, z), z)
        const stony = smoothstep(0.45, 0.8, valueNoise(x * 0.05 + 3, z * 0.05 + 3))
        cover.push(0.7 * (1 - stony), 0, stony, 0)
        if (ring === rings || spoke === spokes) continue
        const a = ring * (spokes + 1) + spoke
        const b = a + spokes + 1
        indices.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('cover', new Float32BufferAttribute(cover, 4))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    this.object.add(new Mesh(geometry, createGroundMaterial(assets, this.terrain.county.altars)))
  }

  private placeTrees (): TreePlacement[] {
    const { seed, landmarks } = this.terrain.county
    const random = createRandom(seed + 78)
    const count = Math.round(WORLD.backdrop.trees * ((this.outer * 2) ** 2 - (this.inner * 2) ** 2))
    const trees: TreePlacement[] = []
    for (let attempt = 0; attempt < count * 10 && trees.length < count; attempt++) {
      const angle = random() * Math.PI * 2
      const edge = lerp(this.inner - 8, this.outer * 0.85, random() ** 1.7)
      const reach = edge / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)))
      const x = Math.sin(angle) * reach
      const z = Math.cos(angle) * reach
      if (valueNoise(x * 0.03 + 11, z * 0.03 + 11) < 0.3 + random() * 0.25) continue
      if (landmarks.some((mark) => Math.hypot(mark.x - x, mark.z - z) < 22)) continue
      const y = edge < this.inner ? this.terrain.heightAt(x, z) : this.heightAt(x, z)
      trees.push({ x, y: y - 0.3, z, yaw: 0, scale: lerp(0.7, 1.25, random()), variant: Math.floor(random() * TREE_VARIANTS) })
    }
    return trees
  }

  private addLandmarks (assets: GameAssets): void {
    for (const { model, x, z, yaw = 0, scale = 1, sink = 0 } of this.terrain.county.landmarks) {
      for (const { geometry, material } of assets.ruins[model] ?? []) {
        const mesh = new Mesh(geometry, material)
        mesh.applyMatrix4(transform({ x, y: this.heightAt(x, z) - sink, z }, yaw, scale))
        this.object.add(mesh)
      }
    }
  }
}
