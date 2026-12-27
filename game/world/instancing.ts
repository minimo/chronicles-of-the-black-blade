import {
  BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3, type BufferGeometry, type Frustum, type Material
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DETAIL, RENDERING } from '../../data/rendering'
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
  shadow: { frustum: Frustum, towardSun: Vector3 }
}

export interface PoolOptions {
  /** 一度に描く数の上限 */
  capacity?: number
  /** これより遠い物は描かない (m) */
  range?: number
  /** 画面上の大きさ (半径÷距離) がこれを下回る物は描かない */
  minimumSize?: number
  /** 影は通常は同じ形で落とす。葉だけを間引く場合は専用の形、影を落とさない草には false を渡す */
  shadow?: BufferGeometry | false
  /** 遠景の形。切り替えは距離 (m) または、物を囲む球の半径の倍数で決める */
  distant?: { geometry: BufferGeometry } & ({ from: number } | { radii: number })
}

/** 画面の外の物の影が見えるか。光線が各面の内側を通る区間を重ね、共通部分がなければ省く。
 * 球の半径に影のぼかし幅を足す。低い太陽が画面外から落とす長い影も残す */
function shadowReachesView (sphere: Sphere, view: PoolView): boolean {
  const { shadow, frustum } = view
  let start = 0
  let end: number = RENDERING.shadow.depth
  for (const plane of frustum.planes) {
    const gap = plane.distanceToPoint(sphere.center) + sphere.radius + RENDERING.shadow.margin
    const speed = plane.normal.dot(shadow.towardSun)
    if (speed > 0) end = Math.min(end, gap / speed)
    else if (speed < 0) start = Math.max(start, gap / speed)
    else if (gap < 0) return false
    if (start > end) return false
  }
  return true
}

/** 画面と影は別々に詰める。前回と並びが同じ所は再転送しない */
class InstanceBatch {
  readonly mesh: InstancedMesh
  readonly selected: number[] = []
  private readonly previous: Int32Array

  constructor (geometry: BufferGeometry, material: Material, capacity: number, shadow: boolean) {
    const count = Math.max(1, capacity)
    this.previous = new Int32Array(count).fill(-1)
    const mesh = this.mesh = new InstancedMesh(geometry, material, count)
    mesh.frustumCulled = false
    mesh.count = 0
    if (shadow) {
      mesh.layers.set(RENDERING.shadow.layer)
      mesh.castShadow = true
    } else {
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(count * 3), 3)
      mesh.receiveShadow = true
    }
  }

  upload (matrices: Float32Array, colors: Float32Array): void {
    const { mesh, selected, previous } = this
    mesh.count = Math.min(selected.length, previous.length)
    mesh.visible = mesh.count > 0
    let first = mesh.count
    let last = -1
    for (let i = 0; i < mesh.count; i++) {
      const index = selected[i]!
      if (previous[i] === index) continue
      previous[i] = index
      for (let k = 0; k < 16; k++) mesh.instanceMatrix.array[i * 16 + k] = matrices[index * 16 + k]!
      if (mesh.instanceColor) {
        for (let k = 0; k < 3; k++) mesh.instanceColor.array[i * 3 + k] = colors[index * 3 + k]!
      }
      first = Math.min(first, i)
      last = i
    }
    selected.length = 0
    if (last < first) return
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!attr) continue
      attr.addUpdateRange(first * attr.itemSize, (last - first + 1) * attr.itemSize)
      attr.needsUpdate = true
    }
  }
}

interface InstanceLevel {
  screen: InstanceBatch
  shadow?: InstanceBatch
}

/** 同じ形の物を、見える分だけまとめて描く。近景と遠景は配置、色、視野の判定を共有する */
export class InstancePool {
  readonly object = new Group()
  private readonly spheres: Sphere[]
  private readonly matrices: Float32Array
  private readonly colors: Float32Array
  private readonly near: InstanceLevel
  private readonly far?: InstanceLevel
  private readonly thresholds?: Float32Array
  private readonly distant?: Uint8Array
  private readonly range: number
  private readonly minimumSize: number

  constructor (geometry: BufferGeometry, material: Material, items: readonly PoolItem[], options: PoolOptions = {}) {
    const capacity = Math.min(options.capacity ?? items.length, items.length)
    this.range = options.range ?? Infinity
    this.minimumSize = options.minimumSize ?? 0
    const level = (shape: BufferGeometry): InstanceLevel => {
      const screen = new InstanceBatch(shape, material, capacity, false)
      this.object.add(screen.mesh)
      if (options.shadow === false) return { screen }
      const shadow = new InstanceBatch(options.shadow ?? shape, material, capacity, true)
      this.object.add(shadow.mesh)
      return { screen, shadow }
    }
    this.near = level(geometry)
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    this.spheres = items.map(({ matrix }) => geometry.boundingSphere!.clone().applyMatrix4(matrix))
    const { distant } = options
    if (distant && distant.geometry !== geometry) {
      this.far = level(distant.geometry)
      this.thresholds = Float32Array.from(this.spheres, ({ radius }) => 'from' in distant ? distant.from : radius * distant.radii)
      this.distant = new Uint8Array(items.length)
    }
    this.matrices = new Float32Array(items.length * 16)
    this.colors = new Float32Array(items.length * 3)
    items.forEach(({ matrix, color }, i) => {
      matrix.toArray(this.matrices, i * 16)
      this.colors.set([color.r, color.g, color.b], i * 3)
    })
  }

  update (view: PoolView, density = 1): void {
    const limit = Math.min(this.spheres.length, Math.ceil(this.spheres.length * density))
    for (let i = 0; i < limit; i++) {
      const sphere = this.spheres[i]!
      const { center, radius } = sphere
      const dx = center.x - view.eye.x
      const dz = center.z - view.eye.z
      const distance2 = dx * dx + dz * dz
      if (distance2 > (this.range + radius) ** 2 || radius ** 2 < distance2 * this.minimumSize ** 2) continue
      const inside = view.frustum.intersectsSphere(sphere)
      const cast = this.near.shadow && view.shadow.frustum.intersectsSphere(sphere) && (inside || shadowReachesView(sphere, view))
      if (!inside && !cast) continue
      let batch = this.near
      if (this.far && this.thresholds && this.distant) {
        const from = this.thresholds[i]! * (this.distant[i] ? 1 - DETAIL.hysteresis : 1)
        const useFar = distance2 >= from ** 2
        this.distant[i] = Number(useFar)
        if (useFar) batch = this.far
      }
      if (inside) batch.screen.selected.push(i)
      if (cast) batch.shadow!.selected.push(i)
    }
    this.near.screen.upload(this.matrices, this.colors)
    this.near.shadow?.upload(this.matrices, this.colors)
    this.far?.screen.upload(this.matrices, this.colors)
    this.far?.shadow?.upload(this.matrices, this.colors)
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
