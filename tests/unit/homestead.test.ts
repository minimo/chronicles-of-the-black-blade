import { beforeAll, describe, expect, it } from 'vitest'
import { GRAUEN } from '../../data/counties/grauen'
import { HOMESTEADS } from '../../data/counties/grauen/homesteads'
import { ABANDONED, DOOR } from '../../data/dwellings'
import { CROPS, depthInside, gatherHomesteads } from '../../data/homesteads'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { WORLD } from '../../data/world'
import { localToWorld, wrapAngle } from '../../game/core/math'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { roomAt, type Room } from '../../game/world/worldLayout'

const DT = SIMULATION.fixedStep
const { plots: PLOTS, pens: PEN_AREAS } = gatherHomesteads(HOMESTEADS)
const STILL: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

let sim: Simulation
const events: CombatEvent[] = []

beforeAll(async () => {
  sim = await Simulation.create((event) => events.push(event))
})

const run = (seconds: number, intent: () => StepIntent = () => STILL, check: () => void = () => {}) => {
  for (let i = 0; i < seconds / DT; i++) {
    sim.step(DT, intent(), true)
    check()
  }
}

/** 主人公を点へ向かって歩かせる。届いた距離を返す */
function walkTo (x: number, z: number, seconds: number): number {
  const { body } = sim.player
  const away = () => Math.hypot(x - body.position.x, z - body.position.z)
  for (let i = 0; i < seconds / DT && away() > 0.25; i++) {
    sim.step(DT, { ...STILL, y: 1, cameraYaw: Math.atan2(x - body.position.x, z - body.position.z) }, true)
  }
  return away()
}

/** 部屋の床の座標で表した点 */
const inRoom = (room: Room, side: number, front: number) => localToWorld([side, 0, front], room.center, room.yaw)
/** 戸のある家と納屋。砦の見張り塔は watchtower.test.ts で確かめる */
const homes = () => sim.layout.rooms.filter(({ house }) => house !== 'watchtower')
const doorOf = (room: Room) => sim.doors.find(({ doorway: { center } }) => Math.hypot(center.x - room.center.x, center.z - room.center.z) < 5.5)!

describe('建物の中', () => {
  it('家と納屋のすべてに部屋と戸があり、人の住む家には炉がある', () => {
    const { doorways } = sim.layout
    const rooms = homes()
    const buildings = Object.values(sim.layout.sites).flat().filter(({ model }) => /^(house_|barn|hut)/.test(model))
    expect(rooms).toHaveLength(buildings.length)
    // 囲いの出入口にも編み戸がある
    expect(doorways).toHaveLength(buildings.length + PEN_AREAS.length)
    for (const room of rooms) expect(room.hearth !== null, room.house).toBe(room.house !== 'barn')
    expect(rooms.filter(({ house }) => ABANDONED.includes(house))).toHaveLength(1)
  })

  it('どの建物にも、戸口の前から歩いて入り、また出られる', () => {
    for (const room of homes()) {
      const { x, z } = room.center
      const { doorway: { center } } = doorOf(room)
      // 戸口の正面、外と中
      const front = (Math.sin(room.yaw) * (center.x - x) + Math.cos(room.yaw) * (center.z - z))
      const side = (Math.cos(room.yaw) * (center.x - x) - Math.sin(room.yaw) * (center.z - z))
      const outside = inRoom(room, side, front + 3.4)
      const inside = inRoom(room, side, front - 1.6)
      sim.player.body.teleport({ ...outside, y: sim.terrain.heightAt(outside.x, outside.z) + 0.05 }, wrapAngle(room.yaw + Math.PI))
      run(0.2)
      expect(roomAt(sim.layout.rooms, sim.player.body.position), `${room.house} の外`).toBeNull()
      expect(walkTo(inside.x, inside.z, 6), `${room.house} (${x.toFixed(0)}, ${z.toFixed(0)}) に入る`).toBeLessThan(0.3)
      expect(roomAt(sim.layout.rooms, sim.player.body.position)).toBe(room)
      expect(sim.player.body.position.y - room.center.y, `${room.house} の床の高さ`).toBeGreaterThan(-0.05)
      expect(sim.player.body.position.y - room.center.y).toBeLessThan(0.12)
      expect(walkTo(outside.x, outside.z, 6), `${room.house} から出る`).toBeLessThan(0.3)
      expect(roomAt(sim.layout.rooms, sim.player.body.position)).toBeNull()
    }
  })

  it('壁は通り抜けられない', () => {
    for (const room of homes()) {
      const reach = room.depth / 2
      const inside = inRoom(room, 0, 0.1)
      sim.player.body.teleport({ ...inside, y: room.center.y + 0.05 }, room.yaw)
      const behind = inRoom(room, 0, -reach - 3)
      walkTo(behind.x, behind.z, 3)
      expect(roomAt(sim.layout.rooms, sim.player.body.position), room.house).toBe(room)
    }
  })

  it('戸は近づくと開き、離れると閉じて、人とカメラを遮る', () => {
    const room = sim.layout.rooms.find(({ house }) => house === 'house_a')!
    const door = doorOf(room)
    const { center } = door.doorway
    const away = (distance: number) => ({ x: center.x + Math.sin(room.yaw) * distance, z: center.z + Math.cos(room.yaw) * distance })
    const stand = (distance: number) => {
      const { x, z } = away(distance)
      sim.player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.05, z }, wrapAngle(room.yaw + Math.PI))
    }
    const sweep = () => {
      const [from, to] = [away(1), away(-1)].map(({ x, z }) => ({ x, y: center.y + 1.1, z }))
      return sim.physics.sweepSphere(from!, to!, 0.2)
    }
    stand(6)
    run(2)
    expect(door.closed).toBe(true)
    expect(sweep()).toBeLessThan(1)
    events.length = 0
    stand(1.4)
    run(DOOR.openTime + 0.1)
    expect(door.angleAt(1)).toBeCloseTo(DOOR.angle)
    expect(sweep()).toBe(1)
    stand(6)
    run(DOOR.closeTime + 0.1)
    expect(door.closed).toBe(true)
    expect(sweep()).toBeLessThan(1)
    expect(events.map(({ type }) => type).filter((type) => type.endsWith('Door'))).toEqual(['openDoor', 'closeDoor'])
  })
})

