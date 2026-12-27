import { beforeAll, describe, expect, it } from 'vitest'
import { CAMERA } from '../../data/camera'
import { GRAUEN } from '../../data/counties/grauen'
import { CHESTS } from '../../data/places'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { localToWorld, wrapAngle } from '../../game/core/math'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { FollowCamera } from '../../game/systems/FollowCamera'
import { roomAt, type Room } from '../../game/world/worldLayout'

const DT = SIMULATION.fixedStep
const STILL: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }
/** 階段の中ほどの半径、上がり始めと上がり終わりの角度 (度)。入口の向きを 0 とし、上から見て右へ回る */
const STAIRS = { radius: 4, from: -26, to: -453 }
/** 床から上の床までの高さ (m) */
const HEIGHT = 10.25

let sim: Simulation
let room: Room

beforeAll(async () => {
  sim = await Simulation.create(undefined, [])
  room = sim.layout.rooms.find(({ house }) => house === 'watchtower')!
})

const position = () => sim.player.body.position
const height = () => position().y - room.center.y
/** 塔の中心から見た位置。degrees は入口の向きを 0 とする */
const at = (degrees: number, radius: number, up = 0) => {
  const angle = degrees * Math.PI / 180
  return localToWorld([Math.sin(angle) * radius, up, Math.cos(angle) * radius], room.center, room.yaw)
}
const awayFromAxis = () => Math.hypot(position().x - room.center.x, position().z - room.center.z)

function stand (degrees: number, radius: number, up: number, facing = 0): void {
  sim.player.respawn()
  sim.player.placeAt(at(degrees, radius, up + PLAYER.controller.offset), facing)
  for (let i = 0; i < 12; i++) sim.step(DT, STILL)
}

/** 目標へ向かって歩き、着くか時間が切れるまで続ける。残った水平距離を返す */
function walkTo (goal: { x: number, z: number }, seconds: number, sprint = false, onStep?: () => void): number {
  const left = () => Math.hypot(goal.x - position().x, goal.z - position().z)
  for (let time = 0; time < seconds && left() > 0.25; time += DT) {
    const { x, z } = position()
    sim.step(DT, { ...STILL, y: 1, sprint, cameraYaw: Math.atan2(goal.x - x, goal.z - z) })
    onStep?.()
  }
  return left()
}

/** 階段の上を from から to (度) まで歩く。かかった時間を返す */
function takeStairs (from: number, to: number, sprint = false, onStep?: () => void): number {
  const legs = Math.ceil(Math.abs(to - from) / 12)
  let time = 0
  for (let i = 1; i <= legs; i++) {
    const degrees = from + (to - from) * i / legs
    const left = walkTo(at(degrees, STAIRS.radius), 1.5, sprint, () => { time += DT; onStep?.() })
    expect(left, `${degrees.toFixed(0)}度の所`).toBeLessThan(0.3)
  }
  return time
}

