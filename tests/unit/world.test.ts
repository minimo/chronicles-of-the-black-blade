import { beforeAll, describe, expect, it } from 'vitest'
import { PEOPLE } from '../../data/people'
import { ALTARS, INTERACTION } from '../../data/places'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { SETTLEMENTS, WORLD } from '../../data/world'
import { Simulation } from '../../game/core/Simulation'
import { createRandom } from '../../game/core/math'

const DT = SIMULATION.fixedStep
const PLACES = {
  村: { x: -14, z: 141 }, 村の門: { x: -14, z: 116 }, 遺跡: { x: 0, z: -4 }, 野営地: { x: 97, z: 67 }, 法の祭壇: { x: 134, z: -56 },
  砦: { x: 148, z: -150 }, 混沌の祭壇: { x: -159, z: -62 }, 古戦場: { x: -68, z: -128 }, ねぐら: { x: 20, z: -170 },
  斧置きの集落: { x: -126, z: 98 }, 轍の集落: { x: 184, z: 90 },
  立石の丘: { x: 84, z: -106 }, 西の街道: { x: -130, z: 88 }, 東の街道: { x: 150, z: 82 }
}

let sim: Simulation
/** 1m 間隔の格子で、開始地点から歩いて届いた所 */
let reached: Uint8Array
const SPAN = WORLD.terrain.size
const cell = (x: number, z: number) => Math.round(z + SPAN / 2) * (SPAN + 1) + Math.round(x + SPAN / 2)

beforeAll(async () => {
  sim = await Simulation.create()
  const { capsule, controller } = PLAYER
  const steep = Math.tan(controller.maxClimbAngle)
  reached = new Uint8Array((SPAN + 1) ** 2)
  const heights = new Map<number, number>()
  const start = { x: Math.round(WORLD.spawn.x), z: Math.round(WORLD.spawn.z) }
  const queue = [start]
  reached[cell(start.x, start.z)] = 1
  heights.set(cell(start.x, start.z), sim.terrain.heightAt(start.x, start.z))
  // 主人公と同じ太さの球を膝の高さで滑らせ、通れて、登れる傾きの所だけへ広げる
  for (let head = 0; head < queue.length; head++) {
    const { x, z } = queue[head]!
    const y = heights.get(cell(x, z))!
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx
      const nz = z + dz
      if (Math.abs(nx) > SPAN / 2 - 3 || Math.abs(nz) > SPAN / 2 - 3 || reached[cell(nx, nz)]) continue
      const next = sim.terrain.heightAt(nx, nz)
      if (next - y > steep) continue
      const lift = capsule.radius + 0.5
      if (sim.physics.sweepSphere({ x, y: y + lift, z }, { x: nx, y: next + lift, z: nz }, capsule.radius) < 1) continue
      reached[cell(nx, nz)] = 1
      heights.set(cell(nx, nz), next)
      queue.push({ x: nx, z: nz })
    }
  }
})

const isReached = (x: number, z: number, within = 2) => {
  for (let dx = -within; dx <= within; dx++) {
    for (let dz = -within; dz <= within; dz++) if (reached[cell(x + dx, z + dz)]) return true
  }
  return false
}

