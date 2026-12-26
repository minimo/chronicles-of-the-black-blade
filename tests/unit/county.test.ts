import { beforeAll, describe, expect, it } from 'vitest'
import { COUNTIES } from '../../data/counties'
import type { County } from '../../data/county'
import { SIMULATION } from '../../data/simulation'
import { WORLD } from '../../data/world'
import { createRandom } from '../../game/core/math'
import { Simulation } from '../../game/core/Simulation'
import { describeJournal } from '../../game/core/snapshots'
import { PhysicsWorld } from '../../game/systems/PhysicsWorld'
import { parseSave } from '../../game/systems/saveData'
import { GroundCover } from '../../game/world/GroundCover'
import { buildWorldColliders } from '../../game/world/worldLayout'
import { createTrialCounty } from './trialCounty'
import { walkFrom } from './walkable'

const DT = SIMULATION.fixedStep

describe.each([300, 760])('1辺 %i m の郡', (size) => {
  const half = size / 2
  let county: County
  let sim: Simulation

  beforeAll(async () => {
    county = createTrialCounty(size)
    sim = await Simulation.create(() => {}, undefined, county)
  })

  it('当たり判定の地面が、端から端まで見た目の地形と一致する', async () => {
    const { terrain, layout } = sim
    const physics = await PhysicsWorld.create(DT)
    // 地面だけを確かめるため、上に載る物は除く
    buildWorldColliders(physics, terrain, { ...layout, blocks: [], trees: [], rocks: [], sites: {}, furnishings: [], masonry: [], rooms: [] })
    physics.step()
    const random = createRandom(3)
    let widest = 0
    for (let i = 0; i < 3000; i++) {
      const [x, z] = [(random() * 2 - 1) * (half - 2), (random() * 2 - 1) * (half - 2)]
      if (county.torches.some((torch) => Math.hypot(torch.x - x, torch.z - z) < 1)) continue
      widest = Math.max(widest, Math.abs(physics.groundHeight(x, z, 150)! - terrain.heightAt(x, z)))
    }
    physics.dispose()
    expect(terrain.segments).toBe(size / WORLD.cell)
    expect(widest).toBeLessThan(0.01)
  })

  it('外周の岩壁が四方をふさぎ、歩いても走っても外へ出られない', () => {
    const { terrain, player } = sim
    const { rim } = terrain
    // 岩壁の手前までは、四方とも歩いて行ける
    const { reached, farthest } = walkFrom(sim, county.spawn)
    expect(farthest).toBeGreaterThan(rim.start - 10)
    expect(farthest).toBeLessThan(rim.start + 18)
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const near = Array.from({ length: half }, (_, i) => i - half / 2).some((along) => reached(x * (rim.start - 12) + z * along, z * (rim.start - 12) + x * along))
      expect(near, `(${x}, ${z})`).toBe(true)
    }
    for (let i = 0; i < 16; i++) {
      const yaw = (i / 16) * Math.PI * 2
      const away = (rim.start - 12) / Math.max(Math.abs(Math.sin(yaw)), Math.abs(Math.cos(yaw)))
      const [x, z] = [Math.sin(yaw) * away, Math.cos(yaw) * away]
      player.body.teleport({ x, y: terrain.heightAt(x, z) + 0.3, z }, yaw)
      for (let step = 0; step < 7 / DT; step++) {
        Object.assign(player, { stamina: 100, health: 100 })
        sim.step(DT, { x: 0, y: 1, sprint: true, guard: false, cameraYaw: yaw }, true)
      }
      const { position } = player.body
      expect(Math.max(Math.abs(position.x), Math.abs(position.z)), `向き ${i}`).toBeLessThan(rim.end)
      expect(position.y, `向き ${i}`).toBeGreaterThan(terrain.heightAt(position.x, position.z) - 0.12)
    }
  })

  it('森と岩は郡の広さに収まり、大岩が岩壁に沿って並ぶ', () => {
    const { layout, terrain: { rim } } = sim
    const edgeOf = ({ x, z }: { x: number, z: number }) => Math.max(Math.abs(x), Math.abs(z))
    expect(layout.trees.length).toBeGreaterThan(60)
    expect(Math.max(...layout.trees.map(edgeOf))).toBeLessThanOrEqual(rim.start)
    const crags = layout.rocks.filter(({ position }) => edgeOf(position) > rim.start + 5)
    expect(Math.max(...crags.map(({ position }) => edgeOf(position)))).toBeLessThan(half)
    // 広さが違っても、岩壁 1m あたりの数は変わらない
    expect(crags.length / (size * 4)).toBeCloseTo(0.115, 2)
  })

  it('地面の塗り分けが、道、集落、岩壁の位置と合い、細かさは広さによらない', () => {
    const cover = new GroundCover(sim.terrain, sim.layout.footprints)
    expect(cover.size / size).toBeCloseTo(1.024, 2)
    expect(cover.layers).toHaveLength(cover.size ** 2 * 4)
    // 道の両端は、岩壁の中へ消える
    for (const [x, z] of county.roads[0]!.slice(1, -1)) expect(cover.groundAt(x, z), `道 (${x}, ${z})`).toBe('dirt')
    const wall = Array.from({ length: 80 }, (_, i) => cover.groundAt((i / 80 - 0.5) * size * 0.8, half - 14))
    expect(wall.filter((ground) => ground === 'stone').length).toBeGreaterThan(50)
  })

  it('遺跡、住人、宝箱、片方の祭壇がなくても進み、手帳にはその郡の地図が載る', () => {
    sim.reset()
    for (let i = 0; i < 2 / DT; i++) sim.step(DT, { x: 0, y: 1, sprint: false, guard: false, cameraYaw: 0 })
    expect(sim.player.alive).toBe(true)
    expect(sim.enemies.map(({ kind }) => kind)).toEqual(['hound', 'wraith'])
    const { chart } = describeJournal(sim, '旅人', 'map')
    expect(chart).toMatchObject({ county: '試しの郡', places: [{ name: '試しの集落' }] })
    expect(chart.extent).toBeGreaterThan(sim.terrain.rim.start)
    expect(chart.extent).toBeLessThan(half)
  })

  it('記録には今いる郡が残り、位置はその郡の広さで確かめられ、同じ郡でだけ再開できる', () => {
    const counties = new Map([...COUNTIES, [county.id, county]])
    const { player, terrain } = sim
    const [x, z] = [county.roads[0]![1]![0], county.roads[0]![1]![1]]
    player.placeAt({ x, y: terrain.heightAt(x, z), z }, 1.2)
    const saved = sim.save('旅人')
    expect(saved.county).toBe('trial')
    const loaded = parseSave(JSON.parse(JSON.stringify(saved)), counties)!
    expect(loaded).toEqual(saved)
    sim.reset()
    sim.load(loaded)
    expect([player.body.position.x, player.body.position.z]).toEqual([x, z])

    const at = (edge: number) => ({ ...saved, position: { x: edge, y: 0, z: 0 } })
    expect(parseSave(at(half - 1), counties)).not.toBeNull()
    expect(parseSave(at(half + 1), counties)).toBeNull()
    // 今はない郡の記録は読まず、別の郡の記録は、同じ座標に立たせずに断る
    expect(parseSave(saved)).toBeNull()
    expect(() => sim.load({ ...saved, county: 'grauen' })).toThrow('ほかの郡')
  })
})

it('升目で割り切れない広さの郡は作れない', async () => {
  await expect(Simulation.create(() => {}, undefined, createTrialCounty(301))).rejects.toThrow('升目')
})
