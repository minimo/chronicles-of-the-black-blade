import { beforeAll, describe, expect, it } from 'vitest'
import { HERDS } from '../../data/livestock'
import { PEOPLE, type PersonId } from '../../data/people'
import { ROUTINES, type Stop } from '../../data/routines'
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
  it('全員が仕事場をすべて巡り、餌と水を家畜に届ける', () => {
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
        stops.forEach((stop, i) => { if (activity === stop.pastime && away(position, stop) < 0.5) waiting.get(villager.id)!.delete(i) })
      }
      return [...waiting.values()].every(({ size }) => size === 0)
    })
    for (const [id, left] of waiting) expect([...left], id).toEqual([])
    expect(new Set(place.fed.map(({ herd }) => herd)).size).toBe(HERDS.length)
  })
})
