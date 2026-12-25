import { statSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { AUDIO } from '../../data/audio'
import { BEAST_ANIMATION, MARAUDER_ANIMATION } from '../../data/foeAnimation'
import { FOOT_HEIGHTS, GROUND_FIT, HERO_ANIMATION } from '../../data/heroAnimation'
import { HOUND_ANIMATION } from '../../data/houndAnimation'
import table from '../../data/soundBank.json'
import { FootSensor, type FootHeights } from '../../game/animation/FootSensor'
import { GroundFit } from '../../game/animation/GroundFit'
import { Locomotion, type Gait } from '../../game/animation/Locomotion'
import { Pose } from '../../game/animation/Pose'
import { Skeleton } from '../../game/animation/Skeleton'
import { DEFAULT_SETTINGS, parseSettings } from '../../game/core/SettingsStore'
import { VillagerView } from '../../game/entities/VillagerView'
import { loadMotions } from './loadMotions'

const DT = 1 / 60
const HUMAN = [['LeftFoot', 'LeftToeBase'], ['RightFoot', 'RightToeBase']]
const HOUND = [['frontL_paw'], ['frontR_paw'], ['hindL_paw'], ['hindR_paw']]
const BEAST = [['frontToeL'], ['frontToeR'], ['rearToeL'], ['rearToeR']]

describe('足音のきっかけ', () => {
  /** 一定の速さで進む間に、足が着いた時刻を足ごとに集める */
  function contacts (
    name: 'hero' | 'marauder' | 'wolf' | 'beast', feet: string[][], heights: FootHeights, gaits: readonly Gait[],
    stride: { min: number, max: number, damping: number }, speed: number
  ): { times: number[][], cadence: number } {
    const motions = loadMotions(name)
    const skeleton = new Skeleton(motions)
    const locomotion = new Locomotion(motions, skeleton, [], { stride, speedDamping: 20 })
    const sensor = new FootSensor(skeleton, feet.map((bones) => bones.map((bone) => motions.indexOf(bone))), heights)
    const pose = new Pose(motions.bones.length)
    const times: number[][] = feet.map(() => [])
    for (let time = 0; time < 20; time += DT) {
      locomotion.advance(DT, speed)
      locomotion.sample(DT, gaits, pose)
      skeleton.update(pose)
      // 歩き始めの乱れは数えない
      sensor.read().forEach((foot) => { if (time > 2) times[foot]!.push(time) })
    }
    const upper = gaits.findIndex((gait) => gait.speed >= speed)
    const [a, b] = [gaits[upper - 1]!, gaits[upper]!]
    return { times, cadence: a.cadence + (b.cadence - a.cadence) * ((speed - a.speed) / (b.speed - a.speed)) }
  }

  const cases: [string, Parameters<typeof contacts>][] = [
    ...[1.2, 1.7, 3, 4.8, 6, 7.4].map((speed): [string, Parameters<typeof contacts>] =>
      [`主人公 ${speed}m/s`, ['hero', HUMAN, FOOT_HEIGHTS.human, HERO_ANIMATION.gaits.free, HERO_ANIMATION.stride, speed]]),
    ...[1.45, 3, 4.3].map((speed): [string, Parameters<typeof contacts>] =>
      [`武器を構えた主人公 ${speed}m/s`, ['hero', HUMAN, FOOT_HEIGHTS.human, HERO_ANIMATION.gaits.armed, HERO_ANIMATION.stride, speed]]),
    ...[1.46, 3.9].map((speed): [string, Parameters<typeof contacts>] =>
      [`略奪者 ${speed}m/s`, ['marauder', HUMAN, FOOT_HEIGHTS.human, MARAUDER_ANIMATION.gaits, MARAUDER_ANIMATION.stride, speed]]),
    ...[1.1, 5.8].map((speed): [string, Parameters<typeof contacts>] =>
      [`野犬 ${speed}m/s`, ['wolf', HOUND, FOOT_HEIGHTS.hound, HOUND_ANIMATION.gaits, HOUND_ANIMATION.stride, speed]]),
    ['青銅喰いの歩き', ['beast', BEAST, FOOT_HEIGHTS.beast, BEAST_ANIMATION.walking, BEAST_ANIMATION.stride, 1.4]],
    ['青銅喰いの突進', ['beast', BEAST, FOOT_HEIGHTS.beast, BEAST_ANIMATION.gaits, BEAST_ANIMATION.stride, 9]]
  ]
  it.each(cases)('%s では、どの足も1周期に1回だけ着く', (_, args) => {
    const { times, cadence } = contacts(...args)
    for (const list of times) {
      const gaps = list.slice(1).map((time, i) => time - list[i]!)
      expect(gaps.length).toBeGreaterThan(5)
      for (const gap of gaps) expect(Math.abs(gap - 1 / cadence)).toBeLessThan(0.2 / cadence)
    }
  })

  it('立っている間は鳴らない', () => {
    const motions = loadMotions('hero')
    const skeleton = new Skeleton(motions)
    const sensor = new FootSensor(skeleton, HUMAN.map((bones) => bones.map((bone) => motions.indexOf(bone))), FOOT_HEIGHTS.human)
    const pose = new Pose(motions.bones.length)
    for (const clip of ['idle', 'armedIdle', 'guard']) {
      for (let time = 0; time < motions.clip(clip).duration; time += DT) {
        skeleton.update(motions.sample(clip, time, pose))
        expect(sensor.read()).toEqual([])
      }
    }
  })

  it.each(['work', 'till', 'chop', 'scatter', 'draw'] as const)('%s は、打ち込むたびに1回鳴る', (work) => {
    const motions = loadMotions('smith')
    const strikes: number[] = []
    const flat = { groundHeight: () => 0, onStep: () => {} }
    const view = new VillagerView(motions, undefined, flat)
    for (let time = 0; time < 14; time += DT) {
      view.update(DT, {
        position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, activity: work, errand: work, time, tool: null, bedside: null, look: null
      })
      if (view.struck) strikes.push(time)
    }
    const { duration } = motions.clip(work)
    const gaps = strikes.slice(1).map((strike, i) => strike - strikes[i]!)
    expect(strikes.length).toBeGreaterThan(2)
    for (const gap of gaps) expect(Math.abs(gap / duration - Math.round(gap / duration))).toBeLessThan(0.08)
  })
})

describe('坂や段差での足', () => {
  const motions = loadMotions('hero')
  const legsOf = (skeleton: Skeleton) => ['Left', 'Right'].map((side) => skeleton.chain(`${side}UpLeg`, `${side}Leg`, `${side}Foot`))

  /** 立ち姿を地面に合わせ、足ごとの、その場所の地面から見た足首の高さを返す */
  function stand (ground: (x: number, z: number) => number, yaw: number): { heights: number[], rest: number[], root: number } {
    const skeleton = new Skeleton(motions)
    const legs = legsOf(skeleton)
    const fit = new GroundFit(skeleton, legs, (x, z) => ground(x, z), GROUND_FIT)
    const base = motions.sample('idle', 0, new Pose(motions.bones.length))
    skeleton.update(base)
    const rest = legs.map(({ end }) => skeleton.positions[end]!.y)
    const shown = new Pose(motions.bones.length)
    for (let i = 0; i < 90; i++) {
      skeleton.update(shown.copy(base))
      fit.apply(DT, shown, { x: 0, y: 0, z: 0 }, yaw, 1)
    }
    const up = new Vector3(0, 1, 0)
    const heights = legs.map(({ end }) => {
      const foot = skeleton.positions[end]!.clone().applyAxisAngle(up, yaw)
      return foot.y - ground(foot.x, foot.z)
    })
    return { heights, rest, root: shown.root.y - base.root.y }
  }

  it.each([0, 0.8, Math.PI / 2, Math.PI, -1.2])('体の向き %f で坂に立っても、両足が地面に付く', (yaw) => {
    const slope = Math.tan(0.4)
    const { heights, rest, root } = stand((_, z) => z * slope, yaw)
    heights.forEach((height, i) => expect(Math.abs(height - rest[i]!)).toBeLessThan(0.055))
    expect(root).toBeLessThanOrEqual(0)
    expect(root).toBeGreaterThan(-GROUND_FIT.maxDrop - 0.001)
  })

  it('平らな地面では、姿勢を変えない', () => {
    const { heights, rest, root } = stand(() => 0, 0.3)
    heights.forEach((height, i) => expect(height).toBeCloseTo(rest[i]!, 4))
    expect(root).toBe(0)
  })

  it('崖の縁では、足を下まで伸ばさない', () => {
    const { root } = stand((x) => (x > 0 ? 0 : -3), 0)
    expect(root).toBeGreaterThan(-0.01)
  })
})

describe('音の一覧', () => {
  it('調整値に書いた音が、すべて束の中にある', () => {
    const { walkers, grounds, wear } = AUDIO.steps
    const names = [
      ...Object.values(walkers).flatMap(({ cue }) => cue ?? []),
      ...Object.values(grounds).flatMap(({ cue, under }) => under ? [cue, under.cue] : [cue]),
      ...Object.keys(wear)
    ]
    for (const name of names) expect(table.cues).toHaveProperty(name)
    for (const name of Object.keys(AUDIO.music.gain)) expect(table.music).toHaveProperty(name)
  })

  it('音の位置が重ならず、順に並んでいる', () => {
    const places = Object.values(table.cues).flat() as [number, number][]
    places.slice(1).forEach(([start], i) => expect(start).toBeGreaterThan(places[i]![0] + places[i]![1]))
  })

  it('一覧にある音のファイルが揃っている', () => {
    const size = (file: string) => statSync(new URL(`../../public/assets/sounds/${file}`, import.meta.url)).size
    for (const file of ['bank.flac', ...[...Object.keys(table.loops), ...Object.keys(table.music)].map((name) => `${name}.mp3`)]) {
      expect(size(file)).toBeGreaterThan(50_000)
    }
  })
})

describe('設定の保存', () => {
  it('保存した設定を読み戻せる', () => {
    const settings = { sensitivity: 1.6, invertY: true, volume: 0.3, music: 0, effects: 0.55, vibration: false, quality: 'low' as const }
    expect(parseSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings)
  })

  it('壊れた値や知らない値は、その項目だけを既定に戻す', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('x')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ volume: 9, music: 'loud', effects: null, sensitivity: 0, invertY: 1, quality: 'ultra' })).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({ volume: 0.2, quality: 'ultra' })).toEqual({ ...DEFAULT_SETTINGS, volume: 0.2 })
  })
})
