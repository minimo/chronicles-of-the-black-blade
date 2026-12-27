import {
  Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, Vector3, type BufferGeometry,
  type IUniform, type MeshStandardMaterial
} from 'three'
import { DETAIL } from '../../data/rendering'
import { WORLD } from '../../data/world'
import { createRandom, lerp, smoothstep } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { distantShape } from '../rendering/detail'
import type { Vec3 } from '../types'
import { grassToneAt } from './grassTone'
import type { GroundCover } from './GroundCover'
import { InstancePool, merge, type PoolItem, type PoolView } from './instancing'
import { CLEARINGS, createFoliageMaterial } from './surfaceMaterials'
import type { Terrain } from './Terrain'

const UP = new Vector3(0, 1, 0)
/** 主人公がこれより大きく動いたら、時間の上限を設けずに生やし直す (m) */
const TELEPORT = 24
/** 生えている草の丈の最大値。画面の外かどうかの判定に使う (m) */
const TALLEST = 1.2

interface Kind {
  names: readonly string[]
  density: number
  size: readonly [number, number]
  sway: number
  swayHeight: number
  castShadow: boolean
  maxSlope: number
  accept: (x: number, z: number) => boolean
}

/** 草を寝かせる所。radius は幅の半分 (m) */
export interface Clearing {
  x: number
  z: number
  radius: number
}

interface GrassCell {
  mesh: InstancedMesh
  total: number
  center: Vector3
  bounds: Box3
}

/** 主人公の周りにだけ生やす下草。離れた区画の入れ物は、次の区画に使い回す */
export class PlantField {
  readonly object = new Group()
  private readonly grass = new Map<string, GrassCell>()
  private readonly spare: InstancedMesh[] = []
  private readonly grassGeometry: BufferGeometry
  private readonly grassMaterial: MeshStandardMaterial
  private readonly attempts: number
  private readonly undergrowth: Undergrowth
  private queue: { key: string, cx: number, cz: number }[] = []
  private cell = { x: NaN, z: NaN }
  private density = 1
  private readonly clearings = { value: Array.from({ length: CLEARINGS }, () => new Vector3()) }

  constructor (
    private readonly terrain: Terrain, private readonly cover: GroundCover, assets: GameAssets, time: IUniform<number>
  ) {
    const { density, cell } = WORLD.plants.grass
    this.attempts = Math.round(density * cell * cell)
    this.grassGeometry = createGrassCards()
    this.grassMaterial = createFoliageMaterial({
      map: assets.grass, wind: time, sway: 0.08, swayHeight: 0.45, alphaTest: 0.3, rootShade: 0.2, translucency: 0.5,
      fadeAt: WORLD.plants.viewDistance, atlasRows: 4, clearings: this.clearings
    })
    this.undergrowth = new Undergrowth(terrain, cover, assets, time, this.clearings)
    this.object.add(this.undergrowth.object)
  }

  /** 下草の量を 0 から 1 の割合で変える */
  setDensity (ratio: number): void {
    this.density = ratio
  }

  /** 落ちている小さな物が草に埋もれないよう、まわりの草を寝かせる。近い順に渡し、上限を超えた分は使わない */
  clear (spots: readonly Clearing[]): void {
    this.clearings.value.forEach((clearing, i) => {
      const spot = spots[i]
      if (spot) clearing.set(spot.x, spot.z, spot.radius)
      else clearing.set(0, 0, 0)
    })
  }

  update (view: PoolView): void {
    const { grass, viewDistance, thinning, budget } = WORLD.plants
    const cx = Math.floor(view.eye.x / grass.cell)
    const cz = Math.floor(view.eye.z / grass.cell)
    if (cx !== this.cell.x || cz !== this.cell.z) {
      const jumped = !(Math.hypot(cx - this.cell.x, cz - this.cell.z) * grass.cell < TELEPORT)
      this.cell = { x: cx, z: cz }
      this.arrange(view.eye)
      if (jumped) this.grow(Infinity)
    }
    this.grow(budget)
    this.undergrowth.update(view, this.density)

    for (const { mesh, total, center, bounds } of this.grass.values()) {
      const distance = Math.hypot(center.x - view.eye.x, center.z - view.eye.z)
      mesh.visible = total > 0 && distance < viewDistance + grass.cell * Math.SQRT1_2 && view.frustum.intersectsBox(bounds)
      if (!mesh.visible) continue
      // 並びは無作為なので、数を減らすだけで全体が均等にまばらになる
      const share = lerp(1, thinning.minimum, smoothstep(thinning.from, viewDistance, distance - grass.cell * thinning.margin))
      mesh.count = Math.max(1, Math.floor(total * this.density * share))
    }
  }

