import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SIMULATION } from '../../data/simulation'
import { Simulation } from '../../game/core/Simulation'
import type { Enemy } from '../../game/entities/Enemy'
import type { PlayerIntent } from '../../game/entities/Player'
import type { CombatEvent } from '../../game/systems/combatEvents'

const DT = SIMULATION.fixedStep
const HOUNDS = [-4, 0, 4].map((x) => ({ kind: 'hound' as const, x, z: 21 }))

let sim: Simulation
let events: CombatEvent[]

beforeEach(async () => {
  events = []
  sim = await Simulation.create((event) => events.push(event), HOUNDS)
})

afterEach(() => sim.dispose())

type Intent = Omit<PlayerIntent, 'assistYaw' | 'findEnemy'>
const IDLE: Intent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

function place (body: { teleport: (p: { x: number, y: number, z: number }, yaw: number) => void }, x: number, z: number, yaw: number): void {
  body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.02, z }, yaw)
  sim.physics.step()
}

/** 抜刀した主人公を開けた場所に立たせる */
function ready (): void {
  place(sim.player.body, 0, 12, 0)
  sim.player.press('toggleWeapon')
  for (let i = 0; i < Math.round(0.6 / DT); i++) sim.step(DT, IDLE, true)
  expect(sim.player.armed).toBe(true)
}

describe('一連の戦闘', () => {
  /** 距離と敵の予備動作だけを見て動く簡単な操作役 */
  function fight (seconds: number, defend: boolean): { won: boolean, seconds: number } {
    let dodged = false
    for (let i = 0; i < seconds / DT; i++) {
      const { player, enemies } = sim
      if (!player.alive) return { won: false, seconds: i * DT }
      if (sim.kills >= 3) return { won: true, seconds: i * DT }
      const me = player.body.position
      const alive = enemies.filter((enemy) => enemy.alive)
      const threat = alive.find((enemy) => enemy.attacking) ??
        alive.sort((a, b) => distance(a) - distance(b))[0]
      if (!threat) {
        sim.step(DT, IDLE)
        continue
      }
      const yaw = Math.atan2(threat.body.position.x - me.x, threat.body.position.z - me.z)
      const { state, stateTime } = threat.getPose(1)
      const winding = state === 'attack' && stateTime > 0.5 && stateTime < 0.95
      if (!winding) dodged = false
      const intent = { ...IDLE, cameraYaw: yaw }
      if (defend && winding && !dodged) {
        player.press('dodge')
        dodged = true
        sim.step(DT, { ...intent, x: 1 })
        continue
      }
      if (distance(threat) < 2 && !(defend && winding)) {
        if (i % 14 === 0) player.press('attack')
        sim.step(DT, intent)
      } else {
        sim.step(DT, { ...intent, y: 1 })
      }
    }
    return { won: false, seconds }
  }
  const distance = (enemy: Enemy) =>
    Math.hypot(enemy.body.position.x - sim.player.body.position.x, enemy.body.position.z - sim.player.body.position.z)

  it('予備動作を見て避ければ、3匹の群れにほぼ勝て、体力にも余裕が残る', () => {
    // 1試合の結果は敵の初期位置のわずかな差で変わるため、位置をずらした多数の試合で判断する
    const trials = 12
    let wins = 0
    const remaining: number[] = []
    for (let trial = 0; trial < trials; trial++) {
      sim.reset()
      ready()
      const x = (trial % 4) * 0.25 - 0.4
      const z = Math.floor(trial / 4) * 0.25 - 0.3
      sim.enemies.forEach((hound, i) => place(hound.body, -4 + i * 4 + x, 21 + z, Math.PI))
      if (fight(90, true).won) wins++
      remaining.push(sim.player.health)
    }
    remaining.sort((a, b) => a - b)
    expect(wins).toBeGreaterThanOrEqual(trials * 0.75)
    expect(remaining[trials / 2]).toBeGreaterThan(30)
  })

  it('何もしなければ倒される', () => {
    ready()
    sim.enemies.forEach((hound, i) => place(hound.body, -4 + i * 4, 21, Math.PI))
    for (let i = 0; i < 60 * 90 && sim.player.alive; i++) sim.step(DT, IDLE)
    expect(sim.player.alive).toBe(false)
    expect(events.at(-1)!.type).toBeDefined()
  })
})
