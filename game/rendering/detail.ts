/// <reference path="./meshopt.d.ts" />
import { BufferAttribute, BufferGeometry, type Mesh } from 'three'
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
    const dest = array.slice(0, count * itemSize)
    for (let i = 0; i < remap.length; i++) {
      const to = remap[i]!
      if (to >= count) continue
      for (let j = 0; j < itemSize; j++) dest[to * itemSize + j] = array[i * itemSize + j]!
    }
    result.setAttribute(key, new BufferAttribute(dest, itemSize, normalized))
  }
  return result
}

/** 法線、UV、骨の番号と重みは元の頂点のまま使い、三角形の並びだけを変える */
function simplifier (base: BufferGeometry, packed: boolean, keep?: KeepVertex, preserveSeams = false) {
  const index = base.index?.array
  if (!ready || !(index instanceof Uint16Array || index instanceof Uint32Array) || index.length < DETAIL.minimum * 3) {
    return () => base
  }
  const attribute = base.getAttribute('position')
  const points = new Float32Array(attribute.count * 3)
  const uv = base.getAttribute('uv')
  const texture = uv && new Float32Array(attribute.count * 2)
  const lock = keep ? new Uint8Array(attribute.count) : null
  for (let i = 0; i < attribute.count; i++) {
    points[i * 3] = attribute.getX(i)
    points[i * 3 + 1] = attribute.getY(i)
    points[i * 3 + 2] = attribute.getZ(i)
    if (lock && keep) lock[i] = Number(keep(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!))
    if (texture) {
      texture[i * 2] = uv.getX(i)
      texture[i * 2 + 1] = uv.getY(i)
    }
  }
  // 住人の顔や服は、一枚の画像に細かな絵を並べている。別の絵との境界をまたいで結合しない
  const skinned = base.hasAttribute('skinIndex')
  const weights = skinned ? [0.15, 0.15] : [0.002, 0.002]
  // 葉は小さな部品が独立しているため、部品を丸ごと消す Prune を避ける
  const flags = preserveSeams ? [] : skinned ? ['Prune'] : ['Permissive', 'Prune']
  return (ratio: number, error: number): BufferGeometry => {
    const target = Math.floor(index.length / 3 * ratio) * 3
    const [indices] = texture
      ? MeshoptSimplifier.simplifyWithAttributes(index, points, 3, texture, 2, weights, lock, target, error, flags)
      : MeshoptSimplifier.simplify(index, points, 3, target, error, flags)
    if (indices.length === 0 || indices.length >= index.length) return base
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
  return [base, reduce(DETAIL.ratios[1], DETAIL.errors[1]), reduce(DETAIL.ratios[2], DETAIL.errors[2])]
}

/** 植物と岩は一段だけ軽くする。画像の境目を守り、岩や葉の裏表をつながない */
export function distantShape (base: BufferGeometry, { ratio, error }: { ratio: number, error: number }): BufferGeometry {
  return simplifier(base, false, undefined, true)(ratio, error)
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
