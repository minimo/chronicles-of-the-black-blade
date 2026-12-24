import { describe, expect, it } from 'vitest'
import { RENDERING } from '../../data/rendering'
import { AdaptiveResolution } from '../../game/rendering/AdaptiveResolution'

const { scales, window, recoverAfter } = RENDERING.adaptive

/** 一定の速さで描き続け、解像度が変わった回数を返す */
function play (target: AdaptiveResolution, seconds: number, fps: number): number {
  let changes = 0
  for (let i = 0; i < seconds * fps; i++) if (target.update(1 / fps)) changes++
  return changes
}

describe('描画の解像度の自動調整', () => {
  it('滑らかに描けている間は下げない', () => {
    const target = new AdaptiveResolution()
    expect(play(target, 60, 60)).toBe(0)
    expect(target.scale).toBe(1)
  })

  it('解像度に比例して遅い環境では、追いつく段階まで下げて止まる', () => {
    const target = new AdaptiveResolution()
    const seen = new Set<number>()
    for (let i = 0; i < 60 * 60; i++) {
      seen.add(target.scale)
      target.update(Math.max(1 / 60, target.scale ** 2 / 38))
    }
    expect(target.scale).toBeLessThan(1)
    expect(target.scale).toBeGreaterThan(scales.at(-1)!)
    expect([...seen]).toEqual(scales.slice(0, seen.size))
  })

  it('下げても速くならない環境では、元の解像度へ戻して固定する', () => {
    const target = new AdaptiveResolution()
    play(target, window * scales.length * 1.2, 30)
    expect(target.scale).toBe(1)
    expect(play(target, 60, 30)).toBe(0)
  })

  it('別の画面から戻ったときの長い停止は数えない', () => {
    const target = new AdaptiveResolution()
    for (let i = 0; i < 20; i++) expect(target.update(2)).toBe(false)
    expect(target.scale).toBe(1)
  })

  it('余裕が続けば戻すが、戻してすぐ遅くなった段階は繰り返さない', () => {
    const target = new AdaptiveResolution()
    play(target, window * 1.2, 30)
    play(target, window * (recoverAfter + 2), 60)
    expect(target.scale).toBe(1)
    play(target, window * 2.1, 30)
    const settled = target.scale
    expect(settled).toBeLessThan(1)
    play(target, window * recoverAfter * 5, 60)
    expect(target.scale).toBeLessThan(1)
  })

  it('一時的な遅さを過ぎて安定した段階からは、また戻せる', () => {
    const target = new AdaptiveResolution()
    play(target, window * 1.2, 30)
    play(target, window * (recoverAfter * 2 + 4), 60)
    play(target, window * 1.2, 30)
    play(target, window * (recoverAfter + 2), 60)
    expect(target.scale).toBe(1)
  })
})
