import { BoxGeometry, Mesh, SphereGeometry, Uint16BufferAttribute } from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DETAIL } from '../../data/rendering'
import { DetailCache, detailReady, distantShape, levelAt, makeLevels } from '../../game/rendering/detail'

beforeAll(async () => { await detailReady })

describe('距離に応じた形の切り替え', () => {
  it.each([DETAIL.buildings, DETAIL.villagers])('境目を往復してもちらつかず、遠くから一度に近くへ戻れる (%i, %i)', (mid, far) => {
    const thresholds = [mid, far] as const
    expect(levelAt(mid, 0, thresholds)).toBe(1)
    expect(levelAt(mid - 0.1, 1, thresholds)).toBe(1)
    expect(levelAt(far, 0, thresholds)).toBe(2)
    expect(levelAt(far - 0.1, 2, thresholds)).toBe(2)
    expect(levelAt(far * 0.85, 2, thresholds)).toBe(1)
    expect(levelAt(0, 2, thresholds)).toBe(0)
  })

  it('部品の頂点を詰め直しても座標とUVが対応し、元の形は変わらない', () => {
    const original = new SphereGeometry(1, 48, 32)
    const originalIndex = original.index!.array.slice()
    const [near, mid, far] = makeLevels(original, true)
    expect(near).toBe(original)
    expect(near.index!.array).toEqual(originalIndex)
    expect(far.index!.count).toBeLessThan(mid.index!.count)
    expect(mid.index!.count).toBeLessThan(near.index!.count)
    const keys = (model: typeof near) => {
      const p = model.getAttribute('position')
      const uv = model.getAttribute('uv')
      return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i), uv.getX(i), uv.getY(i)].join(','))
    }
    const source = new Set(keys(near))
    for (const model of [mid, far]) {
      const vertices = keys(model)
      expect(vertices.length).toBeLessThan(near.getAttribute('position').count)
      expect(vertices.every(key => source.has(key))).toBe(true)
      expect(Math.max(...model.index!.array)).toBeLessThan(vertices.length)
      expect(new Set(model.index!.array).size).toBe(vertices.length)
    }
    expect(new Set(makeLevels(new BoxGeometry())).size).toBe(1)
  })

  it('遠くの草木と岩は頂点とUVを共有し、簡略化できない形はそのまま使う', () => {
    const shape = new SphereGeometry(1, 48, 32)
    const original = shape.index!.array.slice()
    for (const config of [DETAIL.foliage, DETAIL.rocks]) {
      const distant = distantShape(shape, config)
      expect(distant.index!.count).toBeLessThan(original.length)
      expect(distant.getAttribute('position')).toBe(shape.getAttribute('position'))
      expect(distant.getAttribute('uv')).toBe(shape.getAttribute('uv'))
      expect(shape.index!.array).toEqual(original)
      const plain = shape.toNonIndexed()
      expect(distantShape(plain, config)).toBe(plain)
    }
  })

  it('住人の骨と重みは共有し、目元の頂点を残す。解放するのは新しい形だけ', () => {
    const body = new SphereGeometry(1, 48, 32)
    const count = body.getAttribute('position').count
    body.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(count * 4), 4))
    const a = new Mesh(body)
    const b = new Mesh(body)
    const cache = new DetailCache()
    const choose = cache.bind(a, (_, y) => Math.abs(y) < 0.01)
    const other = cache.bind(b)
    choose(2)
    expect(a.geometry).not.toBe(body)
    expect(b.geometry).toBe(body)
    other(2)
    expect(b.geometry).toBe(a.geometry)
    expect(a.geometry.attributes).toEqual(body.attributes)
    const kept = new Set(a.geometry.index!.array)
    for (const i of body.index!.array) {
      if (Math.abs(body.getAttribute('position').getY(i)) < 0.01) expect(kept.has(i)).toBe(true)
    }
    const release = vi.spyOn(a.geometry, 'dispose')
    const original = vi.spyOn(body, 'dispose')
    choose(0)
    expect(a.geometry).toBe(body)
    cache.dispose()
    expect(release).toHaveBeenCalledOnce()
    expect(original).not.toHaveBeenCalled()
  })
})
