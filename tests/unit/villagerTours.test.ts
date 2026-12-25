import { beforeAll, describe, expect, it } from 'vitest'
import { PEOPLE, VILLAGER, type PersonId } from '../../data/people'
import { SIMULATION } from '../../data/simulation'
import { SETTLEMENTS } from '../../data/world'
import { Simulation } from '../../game/core/Simulation'

const DT = SIMULATION.fixedStep

/** 点から線分までの距離 */
function distanceToLeg (x: number, z: number, a: { x: number, z: number }, b: { x: number, z: number }): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t)
}

/** 集落の中で、住人の通り道から最も離れた点。道をふさぐと、住人は主人公がどくまで待つ */
function outOfTheWay (place: { x: number, z: number, radius: number }, ids: readonly PersonId[]): { x: number, z: number } {
  const legs = ids.flatMap((id) => PEOPLE[id].stops.map((stop, i, stops) => [stop, stops[(i + 1) % stops.length]!] as const))
  const spots = Array.from({ length: 17 * 17 }, (_, i) => ({
    x: place.x + (i % 17 - 8) / 14 * place.radius, z: place.z + (Math.floor(i / 17) - 8) / 14 * place.radius
  })).filter(({ x, z }) => Math.hypot(x - place.x, z - place.z) < place.radius * 0.55)
  const clearance = ({ x, z }: { x: number, z: number }) => Math.min(...legs.map(([a, b]) => distanceToLeg(x, z, a, b)))
  const best = spots.reduce((a, b) => clearance(b) > clearance(a) ? b : a)
  expect(clearance(best)).toBeGreaterThan(VILLAGER.yieldDistance)
  return best
}

describe('住人の巡回', () => {
  let sim: Simulation
  beforeAll(async () => { sim = await Simulation.create() })

  // 遠くの住人は動きを止めているため、集落ごとに中へ立って見届ける
  it.each(SETTLEMENTS)('($x, $z) の集落の住人が、決まった場所をすべて巡れる', (place) => {
    const locals = sim.villagers.filter(({ body: { position } }) => Math.hypot(position.x - place.x, position.z - place.z) < place.radius)
    expect(locals.length).toBeGreaterThan(0)
    const at = outOfTheWay(place, locals.map(({ id }) => id))
    sim.player.body.teleport({ x: at.x, y: sim.terrain.heightAt(at.x, at.z) + 0.05, z: at.z }, 0)
    const waiting = new Map(locals.map(({ id }) => [id, new Set([...PEOPLE[id].stops.keys()].filter((k) => !PEOPLE[id].stops[k]!.through))]))
    for (let i = 0; i < 170 / DT && [...waiting.values()].some(({ size }) => size > 0); i++) {
      sim.step(DT, { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }, true)
      if (i % 30 > 0) continue
      for (const { id, body: { position, speed } } of locals) {
        if (speed > 0.05) continue
        PEOPLE[id].stops.forEach((stop, k) => { if (Math.hypot(position.x - stop.x, position.z - stop.z) < 0.6) waiting.get(id)!.delete(k) })
      }
    }
    for (const [id, left] of waiting) expect([...left], id).toEqual([])
  })
})