  /** 使われずに待っている入れ物も含めて解放する */
  dispose (): void {
    this.spare.forEach((mesh) => mesh.dispose())
  }

  /** 必要な区画を調べ、遠ざかった区画を片付け、近い順に生やす予定を立てる */
  private arrange (eye: Vec3): void {
    const { grass: { cell }, viewDistance } = WORLD.plants
    const span = Math.ceil(viewDistance / cell) + 1
    const needed = new Map<string, { cx: number, cz: number, distance: number }>()
    for (let cx = this.cell.x - span; cx <= this.cell.x + span; cx++) {
      for (let cz = this.cell.z - span; cz <= this.cell.z + span; cz++) {
        const distance = Math.hypot((cx + 0.5) * cell - eye.x, (cz + 0.5) * cell - eye.z)
        if (distance < viewDistance + cell * 0.7) needed.set(`${cx},${cz}`, { cx, cz, distance })
      }
    }
    for (const [key, { mesh }] of this.grass) {
      if (needed.has(key)) continue
      this.grass.delete(key)
      mesh.removeFromParent()
      this.spare.push(mesh)
    }
    this.queue = [...needed].filter(([key]) => !this.grass.has(key))
      .sort(([, a], [, b]) => a.distance - b.distance).map(([key, { cx, cz }]) => ({ key, cx, cz }))
  }

  /** budget ミリ秒を超えない範囲で、予定した区画に草を生やす */
  private grow (budget: number): void {
    const start = performance.now()
    while (this.queue.length > 0 && performance.now() - start < budget) {
      const { key, cx, cz } = this.queue.shift()!
      const mesh = this.spare.pop() ?? this.createMesh()
      this.grass.set(key, { mesh, ...this.fill(mesh, cx, cz) })
      this.object.add(mesh)
    }
  }

  private createMesh (): InstancedMesh {
    const mesh = new InstancedMesh(this.grassGeometry, this.grassMaterial, this.attempts)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(this.attempts * 3), 3)
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    return mesh
  }

  private fill (mesh: InstancedMesh, cx: number, cz: number): Omit<GrassCell, 'mesh'> {
    const { grass: { cell, maxSlope }, seed } = WORLD.plants
    const random = createRandom(seed + cx * 7919 + cz * 104729)
    const matrix = new Matrix4()
    const position = new Vector3()
    const turn = new Quaternion()
    const scale = new Vector3()
    const color = new Color()
    let total = 0
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < this.attempts; i++) {
      const x = (cx + random()) * cell
      const z = (cz + random()) * cell
      const chance = random()
      if (chance >= this.cover.grassAt(x, z) || !this.isInside(x, z) || this.terrain.slopeAt(x, z) > maxSlope) continue
      const y = this.terrain.heightAt(x, z)
      const size = lerp(0.75, 1.35, random())
      low = Math.min(low, y)
      high = Math.max(high, y)
      matrix.compose(
        position.set(x, y - 0.03, z), turn.setFromAxisAngle(UP, random() * 6.28), scale.set(size, size * lerp(0.8, 1.25, random()), size)
      )
      mesh.setMatrixAt(total, matrix)
      mesh.setColorAt(total, grassToneAt(x, z, color).multiplyScalar(0.6 + random() * 0.4))
      total++
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor!.needsUpdate = true
    const center = new Vector3((cx + 0.5) * cell, total > 0 ? (low + high) / 2 : 0, (cz + 0.5) * cell)
    // 高さの薄い区画は球で囲むと余白が大きい。風で傾く板と株の幅の分も残す
    const bounds = new Box3(
      new Vector3(cx * cell, low, cz * cell), new Vector3((cx + 1) * cell, high, (cz + 1) * cell)
    ).expandByScalar(TALLEST * 1.3)
    return { total, center, bounds }
  }

  private isInside (x: number, z: number): boolean {
    return Math.max(Math.abs(x), Math.abs(z)) < this.terrain.rim.end
  }
}

