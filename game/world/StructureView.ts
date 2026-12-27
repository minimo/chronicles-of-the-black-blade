import {
  Group, InstancedMesh, Mesh, type BufferGeometry, type IUniform, type Material, type MeshStandardMaterial, type Object3D
} from 'three'
import { DETAIL, RENDERING } from '../../data/rendering'
import type { GameAssets, ModelPart } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'
import { DetailCache, levelAt, type Level } from '../rendering/detail'
import type { Vec3 } from '../types'
import { batchStructures, mergeParts } from './buildingMaterials'
import { transform } from './instancing'
import { createBannerGeometry } from './RuinsView'
import type { PlacedObject, WorldLayout } from './worldLayout'

/** まとめて描く範囲の大きさ (m) */
const CELL = 46
/** 小物を描く距離。物の半径 1m あたりの距離 (m) */
const FURNISHING_RANGE = 130
/** 旗竿の横木の高さと、布の大きさ (m) */
const FLAG = { height: 4, width: 0.95, length: 2.4 }
const FLAG_COLORS = [0x4a1712, 0x39424d, 0x4d3c22]

/** 村、野営地などの構造物と、樽や焚き火などの小物 */
export class StructureView {
  readonly object = new Group()
  private readonly detail = new Map<Vec3, { level: Level, radius: number, set: ((level: Level) => void)[] }>()
  private readonly cache = new DetailCache()
  private readonly furnishings: { object: Object3D, x: number, z: number, range: number }[] = []

  constructor (
    layout: WorldLayout, private readonly assets: GameAssets, private readonly time: IUniform<number>,
    private readonly materials: Record<string, Material>, multiDraw: boolean
  ) {
    const structures = Object.values(layout.sites).flat()
    // 拡張がないと BatchedMesh は部品ごとに描画を呼ぶため、従来どおり区画内で結合する
    if (multiDraw) {
      const batches = batchStructures(structures, assets.structures, materials, ({ position }, set) => {
        if (!this.detail.has(position)) this.detail.set(position, { level: 0, radius: 0, set: [] })
        this.detail.get(position)!.set.push(set)
      })
      for (const batch of batches) this.object.add(batch)
    } else {
      this.addStructures(structures)
    }
    this.addFlags(structures.filter(({ model }) => model === 'standard'))
    const parts = { ...assets.ruins, ...assets.furnishings }
    for (const { material } of parts.statue!) (material as MeshStandardMaterial).color.set(RENDERING.statueTint)
    for (const placed of [...layout.furnishings, ...layout.idols, ...layout.masonry]) this.addFurnishing(placed, parts[placed.model])
  }

  update (eye: Vec3): void {
    for (const [center, item] of this.detail) {
      const distance = Math.hypot(center.x - eye.x, center.z - eye.z) - item.radius
      const level = levelAt(distance, item.level, DETAIL.buildings)
      if (level === item.level) continue
      item.level = level
      for (const set of item.set) set(level)
    }
    for (const { object, x, z, range } of this.furnishings) object.visible = Math.hypot(x - eye.x, z - eye.z) < range
  }

  dispose (): void {
    for (const item of this.detail.values()) for (const set of item.set) set(0)
    this.cache.dispose()
  }

  /** 近くにある物同士を材質ごとに1つの形へまとめ、描画の回数を抑える */
  private addStructures (list: readonly PlacedObject[]): void {
    const cells = new Map<string, { name: string, geometry: BufferGeometry }[]>()
    for (const { model, position, yaw, scale } of list) {
      const matrix = transform(position, yaw, scale)
      const cell = `${Math.floor(position.x / CELL)},${Math.floor(position.z / CELL)}`
      const parts = this.partsOf(this.assets.structures, model)
        .map(({ geometry, material: { name } }) => ({ name, geometry: geometry.clone().applyMatrix4(matrix) }))
      cells.set(cell, [...cells.get(cell) ?? [], ...parts])
    }
    for (const parts of cells.values()) {
      for (const mesh of mergeParts(parts, this.materials)) {
        mesh.geometry.computeBoundingSphere()
        const { center, radius } = mesh.geometry.boundingSphere!
        this.detail.set(center, { level: 0, radius, set: [this.cache.bind(mesh)] })
        this.object.add(mesh)
      }
    }
  }

  private partsOf (parts: Record<string, ModelPart[]>, model: string): ModelPart[] {
    const found = parts[model]
    if (!found) throw new Error(`素材がありません: ${model}`)
    return found
  }

  private addFlags (poles: readonly PlacedObject[]): void {
    const shared = { hem: 1, wind: { time: this.time, length: FLAG.length } }
    FLAG_COLORS.forEach((color, index) => {
      const own = poles.filter((_, i) => i % FLAG_COLORS.length === index)
      if (own.length === 0) return
      const mesh = new InstancedMesh(
        createBannerGeometry(FLAG.width, FLAG.length, index * 3.1), createClothMaterial(this.assets.cloth, { color, ...shared }), own.length
      )
      own.forEach(({ position, yaw, scale }, i) => {
        mesh.setMatrixAt(i, transform({ x: position.x, y: position.y + FLAG.height * scale, z: position.z }, yaw, scale))
      })
      mesh.castShadow = mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      this.object.add(mesh)
    })
  }

  private addFurnishing ({ model, position, yaw, scale }: PlacedObject, parts: ModelPart[] | undefined): void {
    if (!parts) throw new Error(`素材がありません: ${model}`)
    let radius = 0
    const group = new Group()
    for (const { geometry, material } of parts) {
      const mesh = new Mesh(geometry, material)
      mesh.castShadow = mesh.receiveShadow = true
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      radius = Math.max(radius, geometry.boundingSphere!.radius * scale)
      group.add(mesh)
    }
    group.applyMatrix4(transform(position, yaw, scale))
    this.object.add(group)
    this.furnishings.push({ object: group, x: position.x, z: position.z, range: 30 + radius * FURNISHING_RANGE })
  }
}