describe('世界のつながり', () => {
  it.each(Object.entries(PLACES))('%s まで、開始地点から歩いて行ける', (_, { x, z }) => {
    expect(isReached(x, z)).toBe(true)
  })

  it('すべての敵が、歩いて行ける所にいて、物に埋まっていない', () => {
    for (const { kind, x, z } of WORLD.enemies) {
      expect(isReached(x, z), `${kind} (${x}, ${z})`).toBe(true)
    }
    for (const enemy of sim.enemies) {
      const { position, radius } = enemy.body
      const from = { x: position.x, y: position.y + radius + 0.6, z: position.z }
      expect(sim.physics.sweepSphere(from, { ...from, y: from.y + 0.2 }, radius * 0.9), `${enemy.kind} (${position.x}, ${position.z})`).toBe(1)
    }
  })

  /** 手の届く距離に、歩いて立てる所があるか */
  const isTouchable = (x: number, z: number, reach: number) => {
    const span = Math.ceil(reach)
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const [cx, cz] = [Math.round(x) + dx, Math.round(z) + dz]
        if (reached[cell(cx, cz)] && Math.hypot(cx - x, cz - z) < reach) return true
      }
    }
    return false
  }

  it('宝箱と石板は、正面から手が届く', () => {
    const { chest, tablet } = INTERACTION.reach
    for (const [list, reach] of [[sim.layout.chests, chest], [sim.layout.tablets, tablet]] as const) {
      for (const { model, position: { x, z }, yaw } of list) {
        const front = { x: x + Math.sin(yaw) * reach * 0.6, z: z + Math.cos(yaw) * reach * 0.6 }
        expect(isTouchable(front.x, front.z, 1), `${model} (${x}, ${z})`).toBe(true)
      }
    }
  })

  it('祠の正面に、歩いて行って立てる', () => {
    for (const { position: { x, z }, yaw } of sim.layout.sites.shrines!) {
      expect(isTouchable(x + Math.sin(yaw) * 1.4, z + Math.cos(yaw) * 1.4, 1), `祠 (${x}, ${z})`).toBe(true)
    }
  })

  it('集落の中には木も岩もなく、敵は住人のいる所から離れている', () => {
    for (const { x, z } of WORLD.cleared) {
      const { radius } = SETTLEMENTS.find((place) => place.x === x && place.z === z)!
      const inside = [...sim.layout.trees, ...sim.layout.rocks.map(({ position }) => position)].filter((item) => Math.hypot(item.x - x, item.z - z) < radius)
      expect(inside).toEqual([])
    }
    for (const { x, z, radius } of SETTLEMENTS) {
      for (const spawn of WORLD.enemies) {
        // 見回りで近づいても、集落の縁にいる人に気付かない距離
        expect(Math.hypot(spawn.x - x, spawn.z - z) - radius, `${spawn.kind} (${spawn.x}, ${spawn.z})`).toBeGreaterThan(24)
      }
    }
  })

  it('集落の住人の居場所が、物に埋まっていない', () => {
    for (const { stops, name } of Object.values(PEOPLE)) {
      for (const { x, z } of stops) {
        const from = { x, y: sim.terrain.heightAt(x, z) + 1, z }
        expect(sim.physics.sweepSphere(from, { ...from, y: from.y + 0.2 }, 0.3), `${name} (${x}, ${z})`).toBe(1)
      }
    }
  })

  it('外周の岩壁を越えられない', () => {
    const { start } = WORLD.terrain.rim
    let outside = 0
    for (let i = 0; i < SPAN + 1; i++) {
      for (let j = 0; j < SPAN + 1; j++) {
        const [x, z] = [i - SPAN / 2, j - SPAN / 2]
        if (Math.max(Math.abs(x), Math.abs(z)) > start + 18 && reached[cell(x, z)]) outside++
      }
    }
    expect(outside).toBe(0)
  })
})

describe('世界を走る', () => {
  const run = (seconds: number, yaw: number, onStep: () => void) => {
    for (let i = 0; i < seconds / DT; i++) {
      sim.step(DT, { x: 0, y: 1, sprint: true, guard: false, cameraYaw: yaw }, true)
      onStep()
    }
  }

  it.each(WORLD.roads.lines.map((line, index) => ({ line, index })))('街道 $index を走り抜けられ、途中で物に阻まれない', ({ line }) => {
    const points = line.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < WORLD.terrain.rim.start - 6)
    const [first, ...rest] = points
    const { player } = sim
    player.body.teleport({ x: first![0], y: sim.terrain.heightAt(first![0], first![1]) + 0.05, z: first![1] }, 0)
    for (const [x, z] of rest) {
      const away = () => Math.hypot(x - player.body.position.x, z - player.body.position.z)
      const limit = away() / PLAYER.movement.runSpeed + 6
      for (let time = 0; time < limit && away() > 3; time += 0.25) {
        run(0.25, Math.atan2(x - player.body.position.x, z - player.body.position.z), () => { player.health = 100 })
      }
      expect(away(), `(${x}, ${z}) へ向かう途中 (${player.body.position.x.toFixed(1)}, ${player.body.position.z.toFixed(1)})`).toBeLessThan(3.5)
    }
  })

  it('祭壇の段を上り、手の届く所まで近づける', () => {
    for (const [from, { name, x, z }] of [[PLACES.法の祭壇, ALTARS.law], [PLACES.混沌の祭壇, ALTARS.chaos]] as const) {
      const yaw = Math.atan2(x - from.x, z - from.z)
      sim.player.body.teleport({ x: from.x, y: sim.terrain.heightAt(from.x, from.z) + 0.05, z: from.z }, yaw)
      run(2.4, yaw, () => { sim.player.stamina = 100 })
      expect(sim.reachable?.spot.name, `${sim.player.body.position.x.toFixed(1)}, ${sim.player.body.position.z.toFixed(1)}`).toBe(name)
    }
  })

  it('不規則に走り回っても、地面や物に沈まない', () => {
    const random = createRandom(77)
    let lowest = Infinity
    for (const { x, z } of Object.values(PLACES)) {
      sim.player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.05, z }, 0)
      for (let i = 0; i < 8; i++) {
        run(0.8, random() * Math.PI * 2, () => {
          const { position } = sim.player.body
          lowest = Math.min(lowest, position.y - sim.terrain.heightAt(position.x, position.z))
        })
      }
    }
    expect(lowest).toBeGreaterThan(-0.12)
  })
})
