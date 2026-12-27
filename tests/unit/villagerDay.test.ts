import { Quaternion, Vector3 } from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { HOMESTEADS } from '../../data/counties/grauen/homesteads'
import { HERDS } from '../../data/counties/grauen/livestock'
import { ROUTINES } from '../../data/counties/grauen/routines'
import { PEOPLE, type PersonId } from '../../data/people'
import type { Stop } from '../../data/routines'
import { SIMULATION } from '../../data/simulation'
import { Pose } from '../../game/animation/Pose'
import { Skeleton } from '../../game/animation/Skeleton'
import { loadMotions } from './loadMotions'
import { createSettlement, type Settlement } from './settlement'

const IDS = Object.keys(PEOPLE) as PersonId[]
const away = (a: { x: number, z: number }, b: { x: number, z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const placeOf = ({ x, z }: Stop) => `${x.toFixed(2)},${z.toFixed(2)}`

let place: Settlement
beforeAll(async () => { place = await createSettlement() })

describe('住人の居場所', () => {
  it('物に埋まらずに立てる', () => {
    for (const id of IDS) {
      for (const stop of ROUTINES[id].stops) {
        const nearest = place.finder.nearest(stop)
        expect(nearest, `${id} ${placeOf(stop)}`).not.toBeNull()
        expect(away(place.finder.spotOf(nearest!), stop), `${id} ${placeOf(stop)}`).toBeLessThan(0.3)
      }
    }
  })

  it('井戸のほかでは、別の住人と居場所が重ならない', () => {
    const all = IDS.flatMap((id) => ROUTINES[id].stops.map((stop) => ({ id, stop })))
    for (const a of all) {
      for (const b of all) {
        if (a.id === b.id || (a.stop.pastime === 'draw' && b.stop.pastime === 'draw')) continue
        expect(away(a.stop, b.stop), `${a.id} ${placeOf(a.stop)} と ${b.id} ${placeOf(b.stop)}`).toBeGreaterThan(0.7)
      }
    }
  })

  it('寝台と腰掛けは1人に1つずつある', () => {
    const beds = IDS.map((id) => { const { x, z, bed } = ROUTINES[id].home; return `${x},${z},${bed}` })
    const seats = IDS.map((id) => { const { x, z, seat } = ROUTINES[id].home; return `${x},${z},${seat}` })
    expect(new Set(beds).size).toBe(IDS.length)
    expect(new Set(seats).size).toBe(IDS.length)
  })

  it('家畜には、世話をする住人がいる', () => {
    const tended = new Set(IDS.flatMap((id) => ROUTINES[id].stops.flatMap(({ herd }) => herd ?? [])))
    expect([...tended].sort()).toEqual(HERDS.map(({ id }) => id).sort())
  })

  it('仕事場を巡り、家へ帰るまでの道がすべて通じている', () => {
    for (const id of IDS) {
      const { stops } = ROUTINES[id]
      const { seat, bed } = place.villagers.find((villager) => villager.id === id)!.residence
      const tour = [bed, ...stops, stops[0]!, seat, bed]
      for (let i = 1; i < tour.length; i++) {
        const search = place.finder.search(tour[i - 1]!, tour[i]!)
        while (!search.done) search.advance(5000)
        expect(search.path, `${id} の ${i} 番目`).not.toBeNull()
      }
    }
  })
})

describe('住人の昼', () => {
  it('全員が仕事場をすべて巡り、決めた位置に立って、餌と水を家畜に届ける', () => {
    const { villagers, clock } = place
    place.fed.length = 0
    clock.reset(9)
    villagers.forEach((villager) => villager.reset(clock.hour))
    const waiting = new Map(villagers.map(({ id }) => [id, new Set(ROUTINES[id].stops.keys())]))
    let step = 0
    place.run(300, () => {
      if (step++ % 20 > 0) return
      for (const villager of villagers) {
        const { position, activity } = villager.getPose(1)
        const { stops } = ROUTINES[villager.id]
        // 手前で止まると、手元が桶や薪割り台に届かない
        stops.forEach((stop, i) => { if (activity === stop.pastime && away(position, stop) < 0.06) waiting.get(villager.id)!.delete(i) })
      }
      return [...waiting.values()].every(({ size }) => size === 0)
    })
    for (const [id, left] of waiting) expect([...left], id).toEqual([])
    expect(new Set(place.fed.map(({ herd }) => herd)).size).toBe(HERDS.length)
  })

  it('遠くで立ち止まった間だけ足場の確認を減らし、仕事と会話と帰宅の時刻を保つ', () => {
    const merchant = place.villagers.find(villager => villager.id === 'merchant')!
    const dt = SIMULATION.fixedStep
    merchant.reset(12)
    place.physics.step()
    const { x, y, z } = merchant.body.position
    const move = vi.spyOn(merchant.body, 'move')
    const advance = (distance: number, steps: number) => {
      move.mockClear()
      for (let i = 0; i < steps; i++) {
        merchant.update(dt, 12, { x: x + distance, y, z })
        place.physics.step()
      }
      return move.mock.calls.length
    }
    try {
      expect(advance(10, 60)).toBe(60)
      expect(advance(25, 60)).toBe(20)
      expect(advance(60, 60)).toBe(10)
      expect(merchant.getPose(1).time).toBeCloseTo(180 * dt)
      expect(merchant.body.grounded).toBe(true)
      expect(away(merchant.body.position, { x, z })).toBeLessThan(0.01)
      merchant.setTalking(true)
      expect(advance(60, 20)).toBe(20)
      merchant.setTalking(false)
      merchant.update(dt, merchant.routine.hours.home, { x: x + 60, y, z })
      expect(merchant.phase).toBe('evening')
      expect(merchant.moving).toBe(true)
    } finally {
      move.mockRestore()
    }
  })
})

describe('仕事着の立ち姿', () => {
  it('待機と立ち話では足を腰幅に置き、働くときも膝を左右に張り出さない', () => {
    for (const model of new Set(IDS.map((id) => PEOPLE[id].model))) {
      const motions = loadMotions(model)
      const skeleton = new Skeleton(motions)
      const pose = new Pose(motions.bones.length)
      const at = (bone: string) => skeleton.positions[motions.indexOf(bone)]!
      const outfits = Object.values(PEOPLE).filter((p) => p.model === model && p.outfit)
      const standing = ['idle', 'talk', 'wait', 'lean', ...outfits.map((p) => `idle_${p.outfit}`)]
      const work = ['pick', 'till', 'chop', 'draw', 'pour', 'scatter']
      if (model === 'smith') work.push('work')
      for (const clip of [...standing, ...work, 'walk']) {
        const { duration } = motions.clip(clip)
        const label = `${model} ${clip}`
        for (let frame = 0; frame < 24; frame++) {
          skeleton.update(motions.sample(clip, frame * duration / 24, pose))
          if (standing.includes(clip)) {
            const width = at('LeftFoot').x - at('RightFoot').x
            const hips = at('LeftUpLeg').x - at('RightUpLeg').x
            expect(Math.abs(width - hips), label).toBeLessThan(0.03)
          }
          for (const side of ['Left', 'Right']) {
            const middle = (at(`${side}UpLeg`).x + at(`${side}Foot`).x) / 2
            expect(Math.abs(at(`${side}Leg`).x - middle), label).toBeLessThan(work.includes(clip) ? 0.05 : 0.025)
          }
        }
      }
    }
  })

  it('待機中は重心を動かしても両足が滑らず、手首が滑らかに最初の位置に戻る', () => {
    for (const { model, outfit } of Object.values(PEOPLE)) {
      if (!outfit) continue
      const motions = loadMotions(model)
      const clip = `idle_${outfit}`
      const { duration } = motions.clip(clip)
      const pose = new Pose(motions.bones.length)
      const skeleton = new Skeleton(motions)
      skeleton.update(motions.sample(clip, 0, pose))
      const start = skeleton.positions.map((p) => p.clone())
      const moved = (bone: string) => {
        const i = motions.indexOf(bone)
        return skeleton.positions[i]!.distanceTo(start[i]!)
      }
      let sway = 0
      for (let i = 1; i <= 100; i++) {
        skeleton.update(motions.sample(clip, duration * i / 100 - 1e-6, pose))
        sway = Math.max(sway, moved('Hips'))
        expect(Math.max(moved('LeftFoot'), moved('RightFoot')), outfit).toBeLessThan(0.001)
      }
      expect(sway, outfit).toBeGreaterThan(0.005)
      expect(Math.max(moved('LeftHand'), moved('RightHand')), outfit).toBeLessThan(0.001)
    }
  })
})

describe('仕事の繰り返し', () => {
  it.each(['till', 'chop', 'draw', 'scatter', 'scrub'])('%s の継ぎ目で前腕と手が跳ねない', (clip) => {
    for (const model of new Set(IDS.map((id) => PEOPLE[id].model))) {
      const motions = loadMotions(model)
      const { duration } = motions.clip(clip)
      const pose = new Pose(motions.bones.length)
      const end = new Skeleton(motions)
      const start = new Skeleton(motions)
      // duration ちょうどでは先頭に戻ってしまうので、直前の姿勢と比べる
      end.update(motions.sample(clip, duration - 1e-6, pose))
      start.update(motions.sample(clip, 0, pose))
      for (const bone of ['LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand']) {
        const i = motions.indexOf(bone)
        const label = `${model} ${bone}`
        expect(end.positions[i]!.distanceTo(start.positions[i]!), label).toBeLessThan(0.001)
        expect(end.rotations[i]!.normalize().angleTo(start.rotations[i]!.normalize()), label).toBeLessThan(0.001)
      }
    }
  })
})

describe('洗濯', () => {
  it('桶の縁の内側で、縁に掛けた洗い板の上を両手が往復する', () => {
    const tubs = Object.values(HOMESTEADS).flatMap(({ structures }) => structures).filter(({ model }) => model === 'washtub')
    const washers = IDS.flatMap((id) => ROUTINES[id].stops.filter(({ pastime }) => pastime === 'scrub').map((stop) => ({ id, stop })))
    expect(washers).toHaveLength(tubs.length)
    for (const { id, stop } of washers) {
      const { model, size = 1 } = PEOPLE[id]
      const { x, z, yaw = 0, scale = 1 } = tubs.find((tub) => away(tub, stop) < 2)!
      const motions = loadMotions(model)
      const skeleton = new Skeleton(motions)
      const pose = new Pose(motions.bones.length)
      const { duration } = motions.clip('scrub')
      for (const side of ['Left', 'Right'] as const) {
        const hand = motions.indexOf(`${side}Hand`)
        const ups: number[] = []
        for (let time = 0; time < duration; time += 0.05) {
          skeleton.update(motions.sample('scrub', time, pose))
          // 握った布の中心。桶の中央から見て、front は洗う人のいる側
          const grip = new Vector3(...motions.hands![side].grip).applyQuaternion(skeleton.turnOf(hand, new Quaternion())).add(skeleton.positions[hand]!)
          const { x: dx, y, z: dz } = grip.multiplyScalar(size).applyAxisAngle(new Vector3(0, 1, 0), stop.yaw).add(new Vector3(stop.x - x, 0, stop.z - z)).divideScalar(scale)
          const across = dx * Math.cos(yaw) - dz * Math.sin(yaw)
          const front = dx * Math.sin(yaw) + dz * Math.cos(yaw)
          expect(Math.hypot(across, front), `${id} ${side} 縁の内側`).toBeLessThan(0.38)
          expect(Math.abs(across - 0.06), `${id} ${side} 板の幅`).toBeLessThan(0.18)
          // 板の面は、縁 (front 0.38) で高さ 0.526、奥へ行くほど下がる
          const above = (y - 0.526 + (0.38 - front) * Math.tan(39 * Math.PI / 180)) * Math.cos(39 * Math.PI / 180)
          expect(above, `${id} ${side} 板から`).toBeGreaterThan(0.06)
          expect(above, `${id} ${side} 板から`).toBeLessThan(0.12)
          ups.push(y)
        }
        expect(Math.max(...ups) - Math.min(...ups), `${id} ${side} 往復`).toBeGreaterThan(0.06)
      }
    }
  })
})
