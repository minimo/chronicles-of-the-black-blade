import { describe, expect, it } from 'vitest'
import { SIMULATION } from '../../data/simulation'
import { Simulation } from '../../game/core/Simulation'
import { Duelist, type Matchup } from '../duel/duelist'
import { dodging, lair, meadow } from '../duel/matchups'

/** 1戦の結果は敵の気まぐれで変わるため、続けて何度も戦わせて判断する */
async function fightRepeatedly (matchup: Matchup, trials: number): Promise<{ wins: number, health: number }> {
  const duelist = await Duelist.create(matchup)
  const outcomes = Array.from({ length: trials }, () => duelist.fight())
  duelist.dispose()
  const remaining = outcomes.map(({ won, health }) => won ? health : 0).sort((a, b) => a - b)
  return { wins: outcomes.filter(({ won }) => won).length, health: remaining[Math.floor(trials / 2)]! }
}

// 細かな値は npm run measure:duels で測る。ここでは、戦いが成り立たなくなっていないことだけを確かめる
describe('一連の戦闘', () => {
  it.each([
    ['野犬3匹', meadow('hound', 3, dodging(0.75))],
    ['略奪者3人', meadow('marauder', 3, dodging(0.75))],
    ['亡霊2体', meadow('wraith', 2, dodging(0.75))]
  ])('予備動作を見て避ければ、%sにほぼ勝て、体力にも余裕が残る', async (_, matchup) => {
    const trials = 12
    const { wins, health } = await fightRepeatedly(matchup, trials)
    expect(wins).toBeGreaterThanOrEqual(trials * 0.75)
    expect(health).toBeGreaterThan(30)
  })

  it('攻撃の多くを見切れば、初めの装備でも青銅喰いを倒せる', async () => {
    const { wins } = await fightRepeatedly(lair(dodging(0.7)), 4)
    expect(wins).toBeGreaterThanOrEqual(3)
  })

  it('攻撃を見切らずに斬り続けるだけでは、初めの装備で青銅喰いにほとんど勝てない', async () => {
    const trials = 8
    const { wins } = await fightRepeatedly(lair(dodging(0)), trials)
    expect(wins).toBeLessThanOrEqual(trials / 2)
  })

  it('何もしなければ倒される', async () => {
    const sim = await Simulation.create(() => {}, meadow('hound', 3, dodging(0)).foes)
    sim.player.body.teleport({ x: 0, y: sim.terrain.heightAt(0, 12) + 0.02, z: 12 }, 0)
    for (let i = 0; i < 90 / SIMULATION.fixedStep && sim.player.alive; i++) {
      sim.step(SIMULATION.fixedStep, { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 })
    }
    expect(sim.player.alive).toBe(false)
    sim.dispose()
  })
})
