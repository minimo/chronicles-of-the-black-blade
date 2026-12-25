import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { CLOCK, DAY_NOTICES, DAYLIGHT, SKY_PATH } from '../../data/daylight'
import { RENDERING } from '../../data/rendering'
import { dayNotices } from '../../game/core/snapshots'
import { createDaylight, daylightAt, glowAt, lightAt, sunAt } from '../../game/rendering/daylight'
import { Clock, describeHour, isWithin, periodOf } from '../../game/systems/Clock'

const HOURS = Array.from({ length: 24 * 20 }, (_, i) => i / 20)

describe('時計', () => {
  it('昼はゆっくり、夜は早く進み、日付をまたぐ', () => {
    const clock = new Clock()
    clock.reset(12)
    clock.advance(CLOCK.dayHour)
    expect(clock.hour).toBeCloseTo(13, 6)
    clock.reset(23.5)
    clock.advance(CLOCK.nightHour)
    expect(clock.hour).toBeCloseTo(0.5, 6)
  })

  it('時刻に呼び名が付く', () => {
    expect([0, 5, 6, 12, CLOCK.start, 18, 20, 23.9].map(periodOf)).toEqual(['夜更け', '夜明け前', '朝', '昼', '昼下がり', '夕暮れ', '宵', '夜更け'])
  })

  it('画面に出す時刻は、呼び名に何時台かを添える', () => {
    expect([0.4, 7, 15.99].map(describeHour)).toEqual(['夜更け 0時', '朝 7時', '昼下がり 15時'])
  })

  it('一度に進めても、過ぎた時間は、少しずつ進めたときと同じになる', () => {
    const { dayHour, nightHour } = CLOCK
    const clock = new Clock()
    const skip = (from: number, to: number) => {
      clock.reset(from)
      const seconds = clock.skipTo(to)
      expect(clock.hour).toBe(to)
      return seconds
    }
    expect(skip(12, 14)).toBeCloseTo(2 * dayHour, 6)
    expect(skip(23, 1)).toBeCloseTo(2 * nightHour, 6)
    // 夕方から翌朝まで。暗い間の10時間だけが速い
    expect(skip(17.5, 7)).toBeCloseTo((1.5 + 2) * dayHour + 10 * nightHour, 6)
    // ちょうどその時刻か、少し過ぎていれば、次の日まで進む
    expect(skip(7, 7)).toBeCloseTo(14 * dayHour + 10 * nightHour, 6)
    expect(skip(21, 20)).toBeCloseTo(14 * dayHour + 9 * nightHour, 6)
    for (const from of HOURS) expect(skip(from, 20), `${from}時`).toBeGreaterThan(0)
  })

  it('日暮れと夜明けを、1日に1度ずつ知らせる', () => {
    const clock = new Clock()
    const texts: string[] = []
    let elapsed = 0
    const day = (24 - 10) * CLOCK.dayHour + 10 * CLOCK.nightHour
    for (; elapsed < day; elapsed += 0.1) {
      const before = clock.hour
      clock.advance(0.1)
      texts.push(...dayNotices(before, clock.hour).map(({ text }) => text))
    }
    expect(texts).toEqual(DAY_NOTICES.map(({ text }) => text))
  })
})

describe('時刻の光', () => {
  it('旅の始まりの時刻は、描画の設定どおりの光になる', () => {
    const { sun, sky, fog } = RENDERING
    const light = daylightAt(CLOCK.start, createDaylight())
    expect(light).toMatchObject({ intensity: sun.intensity, sky: sky.brightness, ambient: sky.lightIntensity, stars: 0, moonlit: 0, windows: 1, dim: 0 })
    expect([light.light, light.fog, light.fogGlow, light.skyTint].map((color) => color.getHex())).toEqual([sun.color, fog.color, fog.sunColor, 0xffffff])
    const wanted = new Vector3().copy(sun.direction as Vector3).normalize()
    // 通り道は太陽の向きの近くを通る。ずれは数度に収まる
    expect(lightAt(CLOCK.start, new Vector3()).angleTo(wanted)).toBeLessThan(0.1)
  })

  it('時刻の順に並び、明るさが急に変わらない', () => {
    expect(DAYLIGHT.map(({ hour }) => hour)).toEqual(DAYLIGHT.map(({ hour }) => hour).toSorted((a, b) => a - b))
    const [a, b] = [createDaylight(), createDaylight()]
    for (const hour of HOURS) {
      daylightAt(hour, a)
      daylightAt((hour + 0.05) % 24, b)
      expect(Math.abs(a.intensity - b.intensity), `${hour}時`).toBeLessThan(0.6)
      expect(Math.abs(a.ambient - b.ambient), `${hour}時`).toBeLessThan(0.05)
      expect(Math.abs(a.sky - b.sky), `${hour}時`).toBeLessThan(0.03)
    }
  })

  it('太陽と月は、光の消えている間に入れ替わる', () => {
    const [before, after] = [new Vector3(), new Vector3()]
    for (const hour of HOURS) {
      const turn = lightAt(hour, before).angleTo(lightAt((hour + 0.05) % 24, after))
      if (turn > 0.1) expect(daylightAt(hour, createDaylight()).intensity, `${hour}時`).toBeLessThan(0.8)
    }
  })

  it('影を落とす光は、いつも地平線より上から来る', () => {
    const direction = new Vector3()
    for (const hour of HOURS) {
      expect(lightAt(hour, direction).length()).toBeCloseTo(1, 5)
      expect(direction.y).toBeGreaterThanOrEqual(SKY_PATH.lowest - 1e-6)
    }
  })

  it('太陽は東から昇って西へ沈み、夜は月が出る', () => {
    const at = (hour: number) => sunAt(hour, new Vector3())
    expect(at(CLOCK.sunrise).x).toBeCloseTo(1, 5)
    expect(at(CLOCK.sunset - 1e-6).x).toBeCloseTo(-1, 5)
    for (const hour of HOURS) {
      const day = isWithin(hour, CLOCK.sunrise + 0.1, CLOCK.sunset)
      if (day) expect(at(hour).y, `${hour}時`).toBeGreaterThan(0)
      if (isWithin(hour, CLOCK.sunset + 0.1, CLOCK.sunrise)) expect(at(hour).y, `${hour}時`).toBeLessThan(0)
    }
    expect([12, 19, 0].map((hour) => glowAt(hour, new Vector3()))).toEqual([0, 0, 1])
  })
})