/** 小さな草の板を不規則に散らした株。法線は上へ向け、地面と同じ明るさにする */
function createGrassCards (): BufferGeometry {
  const random = createRandom(WORLD.plants.seed)
  return merge(Array.from({ length: 5 }, (_, i) => {
    const angle = i * 2.5 + random()
    const away = 0.12 + random() * 0.3
    const height = lerp(0.34, 0.52, random())
    const card = new PlaneGeometry(height * 2.05, height).translate(0, height / 2, 0)
      .rotateX((random() - 0.5) * 0.5).rotateY(random() * Math.PI)
      .translate(Math.sin(angle) * away, 0, Math.cos(angle) * away)
    const normal = card.attributes.normal!
    for (let k = 0; k < normal.count; k++) normal.setXYZ(k, normal.getX(k) * 0.25, 0.94, normal.getZ(k) * 0.25)
    return card
  }))
}

/** 立体の草、シダ、低木。種類と距離ごとにまとめて描けるよう、世界全体の分を先に決めておく */
class Undergrowth {
  readonly object = new Group()
  private readonly pools: InstancePool[] = []

  constructor (terrain: Terrain, cover: GroundCover, assets: GameAssets, time: IUniform<number>, clearings: IUniform<Vector3[]>) {
    const { clumps, ferns, shrubs, seed, viewDistance } = WORLD.plants
    const inWoods = (x: number, z: number) => cover.woodsAt(x, z) > 0.4
    const kinds: Kind[] = [
      {
        names: ['grass0', 'grass1', 'grass2', 'grass3', 'dry1', 'dry2'], size: [0.9, 1.7], sway: 0.05, swayHeight: 0.4,
        castShadow: false, accept: () => true, ...clumps
      },
      { names: ['fern0', 'fern1', 'fern2', 'fern3'], size: [0.8, 1.6], sway: 0.05, swayHeight: 0.6, castShadow: true, accept: inWoods, ...ferns },
      { names: ['shrub0', 'shrub1', 'shrub2'], size: [0.6, 1.1], sway: 0.08, swayHeight: 1.8, castShadow: true, accept: inWoods, ...shrubs }
    ]
    const random = createRandom(seed + 5)
    const { start: half } = terrain.rim
    for (const { names, density, size, sway, swayHeight, castShadow, maxSlope, accept } of kinds) {
      const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
      for (const name of names) {
        const { geometry, material } = assets.plants[name]!
        const foliage = materials.get(material) ?? createFoliageMaterial({
          map: material.map!, normalMap: material.normalMap ?? undefined, wind: time, sway, swayHeight,
          alphaTest: 0.35, rootShade: swayHeight * 0.3, translucency: 0.55, fadeAt: viewDistance, clearings
        })
        materials.set(material, foliage)
        const items: PoolItem[] = []
        const count = Math.floor((density * (half * 2) ** 2) / names.length)
        for (let i = 0; i < count; i++) {
          const x = (random() * 2 - 1) * half
          const z = (random() * 2 - 1) * half
          if (!accept(x, z) || random() > cover.growthAt(x, z) || terrain.slopeAt(x, z) > maxSlope) continue
          const scale = lerp(size[0], size[1], random())
          items.push({
            matrix: new Matrix4().compose(
              new Vector3(x, terrain.heightAt(x, z) - 0.02, z), new Quaternion().setFromAxisAngle(UP, random() * 6.28),
              new Vector3(scale, scale, scale)
            ),
            color: grassToneAt(x, z, new Color()).multiplyScalar(1.3 * (0.6 + random() * 0.4))
          })
        }
        const pool = new InstancePool(geometry, foliage, items, {
          range: viewDistance, capacity: 700, shadow: castShadow ? undefined : false,
          distant: { geometry: distantShape(geometry, DETAIL.foliage), from: DETAIL.foliage.from }
        })
        this.pools.push(pool)
        this.object.add(pool.object)
      }
    }
  }

  update (view: PoolView, density: number): void {
    for (const pool of this.pools) pool.update(view, density)
  }
}
