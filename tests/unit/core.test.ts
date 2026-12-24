import { describe, expect, it } from 'vitest'
import { FixedStepLoop } from '../../game/core/FixedStepLoop'
import { damp, lerpAngle, wrapAngle } from '../../game/core/math'
import { HERO_ANIMATION } from '../../data/heroAnimation'
import { blendGaits } from '../../game/animation/Locomotion'

describe('FixedStepLoop', () => {
  const countSteps = (fps: number) => {
    const loop = new FixedStepLoop(1 / 60, 0.1)
    let steps = 0
    for (let i = 0; i < fps * 2; i++) loop.advance(1 / fps, () => steps++)
    return steps
  }

  it('描画フレームレートが違っても更新回数は変わらない', () => {
    for (const fps of [24, 30, 60, 144]) expect(Math.abs(countSteps(fps) - 120)).toBeLessThanOrEqual(1)
  })

  it('長い停止の後でも更新を一度に溜め込まない', () => {
    let steps = 0
    new FixedStepLoop(1 / 60, 0.1).advance(30, () => steps++)
    expect(steps).toBeLessThanOrEqual(6)
  })
})

describe('math', () => {
  it('角度は近い方へ補間する', () => {
    expect(Math.abs(wrapAngle(lerpAngle(3, -3, 0.5)))).toBeCloseTo(Math.PI, 5)
  })

  it('damp は刻み幅を変えても同じ値へ進む', () => {
    let split = 0
    for (let i = 0; i < 4; i++) split = damp(split, 1, 8, 0.01)
    expect(split).toBeCloseTo(damp(0, 1, 8, 0.04), 6)
  })
})

describe('blendGaits', () => {
  it('速度に応じて隣り合う歩行を混ぜ、上限で止まる', () => {
    const gaits = HERO_ANIMATION.gaits.free
    expect(blendGaits(gaits, 0)).toMatchObject({ lower: { clip: 'idle' }, weight: 0 })
    const middle = blendGaits(gaits, (1.7 + 4.8) / 2)
    expect(middle).toMatchObject({ lower: { clip: 'walk' }, upper: { clip: 'run' } })
    expect(middle.weight).toBeCloseTo(0.5)
    expect(blendGaits(gaits, 20)).toMatchObject({ upper: { clip: 'sprint' }, weight: 1 })
  })
})
