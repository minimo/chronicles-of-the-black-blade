import {
  DynamicDrawUsage, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material
} from 'three'
import { BALANCE, GROWTH } from '../../data/balance'
import { clamp, createRandom, lerp, smoothstep, TAU } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import type { GroundCover } from './GroundCover'
import type { Terrain } from './Terrain'

/** 主人公がこれだけ動くか、均衡がこれだけ傾いたら、生えている物を並べ直す */
const REFRESH = { distance: 5, balance: 0.4 }
const UP = new Vector3(0, 1, 0)

interface Sprout {
  position: Vector3
  rotation: Quaternion
  scale: number
  /** 芽を出す傾き (絶対値) */
  threshold: number
  variant: number
}

/** 同じ場所に生える、2つの形 */
interface Species {
  meshes: InstancedMesh[]
  variant: number
}

/** 均衡が傾くほど道端に育つ、法の結晶と混沌の草 */
export class GrowthView {
  readonly object = new Group()
  private readonly sprouts: Sprout[]
  private readonly law: Species[]
  private readonly chaos: Species[]
  private shownAt: Vec3 | null = null
  private shownBalance = 0
  private readonly matrix = new Matrix4()
  private readonly scale = new Vector3()

  constructor (terrain: Terrain, cover: GroundCover, assets: GameAssets, materials: Record<string, Material>) {
    this.sprouts = this.scatter(terrain, cover)
    const species = (name: string, variant: number): Species => ({
      variant, meshes: assets.relics[name]!.map(({ geometry, material }) => this.createMesh(geometry, materials[material.name === 'crystal' ? 'frost' : material.name]!))
    })
    this.law = [species('crystals_a', 0), species('crystals_b', 1)]
    this.chaos = [species('tendrils_a', 0), species('tendrils_b', 1)]
  }

  /** balance は -100 (法) から 100 (混沌) */
  update (eye: Vec3, balance: number): void {
    const moved = !this.shownAt || Math.hypot(eye.x - this.shownAt.x, eye.z - this.shownAt.z) > REFRESH.distance
    if (!moved && Math.abs(balance - this.shownBalance) < REFRESH.balance) return
    this.shownAt = { ...eye }
    this.shownBalance = balance
    for (const kind of this.law) this.fill(kind, eye, Math.max(0, -balance))
    for (const kind of this.chaos) this.fill(kind, eye, Math.max(0, balance))
  }

  private fill ({ meshes, variant }: Species, eye: Vec3, tilt: number): void {
    let count = 0
    if (tilt >= GROWTH.sprout.from) {
      for (const sprout of this.sprouts) {
        if (sprout.variant !== variant || sprout.threshold >= tilt) continue
        const distance = Math.hypot(sprout.position.x - eye.x, sprout.position.z - eye.z)
        // 描く範囲の端では、地面から伸びるように現れる
        const grown = smoothstep(0, 1, clamp((tilt - sprout.threshold) / GROWTH.sprout.span, 0, 1)) *
          smoothstep(GROWTH.range, GROWTH.range - 14, distance)
        if (grown < 0.02) continue
        this.matrix.compose(sprout.position, sprout.rotation, this.scale.setScalar(sprout.scale * grown))
        for (const mesh of meshes) mesh.setMatrixAt(count, this.matrix)
        count++
      }
    }
    for (const mesh of meshes) {
      mesh.count = count
      mesh.visible = count > 0
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  private scatter (terrain: Terrain, cover: GroundCover): Sprout[] {
    const { seed, density, road, sprout, scale } = GROWTH
    const random = createRandom(seed)
    const count = Math.round(density * terrain.size ** 2)
    const limit = terrain.rim.start
    const sprouts: Sprout[] = []
    for (let attempt = 0; attempt < count * 60 && sprouts.length < count; attempt++) {
      const x = (random() * 2 - 1) * limit
      const z = (random() * 2 - 1) * limit
      const away = terrain.roads.distanceTo(x, z)
      if (away < road.min || away > road.max || terrain.slopeAt(x, z) > 0.6 || cover.growthAt(x, z) < 0.35) continue
      const tilt = new Quaternion().setFromAxisAngle(new Vector3(random() - 0.5, 0, random() - 0.5).normalize(), random() * 0.22)
      sprouts.push({
        position: new Vector3(x, terrain.heightAt(x, z) - 0.03, z),
        rotation: tilt.multiply(new Quaternion().setFromAxisAngle(UP, random() * TAU)),
        scale: lerp(scale.min, scale.max, random() ** 1.6),
        threshold: lerp(sprout.from, Math.min(sprout.to, BALANCE.limit), random()),
        variant: sprouts.length % 2
      })
    }
    return sprouts
  }

  private createMesh (geometry: BufferGeometry, material: Material): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, Math.ceil(this.sprouts.length / 2))
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.count = 0
    mesh.visible = false
    this.object.add(mesh)
    return mesh
  }
}
