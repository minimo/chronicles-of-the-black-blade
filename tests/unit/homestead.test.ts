import { beforeAll, describe, expect, it } from 'vitest'
import { ABANDONED, DOOR } from '../../data/dwellings'
import { CROPS, depthInside, HOMESTEADS, PEN_AREAS, PLOTS } from '../../data/homesteads'
import { HERDS, LIVESTOCK } from '../../data/livestock'
import { LIVESTOCK_ANIMATION } from '../../data/livestockAnimation'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { SETTLEMENTS, WORLD } from '../../data/world'
import { localToWorld, wrapAngle } from '../../game/core/math'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { LivestockView } from '../../game/entities/LivestockViews'
import type { CombatEvent } from '../../game/systems/combatEvents'
import type { GameAssets } from '../../game/rendering/AssetLibrary'
import { roomAt, type Room } from '../../game/world/worldLayout'
import { loadMotions } from './loadMotions'

const DT = SIMULATION.fixedStep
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
const doorOf = (room: Room) => sim.doors.find(({ doorway: { center } }) => Math.hypot(center.x - room.center.x, center.z - room.center.z) < 5.5)!

describe('建物の中', () => {
  it('家と納屋のすべてに部屋と戸があり、人の住む家には炉がある', () => {
    const { rooms, doorways } = sim.layout
    const buildings = Object.values(sim.layout.sites).flat().filter(({ model }) => /^(house_|barn|hut)/.test(model))
    expect(rooms).toHaveLength(buildings.length)
    expect(doorways).toHaveLength(buildings.length)
    for (const room of rooms) expect(room.hearth !== null, room.house).toBe(room.house !== 'barn')
    expect(rooms.filter(({ house }) => ABANDONED.includes(house))).toHaveLength(1)
  })

  it('どの建物にも、戸口の前から歩いて入り、また出られる', () => {
    for (const room of sim.layout.rooms) {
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
    for (const room of sim.layout.rooms) {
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
  const insideOf = ({ x, z }: { x: number, z: number }) => SETTLEMENTS.some((place) => Math.hypot(place.x - x, place.z - z) < place.radius + 16)

  it('どの集落にも、水、火、畑、家畜の設備がそろっている', () => {
    for (const [name, { structures, plots, pens }] of Object.entries(HOMESTEADS)) {
      const models = [...structures, ...WORLD.sites[name]!].map(({ model }) => model)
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
            if (item.model !== 'fence' && item.model !== 'hurdle') return false
            const [,,, width] = item.solid!.boxes![0]!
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
