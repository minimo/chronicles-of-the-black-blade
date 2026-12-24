import {
  BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3, type BufferGeometry, type Frustum, type Material
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Vec3 } from '../types'

const UP = new Vector3(0, 1, 0)
const POINT = new Vector3()
const CENTER = new Vector3()

export function transform (position: Vec3, yaw: number, scale: number, stretch = 1): Matrix4 {
  return new Matrix4().compose(
    new Vector3(position.x, position.y, position.z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(scale, scale * stretch, scale)
  )
}

/** 渡した形状を1つに結合し、元の形状は解放する */
export function merge (geometries: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(geometries)
  if (!merged) throw new Error('形状を結合できませんでした')
  geometries.forEach((geometry) => geometry.dispose())
  return merged
}

export interface PoolItem {
  matrix: Matrix4
  /** 明るさ、または色 */
  color: { r: number, g: number, b: number }
}

export interface PoolView {
  frustum: Frustum
  eye: Vec3
  /** 影を落とす範囲 */
  shadowCenter: Vec3
  shadowRadius: number
}

export interface PoolOptions {
  /** 一度に描く数の上限 */
  capacity?: number
  /** これより遠い物は描かない (m) */
  range?: number
  /** 画面上の大きさ (半径÷距離) がこれを下回る物は描かない */
  minimumSize?: number
}

/**
 * 広い範囲に散らばる同じ物を、見える分だけ毎フレーム詰め直して1回で描く。
 * 画面の外でも影が画面に入る物は後ろに並べ、影を描くときだけ数に含める
 */
export class InstancePool {
  readonly mesh: InstancedMesh
  private readonly spheres: Sphere[]
  private readonly matrices: Float32Array
  private readonly colors: Float32Array
  private readonly capacity: number
  private readonly range: number
  private readonly minimumSize: number
  private signature = -1
  private visible = 0
  private total = 0

  constructor (geometry: BufferGeometry, material: Material, items: readonly PoolItem[], options: PoolOptions = {}) {
    this.capacity = Math.min(options.capacity ?? items.length, items.length)
    this.range = options.range ?? Infinity
    this.minimumSize = options.minimumSize ?? 0
    this.mesh = new InstancedMesh(geometry, material, Math.max(1, this.capacity))
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, this.capacity) * 3), 3)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.count = 0
    this.mesh.onBeforeRender = () => { this.mesh.count = this.visible }
    this.mesh.onBeforeShadow = () => { this.mesh.count = this.total }

    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    this.spheres = items.map(({ matrix }) => geometry.boundingSphere!.clone().applyMatrix4(matrix))
    this.matrices = new Float32Array(items.length * 16)
    this.colors = new Float32Array(items.length * 3)
    items.forEach(({ matrix, color }, i) => {
      matrix.toArray(this.matrices, i * 16)
      this.colors.set([color.r, color.g, color.b], i * 3)
    })
  }

  /** 影だけを、面を減らした別の形で落とす。元の形は影を落とさなくなる */
  castWith (geometry: BufferGeometry, material: Material): InstancedMesh {
    const shadow = new InstancedMesh(geometry, material, Math.max(1, this.capacity))
    shadow.instanceMatrix = this.mesh.instanceMatrix
    shadow.frustumCulled = false
    shadow.castShadow = true
    shadow.onBeforeRender = () => { shadow.count = 0 }
    shadow.onBeforeShadow = () => { shadow.count = this.total }
    this.mesh.castShadow = false
    return shadow
  }

  /** density は、並びの先頭から描く割合。並びが無作為なら全体が均等にまばらになる */
  update (view: PoolView, density = 1): void {
    const inside: number[] = []
    const outside: number[] = []
    let signature = 17
    const limit = this.spheres.length * density
    this.spheres.forEach((sphere, i) => {
      if (i >= limit) return
      const { center, radius } = sphere
      const distance = Math.hypot(center.x - view.eye.x, center.z - view.eye.z)
      if (distance - radius > this.range || radius < distance * this.minimumSize) return
      if (view.frustum.intersectsSphere(sphere)) inside.push(i)
      else if (Math.hypot(center.x - view.shadowCenter.x, center.z - view.shadowCenter.z) < view.shadowRadius + radius) outside.push(i)
    })
    const order = [...inside, ...outside].slice(0, this.capacity)
    for (const i of order) signature = (signature * 31 + i) | 0
    this.visible = Math.min(inside.length, this.capacity)
    this.total = order.length
    // 描く物が無いフレームでは、描画の呼び出し自体を省く
    this.mesh.visible = this.total > 0
    signature = (signature * 31 + this.visible) | 0
    if (signature === this.signature) return
    this.signature = signature
    const matrices = this.mesh.instanceMatrix
    const colors = this.mesh.instanceColor!
    order.forEach((index, i) => {
      for (let k = 0; k < 16; k++) matrices.array[i * 16 + k] = this.matrices[index * 16 + k]!
      for (let k = 0; k < 3; k++) colors.array[i * 3 + k] = this.colors[index * 3 + k]!
    })
    matrices.needsUpdate = true
    colors.needsUpdate = true
  }
}

/** つながった面の組 (葉の1枚など) を every 個に1個だけ残し、隙間を補うために scale 倍へ広げる */
export function thinOut (geometry: BufferGeometry, every: number, scale: number): BufferGeometry {
  const index = geometry.index!
  const source = geometry.attributes.position!
  const parent = Array.from({ length: source.count }, (_, i) => i)
  const find = (i: number): number => {
    let root = i
    while (parent[root] !== root) root = parent[root]!
    parent[i] = root
    return root
  }
  for (let i = 0; i < index.count; i += 3) {
    const root = find(index.getX(i))
    parent[find(index.getX(i + 1))] = root
    parent[find(index.getX(i + 2))] = root
  }
  const order = new Map<number, number>()
  const centers: { sum: Vector3, count: number }[] = []
  for (let i = 0; i < source.count; i++) {
    const root = find(i)
    if (!order.has(root)) {
      order.set(root, centers.length)
      centers.push({ sum: new Vector3(), count: 0 })
    }
    const center = centers[order.get(root)!]!
    center.sum.add(POINT.fromBufferAttribute(source, i))
    center.count++
  }
  const thinned = geometry.clone()
  const position = thinned.attributes.position!
  for (let i = 0; i < source.count; i++) {
    const { sum, count } = centers[order.get(find(i))!]!
    CENTER.copy(sum).divideScalar(count)
    POINT.fromBufferAttribute(source, i).sub(CENTER).multiplyScalar(scale).add(CENTER)
    position.setXYZ(i, POINT.x, POINT.y, POINT.z)
  }
  const kept: number[] = []
  for (let i = 0; i < index.count; i++) if (order.get(find(index.getX(i)))! % every === 0) kept.push(index.getX(i))
  thinned.setIndex(kept)
  return thinned
}

/** 整数に詰めて保存した頂点を小数へ戻す。詰めたまま動かすと、範囲を超えて壊れる */
export function toFloatAttributes (geometry: BufferGeometry): BufferGeometry {
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    // 頂点の色は動かさないため、詰めたままでよい
    if (name === 'color' || attribute.array instanceof Float32Array) continue
    const values = new Float32Array(attribute.count * attribute.itemSize)
    for (let i = 0; i < attribute.count; i++) {
      for (let k = 0; k < attribute.itemSize; k++) values[i * attribute.itemSize + k] = attribute.getComponent(i, k)
    }
    geometry.setAttribute(name, new BufferAttribute(values, attribute.itemSize))
  }
  return geometry
}
