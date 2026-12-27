/// <reference path="./meshopt.d.ts" />
import { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, type Mesh } from 'three'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { DETAIL } from '../../data/rendering'

export type Level = 0 | 1 | 2
export type Levels<T> = readonly [T, T, T]
type KeepVertex = (x: number, y: number, z: number) => boolean

/** 境目で前後してもちらつかないよう、近づくときだけ少し手前まで待つ */
export function levelAt (distance: number, previous: Level, distances: readonly [number, number]): Level {
  const [middle, far] = distances
  const back = 1 - DETAIL.hysteresis
  if (distance >= far * (previous === 2 ? back : 1)) return 2
  if (distance >= middle * (previous >= 1 ? back : 1)) return 1
  return 0
}

let ready = false
export const detailReady = MeshoptSimplifier.supported
  ? MeshoptSimplifier.ready.then(() => { ready = true }, () => {})
  : Promise.resolve()

/** BatchedMesh に渡す形は、残った面で使う頂点だけに詰め直す */
function compact (base: BufferGeometry, indices: Uint16Array | Uint32Array): BufferGeometry {
  const [remap, count] = MeshoptSimplifier.compactMesh(indices)
  const result = new BufferGeometry()
  for (const [key, attribute] of Object.entries(base.attributes)) {
    const { itemSize, normalized, array } = attribute
    // GLB の UV と頂点色は、同じ頂点のほかの属性と交互に並んでいる場合がある。
    // stride と offset は各配列の要素単位。正規化された整数も元の値のまま写す。
    const interleaved = attribute instanceof InterleavedBufferAttribute
    const stride = interleaved ? attribute.data.stride : itemSize
    const offset = interleaved ? attribute.offset : 0
    const dest = array.slice(0, count * itemSize)
    for (let i = 0; i < remap.length; i++) {
      const to = remap[i]!
      if (to >= count) continue
      for (let j = 0; j < itemSize; j++) dest[to * itemSize + j] = array[i * stride + offset + j]!
    }
    result.setAttribute(key, new BufferAttribute(dest, itemSize, normalized))
  }
  return result
}

/** 法線、UV、骨の番号と重みは元の頂点のまま使い、三角形の並びだけを変える */
function simplifier (base: BufferGeometry, packed: boolean, keep?: KeepVertex) {
  const index = base.index?.array
  if (!ready || !(index instanceof Uint16Array || index instanceof Uint32Array) || index.length < DETAIL.minimum * 3) {
    return () => base
  }
  const attribute = base.getAttribute('position')
  const points = new Float32Array(attribute.count * 3)
  // 木目や石目の切れ目と部品の境界はつなげない。建物は隅の陰を頂点色に
  // 焼き込んでいるので、位置だけで面を減らすと壁一面に陰が広がる。
  const fields = Object.entries(DETAIL.weights).flatMap(([name, weight]) => {
    const attr = base.getAttribute(name)
    return attr ? [{ attr, weight }] : []
  })
  const weights = fields.flatMap(({ attr, weight }) => Array<number>(attr.itemSize).fill(weight))
  const values = new Float32Array(attribute.count * weights.length)
  const lock = keep ? new Uint8Array(attribute.count) : null
  let at = 0
  for (let i = 0; i < attribute.count; i++) {
    points[i * 3] = attribute.getX(i)
    points[i * 3 + 1] = attribute.getY(i)
    points[i * 3 + 2] = attribute.getZ(i)
    if (lock && keep) lock[i] = Number(keep(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!))
    for (const { attr } of fields) {
      for (let j = 0; j < attr.itemSize; j++) values[at++] = attr.getComponent(i, j)
    }
  }
  // 草や藁のような薄い部品が丸ごと消えないよう、開いた縁の頂点は動かさない
  const flags = ['LockBorder']
  return (ratio: number, error: number, previous = base): BufferGeometry => {
    const target = Math.floor(index.length / 3 * ratio) * 3
    const [indices] = weights.length
      ? MeshoptSimplifier.simplifyWithAttributes(index, points, 3, values, weights.length, weights, lock, target, error, flags)
      : MeshoptSimplifier.simplify(index, points, 3, target, error, flags)
    if (indices.length === 0 || indices.length > previous.index!.count * (1 - DETAIL.minimumSaving)) return previous
    const result = packed ? compact(base, indices) : new BufferGeometry()
    if (!packed) {
      for (const [name, attr] of Object.entries(base.attributes)) result.setAttribute(name, attr)
      result.boundingSphere = base.boundingSphere
      result.boundingBox = base.boundingBox
    }
    return result.setIndex(new BufferAttribute(indices, 1))
  }
}

export function makeLevels (base: BufferGeometry, packed = false, keep?: KeepVertex): Levels<BufferGeometry> {
  const reduce = simplifier(base, packed, keep)
  const middle = reduce(DETAIL.ratios[1], DETAIL.errors[1])
  return [base, middle, reduce(DETAIL.ratios[2], DETAIL.errors[2], middle)]
}

/** 植物と岩は一段だけ軽くする。画像の境目を守り、岩や葉の裏表をつながない */
export function distantShape (base: BufferGeometry, { ratio, error }: { ratio: number, error: number }): BufferGeometry {
  return simplifier(base, false)(ratio, error)
}

/** 同じ体や頭は全員で共有する。元の形の解放は素材の所有者が行う */
export class DetailCache {
  private readonly cache = new Map<BufferGeometry, Levels<BufferGeometry>>()

  bind (mesh: Mesh, keep?: KeepVertex): (level: Level) => void {
    const base = mesh.geometry
    const levels = this.cache.get(base) ?? makeLevels(base, false, keep)
    this.cache.set(base, levels)
    return level => { mesh.geometry = levels[level] }
  }

  dispose (): void {
    for (const [base, levels] of this.cache) {
      for (const geometry of new Set(levels)) if (geometry !== base) geometry.dispose()
    }
    this.cache.clear()
  }
}