describe('畑と設備', () => {
  const insideOf = ({ x, z }: { x: number, z: number }) => GRAUEN.settlements.some((place) => Math.hypot(place.x - x, place.z - z) < place.radius + 16)

  it('どの集落にも、水、火、畑、家畜の設備がそろっている', () => {
    for (const [name, { structures, plots, pens }] of Object.entries(HOMESTEADS)) {
      const models = [...structures, ...GRAUEN.sites[name]!].map(({ model }) => model)
      for (const needed of ['well', 'washtub', 'clothesline', 'outhouse', 'coop', 'trough']) expect(models, name).toContain(needed)
      expect(models.some((model) => model === 'oven' || model === 'kiln'), name).toBe(true)
      expect(plots.length, name).toBeGreaterThan(0)
      expect(pens.length, name).toBeGreaterThan(0)
      expect([...structures, ...plots, ...pens].every(insideOf), name).toBe(true)
    }
  })

  it('畑は平らで、道や建物と重ならず、木も岩も草もない', () => {
    const { terrain, layout } = sim
    const objects = Object.values(layout.sites).flat().filter(({ model, solid }) => solid && model !== 'scarecrow')
    for (const plot of PLOTS) {
      const name = `${plot.crop} (${plot.x}, ${plot.z})`
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const { x, z } = localToWorld([(plot.width / 4) * i, 0, (plot.depth / 4) * j], { x: plot.x, y: 0, z: plot.z }, plot.yaw)
          expect(terrain.slopeAt(x, z), name).toBeLessThan(0.3)
          expect(terrain.roads.distanceTo(x, z), name).toBeGreaterThan(WORLD.roads.width)
        }
      }
      for (const { model, position } of objects) expect(depthInside(plot, position.x, position.z), `${name} と ${model}`).toBeLessThan(0)
      for (const item of [...layout.trees, ...layout.rocks.map(({ position }) => position)]) expect(depthInside(plot, item.x, item.z), name).toBeLessThan(-1)
      expect(plot.depth).toBeGreaterThan(CROPS[plot.crop].row)
    }
  })

  it('囲いは隙間なく閉じていて、人は通り抜けられない', () => {
    const { capsule } = PLAYER
    for (const pen of PEN_AREAS) {
      // 縁に沿って、外から内へ体を通してみる
      for (let k = 0; k < 160; k++) {
        const side = Math.floor(k / 40)
        const t = ((k % 40) + 0.5) / 40 - 0.5
        const [nx, nz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][side]!
        const x = pen.x + (nx! === 0 ? t * pen.width : (nx! * pen.width) / 2)
        const z = pen.z + (nz! === 0 ? t * pen.depth : (nz! * pen.depth) / 2)
        const blocked = sim.layout.sites[Object.keys(HOMESTEADS).find((name) => HOMESTEADS[name as keyof typeof HOMESTEADS].pens.includes(pen))! + 'Yard']!
          .some((item) => {
            if (item.model !== 'fence' && item.model !== 'pen_gate') return false
            // 編み戸は、柱の間を2枚でふさぐ
            const leaves = sim.layout.doorways.find(({ center }) => Math.hypot(center.x - item.position.x, center.z - item.position.z) < 0.1)?.leaves
            const width = item.model === 'fence' ? item.solid!.boxes![0]![3] : leaves!.reduce((sum, leaf) => sum + leaf.width, 0.4)
            const dx = x - item.position.x
            const dz = z - item.position.z
            const across = Math.abs(dx * Math.cos(item.yaw) - dz * Math.sin(item.yaw))
            const along = Math.abs(dx * Math.sin(item.yaw) + dz * Math.cos(item.yaw))
            return across < width! / 2 + capsule.radius * 0.5 && along < 0.2
          })
        expect(blocked, `囲い (${pen.x}, ${pen.z}) の (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(true)
      }
    }
  })
})
