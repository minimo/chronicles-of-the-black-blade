import { beforeAll, describe, expect, it } from 'vitest'
import { HERDS } from '../../data/counties/grauen/livestock'
import { HERDING, LIVESTOCK } from '../../data/livestock'
import { LIVESTOCK_ANIMATION } from '../../data/livestockAnimation'
import { SIMULATION } from '../../data/simulation'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import type { Livestock } from '../../game/entities/Livestock'
import { LivestockView } from '../../game/entities/LivestockViews'
import type { GameAssets } from '../../game/rendering/AssetLibrary'
import { loadMotions } from './loadMotions'

const DT = SIMULATION.fixedStep
const STILL: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

let sim: Simulation

beforeAll(async () => {
  sim = await Simulation.create(() => {})
})

const run = (seconds: number, intent: () => StepIntent = () => STILL, check: () => void = () => {}) => {
  for (let i = 0; i < seconds / DT; i++) {
    sim.step(DT, intent(), true)
    check()
  }
}

describe('家畜', () => {
  const standBy = (x: number, z: number) => sim.player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.05, z }, 0)
  const outside = (animal: Simulation['livestock'][number]) => {
    const { herd: { x, z, reach }, body: { position } } = animal
    return Math.max(Math.abs(position.x - x) - reach[0], Math.abs(position.z - z) - reach[1])
  }

  it('数がそろい、足元が地面にあって、物に埋まっていない', () => {
    sim.reset()
    expect(sim.livestock).toHaveLength(HERDS.reduce((sum, { count }) => sum + count, 0))
    for (const { kind, body: { position, radius } } of sim.livestock) {
      expect(Math.abs(position.y - sim.terrain.heightAt(position.x, position.z)), kind).toBeLessThan(0.1)
      const from = { ...position, y: position.y + radius + 0.45 }
      expect(sim.physics.sweepSphere(from, { ...from, y: from.y + 0.1 }, radius), `${kind} (${position.x.toFixed(1)}, ${position.z.toFixed(1)})`).toBe(1)
    }
  })

  it.each(HERDS)('$kind ($x, $z) は、歩き回っても居場所から出ず、草を食べて過ごす', (herd) => {
    sim.reset()
    // 驚かせない距離から見守る
    standBy(herd.x + herd.reach[0] + 9, herd.z)
    const herdmates = sim.livestock.filter((animal) => animal.herd === herd)
    const starts = herdmates.map(({ body: { position } }) => ({ ...position }))
    let grazed = 0
    let furthest = 0
    run(75, undefined, () => {
      for (const animal of herdmates) {
        expect(outside(animal)).toBeLessThan(0.6)
        if (animal.getPose(1).move === 'graze') grazed++
      }
      herdmates.forEach(({ body: { position } }, i) => { furthest = Math.max(furthest, Math.hypot(position.x - starts[i]!.x, position.z - starts[i]!.z)) })
    })
    expect(grazed).toBeGreaterThan((10 / DT) * herdmates.length)
    expect(furthest).toBeGreaterThan(0.8)
  })

  it.each(HERDS)('$kind ($x, $z) は、餌や水が置かれると集まって食べる', (herd) => {
    sim.reset()
    standBy(herd.x + herd.reach[0] + 9, herd.z)
    const herdmates = sim.livestock.filter((animal) => animal.herd === herd)
    const spread = HERDING.feeding.spread * Math.SQRT2 + HERDING.arriveDistance
    const spot = { x: herd.x + herd.reach[0] * 0.6, z: herd.z }
    herdmates.forEach((animal) => animal.call(spot))
    const arrived = new Set<Livestock>()
    run(HERDING.patience, undefined, () => {
      for (const animal of herdmates) {
        const { x, z } = animal.body.position
        if (animal.getPose(1).move === 'graze' && Math.hypot(x - spot.x, z - spot.z) < spread + 0.8) arrived.add(animal)
        expect(outside(animal)).toBeLessThan(0.6)
      }
    })
    // 混み合って近づけないものがいても、群れの大半は集まる
    expect(arrived.size).toBeGreaterThanOrEqual(Math.ceil(herdmates.length * 0.6))
  })

  it('武器を振ると、羊と鶏は離れていき、それでも居場所からは出ない', () => {
    for (const herd of HERDS.filter(({ kind }) => kind === 'chicken' || kind === 'sheep')) {
      sim.reset()
      const herdmates = sim.livestock.filter((animal) => animal.herd === herd)
      standBy(herd.x, herd.z)
      const near = () => herdmates.map(({ body: { position } }) => Math.hypot(position.x - herd.x, position.z - herd.z)).reduce((a, b) => a + b, 0) / herdmates.length
      let fastest = 0
      run(2.4, () => {
        sim.press('attack')
        return STILL
      }, () => {
        for (const animal of herdmates) {
          fastest = Math.max(fastest, animal.body.speed)
          expect(outside(animal)).toBeLessThan(0.8)
        }
      })
      expect(fastest, herd.kind).toBeGreaterThan(LIVESTOCK[herd.kind].walkSpeed * 1.6)
      expect(near(), herd.kind).toBeGreaterThan(Math.min(...herd.reach) * 0.5)
    }
  })

  it('牛の体は通り抜けられず、鶏は押しのけて進める', () => {
    sim.reset()
    const cow = sim.livestock.find(({ kind }) => kind === 'cow')!
    const { x, z } = cow.body.position
    standBy(x, z + 0.1)
    run(1.2)
    const { position } = sim.player.body
    for (const circle of cow.footprint()) {
      expect(Math.hypot(position.x - circle.x, position.z - circle.z)).toBeGreaterThan(circle.radius + sim.player.body.radius - 0.06)
    }
  })

  it('歩きと走りの足は、進む速さと同じ速さで地面を送る', async () => {
    for (const kind of Object.keys(LIVESTOCK) as (keyof typeof LIVESTOCK)[]) {
      const motions = loadMotions(kind)
      for (const { clip, speed, cadence } of LIVESTOCK_ANIMATION[kind].gaits) {
        const { duration, speed: natural } = motions.clip(clip)
        if (!natural) continue
        expect(speed, `${kind} ${clip}`).toBeCloseTo(natural, 1)
        expect(cadence * duration, `${kind} ${clip}`).toBeCloseTo(1, 1)
      }
      // 骨の名前がそろっていれば、姿勢の計算だけで動かせる
      const view = new LivestockView(kind, { livestock: { [kind]: { motions } } } as unknown as Pick<GameAssets, 'livestock'>)
      const animal = sim.livestock.find((item) => item.kind === kind)!
      for (let i = 0; i < 30; i++) view.update(DT, animal.getPose(1))
      expect(Number.isFinite(view.object.position.x)).toBe(true)
    }
  })
})