describe('砦の見張り塔', () => {
  it('入口から歩いて入り、螺旋階段で屋上へ出て、また歩いて出られる', () => {
    const outside = at(0, 11)
    sim.player.respawn()
    sim.player.placeAt({ ...outside, y: sim.terrain.heightAt(outside.x, outside.z) + 0.02 }, wrapAngle(room.yaw + Math.PI))
    expect(walkTo(at(0, 3.9), 5)).toBeLessThan(0.3)
    expect(roomAt(sim.layout.rooms, position())).toBe(room)
    expect(height()).toBeCloseTo(PLAYER.controller.offset, 1)

    let lowest = 0
    let highest = 0
    const time = takeStairs(STAIRS.from, STAIRS.to, false, () => {
      highest = Math.max(highest, height())
      lowest = Math.max(lowest, highest - height())
    })
    expect(height()).toBeCloseTo(HEIGHT, 1)
    expect(sim.player.body.grounded).toBe(true)
    expect(roomAt(sim.layout.rooms, position())).toBeNull()
    // 途中でずり落ちず、立ち止まりもしない
    expect(lowest).toBeLessThan(0.25)
    expect(time).toBeLessThan(12)

    expect(walkTo(at(180, 3), 4)).toBeLessThan(0.3)
    expect(height()).toBeCloseTo(HEIGHT, 1)
    expect(walkTo(at(STAIRS.to, STAIRS.radius), 5)).toBeLessThan(0.3)
    takeStairs(STAIRS.to, STAIRS.from)
    expect(height()).toBeLessThan(0.25)
    walkTo(at(0, 3.6), 2)
    expect(walkTo(outside, 5)).toBeLessThan(0.3)
    expect(roomAt(sim.layout.rooms, position())).toBeNull()
  })

  it('屋上の宝箱は床に載っていて、登れば開けられ、真下の床からは届かない', () => {
    const chest = sim.layout.chests.find(({ id }) => id === 'tower')!
    const { x, y, z } = chest.position
    expect(y - room.center.y).toBeCloseTo(HEIGHT, 2)
    // 箱の隣で上から球を落とし、箱と同じ高さの床に当たることを確かめる
    const beside = { x: x + Math.sin(chest.yaw), y: y + 1, z: z + Math.cos(chest.yaw) }
    expect(y + 1 - 1.5 * sim.physics.sweepSphere(beside, { ...beside, y: y - 0.5 }, 0.1) - 0.1).toBeCloseTo(y, 1)

    const toward = wrapAngle(chest.yaw + Math.PI)
    sim.player.respawn()
    sim.player.placeAt({ x: beside.x, y: room.center.y + 0.02, z: beside.z }, toward)
    sim.step(DT, STILL)
    expect(sim.reachable).toBeNull()

    stand(STAIRS.to, STAIRS.radius, HEIGHT)
    expect(walkTo(beside, 5)).toBeLessThan(0.3)
    walkTo(chest.position, 0.3)
    expect(sim.reachable?.spot.kind).toBe('chest')
    const { gold } = sim.adventure.inventory
    sim.press('interact')
    for (let i = 0; i < 120; i++) sim.step(DT, STILL)
    expect(sim.adventure.openedChests.has('tower')).toBe(true)
    expect(sim.adventure.inventory.gold).toBe(gold + CHESTS.tower.gold!)
  })

  it('全力疾走でも、つかえずに上り下りできる', () => {
    stand(-20, STAIRS.radius, 0)
    takeStairs(STAIRS.from, STAIRS.to, true)
    expect(height()).toBeCloseTo(HEIGHT, 1)
    takeStairs(STAIRS.to, STAIRS.from, true)
    expect(height()).toBeLessThan(0.25)
  })

  it('階段の内側の手すりを越えて落ちない', () => {
    for (const step of [8, 20, 33, 47]) {
      const degrees = -(30 + 7.5 * step)
      stand(degrees, STAIRS.radius, HEIGHT / 56 * (step + 1))
      const before = height()
      walkTo(room.center, 1.5)
      expect(awayFromAxis(), `${step}段目`).toBeGreaterThan(3.3)
      expect(height()).toBeGreaterThan(before - 1.5)
    }
  })

  it('壁は入口のほかを通り抜けられず、屋上の胸壁と階段の口の柵は越えられない', () => {
    for (let degrees = 30; degrees < 360; degrees += 30) {
      stand(degrees, 2.6, 0)
      walkTo(at(degrees, 12), 1.5)
      expect(awayFromAxis(), `中から ${degrees}度`).toBeLessThan(4.7)
    }
    for (let degrees = 25; degrees < 340; degrees += 22.5) {
      const outside = at(degrees, 10)
      sim.player.respawn()
      sim.player.placeAt({ ...outside, y: sim.terrain.heightAt(outside.x, outside.z) + 0.02 }, 0)
      walkTo(room.center, 1.5)
      expect(awayFromAxis(), `外から ${degrees}度`).toBeGreaterThan(7)
      stand(degrees, 2.4, HEIGHT)
      walkTo(at(degrees, 12), 2, true)
      expect(height(), `屋上の ${degrees}度`).toBeGreaterThan(HEIGHT - 0.1)
      expect(awayFromAxis()).toBeLessThan(4.9)
    }
  })

  it('階段では、進む方へ向けたカメラが壁に押し込まれず、主人公を映せる', () => {
    const camera = new FollowCamera(sim.physics, (x, z) => sim.terrain.heightAt(x, z))
    let nearest = Infinity
    let total = 0
    let count = 0
    for (let step = 3; step < 54; step += 3) {
      const degrees = -(30 + 7.5 * step)
      const hero = at(degrees, STAIRS.radius, HEIGHT / 56 * (step + 1))
      camera.snapTo(hero, wrapAngle(room.yaw + (degrees - 90) * Math.PI / 180))
      for (let i = 0; i < 90; i++) camera.update(DT, hero, roomAt([room], hero) !== null)
      const distance = camera.distanceTo(hero)
      nearest = Math.min(nearest, distance)
      total += distance
      count++
    }
    expect(nearest).toBeGreaterThan(CAMERA.hideCharacterDistance)
    expect(total / count).toBeGreaterThan(1.6)
  })

  it('略奪者は入口から追って入り、床では戦うが、階段の上へは届かず下で待つ', async () => {
    const swings: number[] = []
    let time = 0
    const { x, z } = at(0, 15)
    const fight = await Simulation.create(({ type }) => { if (type === 'swing') swings.push(time) }, [{ kind: 'marauder', x, z, yaw: wrapAngle(room.yaw + Math.PI) }])
    const foe = fight.enemies[0]!
    const away = () => Math.hypot(foe.body.position.x - room.center.x, foe.body.position.z - room.center.z)
    const wait = (seconds: number) => {
      for (const end = time + seconds; time < end; time += DT) {
        fight.player.health = 100
        fight.step(DT, STILL)
      }
    }
    const front = at(0, 10)
    fight.player.placeAt({ ...front, y: fight.terrain.heightAt(front.x, front.z) + 0.02 }, room.yaw)
    wait(1.5)
    fight.player.placeAt(at(0, 3, 0.02), room.yaw)
    wait(10)
    expect(away()).toBeLessThan(4.7)
    expect(swings.length).toBeGreaterThan(0)
    fight.player.placeAt(at(-30 - 7.5 * 30, STAIRS.radius, HEIGHT / 56 * 31 + 0.02), room.yaw)
    // 振り始めていた剣が終わるのを待つ
    wait(2)
    swings.length = 0
    wait(8)
    expect(swings).toEqual([])
    expect(foe.body.position.y - room.center.y).toBeLessThan(0.3)
    fight.dispose()
  })

  it('入口の前と塔の周りに、道を塞ぐ物を置かない', () => {
    const { trees, rocks, sites, furnishings, chests } = sim.layout
    const path = Array.from({ length: 8 }, (_, i) => at(0, 8.4 + i * 0.6))
    const objects = [...trees, ...rocks.map(({ position }) => position), ...[...Object.values(sites).flat(), ...furnishings, ...chests]
      .filter(({ model }) => model !== 'watchtower' && model !== 'tent').map(({ position }) => position)]
    for (const { x, z } of path) for (const object of objects) expect(Math.hypot(object.x - x, object.z - z)).toBeGreaterThan(1.4)
    expect(GRAUEN.masonry.some(({ model }) => model === 'tower')).toBe(false)
  })
})
