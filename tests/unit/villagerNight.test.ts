import { beforeAll, describe, expect, it } from 'vitest'
import { PEOPLE, type PersonId } from '../../data/people'
import { ROUTINES } from '../../data/routines'
import { phaseOf } from '../../game/entities/Villager'
import { roomAt } from '../../game/world/worldLayout'
import { createSettlement, type Settlement } from './settlement'

const IDS = Object.keys(PEOPLE) as PersonId[]

let place: Settlement
beforeAll(async () => { place = await createSettlement() })

const startAt = (hour: number) => {
  place.clock.reset(hour)
  place.villagers.forEach((villager) => villager.reset(hour))
}
const activities = () => new Map(place.villagers.map((villager) => [villager.id, villager.getPose(1).activity]))
/** 全員が、自分の家の床の上にいるか */
const everyoneHome = () => {
  for (const { id, body: { position } } of place.villagers) {
    const room = roomAt(place.layout.rooms, { ...position, y: position.y + 0.1 })
    const { x, z } = ROUTINES[id].home
    expect(room && Math.hypot(room.center.x - x, room.center.z - z), id).toBeLessThan(2)
  }
}

describe('住人の夜', () => {
  it('日が暮れると歩いて家へ帰り、食卓に着く。戸は閉まる', () => {
    startAt(17.7)
    const hours = IDS.map((id) => ROUTINES[id].hours)
    place.run(330, () => place.clock.hour > Math.max(...hours.map(({ home }) => home)) && [...activities().values()].every((activity) => activity === 'sit' || activity === 'chat'))
    for (const [id, activity] of activities()) expect(['sit', 'chat'], id).toContain(activity)
    expect(place.clock.hour).toBeLessThan(Math.min(...hours.map(({ bed }) => bed)))
    everyoneHome()
    place.run(4)
    const homes = IDS.map((id) => ROUTINES[id].home)
    const theirs = place.doors.filter(({ doorway: { center } }) => homes.some(({ x, z }) => Math.hypot(center.x - x, center.z - z) < 6))
    expect(theirs.length).toBeGreaterThan(8)
    expect(theirs.every(({ closed }) => closed)).toBe(true)
  })

  it('夜が更けると寝台で眠る', () => {
    startAt(20.8)
    place.run(190, () => [...activities().values()].every((activity) => activity === 'sleep'))
    for (const [id, activity] of activities()) expect(activity, id).toBe('sleep')
    everyoneHome()
  })

  it('朝になると起きて、仕事場へ出ていく', () => {
    startAt(5)
    for (const [id, activity] of activities()) expect(activity, id).toBe('sleep')
    const left = new Set(IDS)
    place.run(260, () => {
      for (const { id, moving, body: { position } } of place.villagers) {
        const [first] = ROUTINES[id].stops
        if (!moving && Math.hypot(position.x - first!.x, position.z - first!.z) < 0.6) left.delete(id)
      }
      return left.size === 0
    })
    expect([...left]).toEqual([])
  })

  it('眠っている住人は、話しかけられると起き上がり、話し終えると床に戻る', () => {
    startAt(1)
    const villager = place.villagers.find(({ id }) => id === 'merchant')!
    const { x, y, z } = villager.body.position
    villager.setTalking(true)
    place.run(1, undefined, { x: x + 1, y, z })
    expect(villager.getPose(1).activity).toBe('talk')
    expect(villager.getPose(1).bedside).toBeNull()
    villager.setTalking(false)
    place.run(8, undefined, { x: x + 3, y, z })
    expect(villager.getPose(1).activity).toBe('sleep')
  })

  it('遠くにいて動かない間も、時刻が移れば居場所が変わる', () => {
    startAt(12)
    for (const hour of [18.9, 23.5, 7]) {
      for (const villager of place.villagers) {
        villager.follow(hour)
        const { activity } = villager.getPose(1)
        const phase = phaseOf(villager.id, hour)
        if (phase === 'night') expect(activity).toBe('sleep')
        else if (phase === 'evening') expect(activity).toBe('sit')
        else expect(['sit', 'sleep']).not.toContain(activity)
      }
    }
  })
})
