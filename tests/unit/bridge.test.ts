import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GRAUEN } from '../../data/counties/grauen'
import { QUESTS } from '../../data/counties/grauen/quests'
import { SITES } from '../../data/counties/grauen/sites'
import { DIALOGUE } from '../../data/dialogue'
import { PEOPLE } from '../../data/people'
import type { QuestId } from '../../data/quests'
import { SIMULATION } from '../../data/simulation'
import structureSolids from '../../data/structureSolids.json'
import { Simulation } from '../../game/core/Simulation'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { Conversation } from '../../game/systems/conversation'
import { parseSave } from '../../game/systems/saveData'

const DT = SIMULATION.fixedStep
const BRIDGE = GRAUEN.bridge!
const IDS = Object.keys(QUESTS) as QuestId[]

let sim: Simulation
let events: CombatEvent[]

beforeEach(async () => {
  events = []
  sim = await Simulation.create((event) => events.push(event), [])
})
afterEach(() => sim.dispose())

const finish = (count: number) => {
  for (const id of IDS.slice(0, count)) sim.adventure.quests.records.set(id, { stage: 'done', count: 0 })
}
const stand = (x: number, z: number) => {
  sim.player.placeAt({ x, y: sim.terrain.heightAt(x, z) + 0.05, z }, 0)
  sim.physics.step()
}
const run = (seconds: number, yaw: number | null = null) => {
  for (let i = 0; i < seconds / DT; i++) sim.step(DT, { x: 0, y: yaw === null ? 0 : 1, sprint: true, guard: false, cameraYaw: yaw ?? 0 }, true)
}

describe('嵐で落ちた吊り橋', () => {
  it('郡の依頼を終えるほど修理が進み、最後の段階は、すべての依頼を終えたときに来る', () => {
    expect(BRIDGE.stages.at(-1)!.after).toBe(IDS.length)
    const stages = Array.from({ length: IDS.length + 1 }, (_, count) => {
      finish(count)
      run(DT)
      return sim.adventure.bridgeStage
    })
    expect(stages).toEqual([0, 0, 1, 1, 2, 2, 3])
  })

  it('近くにいる間は姿が変わらず、離れるか、焚き火で過ごすか、続きから始めると変わる', () => {
    const { adventure } = sim
    stand(SITES.wheelRuts.x, SITES.wheelRuts.z)
    finish(BRIDGE.stages[1]!.after)
    run(1)
    expect(adventure.bridgeStage).toBe(0)
    stand(GRAUEN.spawn.x, GRAUEN.spawn.z)
    run(DT)
    expect(adventure.bridgeStage).toBe(1)

    stand(SITES.wheelRuts.x, SITES.wheelRuts.z)
    finish(BRIDGE.stages[2]!.after)
    run(DT)
    expect(adventure.bridgeStage).toBe(1)
    sim.restUntil(6)
    expect(adventure.bridgeStage).toBe(2)

    finish(IDS.length)
    const saved = parseSave(JSON.parse(JSON.stringify(sim.save('灰の人'))))!
    sim.reset()
    expect(adventure.bridgeStage).toBe(0)
    sim.load(saved)
    expect(adventure.bridgeStage).toBe(3)
  })

  it('橋の話は、修理の段階ごとに変わる', () => {
    const tellers = Object.values(PEOPLE).filter(({ bridge }) => bridge)
    expect(tellers.length).toBeGreaterThan(0)
    for (const { name, bridge } of tellers) expect(new Set(bridge).size, name).toBe(BRIDGE.stages.length)
    const heard = BRIDGE.stages.map((_, stage) => {
      sim.adventure.bridgeStage = stage
      const talk = new Conversation('wheelwright', sim.adventure)
      talk.choose(talk.view.options.indexOf(DIALOGUE.bridge))
      return talk.view.text
    })
    expect(heard).toEqual(PEOPLE.wheelwright.bridge)
  })

  it('どの段階の姿も、同じ当たり判定を持つ', () => {
    const solids = BRIDGE.stages.map(({ model }) => (structureSolids as Record<string, unknown>)[model])
    expect(solids[0]).toBeDefined()
    for (const solid of solids) expect(solid).toEqual(solids[0])
  })

  it('谷の中と切り通しには木がなく、橋の上は空いている', () => {
    const { trees, rocks } = sim.layout
    expect(trees.filter(({ x, z }) => Math.min(sim.terrain.distanceToGorge(x, z), sim.terrain.distanceToCutting(x, z)) < 0)).toEqual([])
    const over = rocks.filter(({ points }) => {
      for (let i = 0; i < points.length; i += 3) {
        if (Math.hypot(points[i]! - BRIDGE.x, points[i + 2]! - BRIDGE.z) < 9 && points[i + 1]! > BRIDGE.y - 2) return true
      }
      return false
    })
    expect(over.map(({ model, position }) => [model, position])).toEqual([])
  })

  it('手前の岸へは歩いて行けるが、どこから走っても向こう岸へは渡れず、谷へ落ちれば倒れる', () => {
    const { player } = sim
    const falls: boolean[] = []
    for (const [x, z] of [[212, 74.6], [214, 70], [214, 79], [213, 90], [217, 104], [216, 58]] as const) {
      for (const turn of [-0.5, -0.2, 0, 0.2, 0.5]) {
        player.recover()
        stand(x, z)
        expect(player.alive).toBe(true)
        events.length = 0
        run(5, Math.PI / 2 + turn)
        const { position } = player.body
        const crossed = sim.terrain.distanceToGorge(position.x, position.z) > 0 && position.x > 224
        expect(crossed, `(${x}, ${z}) から ${turn} の向き: (${position.x.toFixed(1)}, ${position.y.toFixed(1)}, ${position.z.toFixed(1)})`).toBe(false)
        const fell = position.y < BRIDGE.y - 9
        expect([player.alive, events.filter(({ type }) => type === 'death').length], `(${x}, ${z}) から ${turn}`).toEqual([!fell, fell ? 1 : 0])
        falls.push(fell)
      }
    }
    expect(falls).toContain(true)
  })
})
