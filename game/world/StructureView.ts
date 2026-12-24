import {
  Group, InstancedMesh, Mesh, type BufferGeometry, type IUniform, type Material, type MeshStandardMaterial, type Object3D
} from 'three'
import { RENDERING } from '../../data/rendering'
import type { GameAssets, ModelPart } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'
import type { Vec3 } from '../types'
import { merge, transform } from './instancing'
import { createBannerGeometry } from './RuinsView'
import type { PlacedObject, WorldLayout } from './worldLayout'

/** まとめて描く範囲の大きさ (m) */
const CELL = 46
/** 小物を描く距離。物の半径 1m あたりの距離 (m) */
const FURNISHING_RANGE = 130
/** 旗竿の横木の高さと、布の大きさ (m) */
const FLAG = { height: 4, width: 0.95, length: 2.4 }
const FLAG_COLORS = [0x4a1712, 0x39424d, 0x4d3c22]

/** 村、野営地、祭壇などの構造物と、樽や焚き火などの小物 */
export class StructureView {
  readonly object = new Group()
  private readonly furnishings: { object: Object3D, x: number, z: number, range: number }[] = []

  constructor (
    layout: WorldLayout, private readonly assets: GameAssets, private readonly time: IUniform<number>,
    private readonly materials: Record<string, Material>
  ) {
    const structures = Object.values(layout.sites).flat()
    this.addStructures(structures)
    this.addFlags(structures.filter(({ model }) => model === 'standard'))
    const parts = { ...assets.ruins, ...assets.furnishings }
    for (const { material } of parts.statue!) (material as MeshStandardMaterial).color.set(RENDERING.statueTint)
    for (const placed of [...layout.furnishings, ...layout.idols, ...layout.masonry]) this.addFurnishing(placed, parts[placed.model])
  }

  update (eye: Vec3): void {
    for (const { object, x, z, range } of this.furnishings) object.visible = Math.hypot(x - eye.x, z - eye.z) < range
  }

  /** 近くにある物同士を材質ごとに1つの形へまとめ、描画の回数を抑える */
  private addStructures (list: readonly PlacedObject[]): void {
    const groups = new Map<string, BufferGeometry[]>()
    for (const { model, position, yaw, scale } of list) {
      const matrix = transform(position, yaw, scale)
      const cell = `${Math.floor(position.x / CELL)},${Math.floor(position.z / CELL)}`
      for (const { geometry, material } of this.partsOf(this.assets.structures, model)) {
        const key = `${material.name}|${cell}`
        const placed = geometry.clone().applyMatrix4(matrix)
        const group = groups.get(key)
        if (group) group.push(placed)
        else groups.set(key, [placed])
      }
    }
    for (const [key, geometries] of groups) {
      const name = key.split('|')[0]!
      const material = this.materials[name]
      if (!material) throw new Error(`構造物の材質がありません: ${name}`)
      const mesh = new Mesh(merge(geometries), material)
      mesh.castShadow = name !== 'glow' && name !== 'rune'
      mesh.receiveShadow = true
      this.object.add(mesh)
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
