import { readFileSync } from 'node:fs'
import { BoxGeometry, MeshStandardMaterial, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STACK_LIMITS } from '../../data/items'
import { DROPS, LOOT, type LootPiece } from '../../data/loot'
import { CHESTS, INTERACTION } from '../../data/places'
import { SIMULATION } from '../../data/simulation'
import type { EnemySpawn } from '../../data/world'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { describePlay } from '../../game/core/snapshots'
import type { Enemy } from '../../game/entities/Enemy'
import type { GameAssets } from '../../game/rendering/AssetLibrary'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { DropsView } from '../../game/world/DropsView'
import type { Vec3 } from '../../game/types'
import { walkFrom } from './walkable'

const DT = SIMULATION.fixedStep
const IDLE: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }
/** 物のない草地 */
const FIELD = { x: 0, z: 22 }
let sim: Simulation
let events: CombatEvent[]

async function start (spawns: readonly EnemySpawn[]): Promise<void> {
  events = []
  sim = await Simulation.create((event) => events.push(event), spawns)
}
beforeEach(() => start([{ kind: 'hound', x: 0, z: 160 }]))
afterEach(() => sim.dispose())

function run (seconds: number, intent: Partial<StepIntent> = {}, hidden = true): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT, { ...IDLE, ...intent }, hidden)
}
function place (x: number, z: number, yaw = 0, who: { body: Enemy['body'] } = sim.player): void {
  who.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.03, z }, yaw)
  sim.physics.step()
}
const slay = (foe: Enemy) => foe.receiveHit({ part: 'body', damage: 9999, stagger: 0, heavy: false, direction: { x: 0, y: 0, z: 1 }, knockback: 0 })
/** 主人公から東へ、決めた距離に1つずつ置く */
function lay (pieces: readonly [LootPiece['id'], number][]): void {
  const { x, z } = sim.player.body.position
  for (const [id, distance] of pieces) {
    sim.drops.scatter([{ id, count: id === 'gold' ? 15 : 1 }], { x: x + distance, y: sim.terrain.heightAt(x + distance, z), z }, 0, { from: 0, to: 0 })
  }
  run(DROPS.toss.duration + 0.05)
}
const lying = () => sim.drops.active.map(({ piece }) => piece.id)
const hint = () => describePlay(sim).hint

describe('敵が落とした物', () => {
  it('倒しても荷物には入らず、主人公のいる側の地面に落ち、近づくと名前が出て、押すと拾える', () => {
    const foe = sim.enemies[0]!
    place(FIELD.x, FIELD.z, 0, foe)
    place(FIELD.x, FIELD.z - 5)
    slay(foe)
    expect(sim.adventure.inventory.count('houndPelt')).toBe(0)
    expect(lying()).toContain('houndPelt')
    run(0.2)
    expect(sim.reachable).toBeNull()
    run(1)
    const [drop] = sim.drops.active
    const { position } = drop!
    expect(Math.abs(position.y - sim.terrain.heightAt(position.x, position.z))).toBeLessThan(0.05)
    const away = Math.hypot(position.x - foe.body.position.x, position.z - foe.body.position.z)
    expect(away).toBeGreaterThan(LOOT.hound.scatter.from - 0.05)
    expect(away).toBeLessThan(LOOT.hound.scatter.to + 0.05)
    expect(position.z).toBeLessThan(foe.body.position.z)
    // まだ離れている
    expect(hint()).toBeNull()

    place(position.x, position.z - 1)
    run(0.1)
    expect(hint()).toEqual({ label: '拾う', name: '野犬の毛皮', dodgeFirst: false })
    events.length = 0
    sim.press('interact')
    run(0.1)
    expect(sim.adventure.inventory.count('houndPelt')).toBe(1)
    expect(lying()).not.toContain('houndPelt')
    expect(events.filter(({ type }) => type === 'pickUp')).toEqual([{ type: 'pickUp', position, drop }])
  })

  it('いくつもあれば、体の向きによらず、近い物から1回に1つずつ拾う', () => {
    place(FIELD.x, FIELD.z, -Math.PI / 2)
    lay([['silverClasp', 1.4], ['potion', -0.5], ['gold', 1], ['houndTail', -1.9]])
    const { gold } = sim.adventure.inventory
    const names: (string | undefined)[] = []
    for (let i = 0; i < 4; i++) {
      names.push(hint()?.name)
      sim.press('interact')
      run(0.1)
    }
    expect(names).toEqual(['赤い薬', '金貨', '銀の留め金', undefined])
    expect(sim.adventure.inventory.gold).toBe(gold + 15)
    expect(lying()).toEqual(['houndTail'])
  })

  it('剣を構えたまま、走りながらでも拾える', () => {
    place(FIELD.x, FIELD.z)
    sim.player.press('toggleWeapon')
    run(1)
    lay([['potion', 0.4]])
    run(0.2, { y: 1 })
    const { speed } = sim.player.body
    sim.press('interact')
    run(0.1, { y: 1 })
    expect(lying()).toEqual([])
    expect([sim.player.armed, sim.player.action]).toEqual([true, 'move'])
    expect(sim.player.body.speed).toBeGreaterThanOrEqual(speed)
  })

  it('持ち切れない物は地面に残り、ほかに拾える物があれば、そちらを先に選ぶ', () => {
    const { inventory } = sim.adventure
    place(FIELD.x, FIELD.z)
    inventory.add('potion', STACK_LIMITS.potion)
    lay([['potion', 0.3], ['gold', 1.2]])
    expect(hint()?.name).toBe('金貨')
    sim.press('interact')
    run(0.1)
    expect(hint()?.name).toBe('赤い薬')
    events.length = 0
    sim.press('interact')
    run(0.1)
    expect(lying()).toEqual(['potion'])
    expect(events.map(({ type }) => type)).toEqual(['bagFull'])
    inventory.remove('potion')
    sim.press('interact')
    run(0.1)
    expect([lying(), inventory.count('potion')]).toEqual([[], STACK_LIMITS.potion])
  })

  it('持ち切れない物が足元にあっても、宝箱は開けられる', () => {
    const { x, z, yaw } = CHESTS.camp
    place(x + Math.sin(yaw) * 1.1, z + Math.cos(yaw) * 1.1, yaw + Math.PI)
    sim.adventure.inventory.add('potion', STACK_LIMITS.potion)
    lay([['potion', 0]])
    expect(sim.reachable?.spot.kind).toBe('chest')
  })

  it('コントローラーの回避と同じボタンでも、敵が迫っている間に拾える。荷物に入らない物の上でだけ、回避になる', () => {
    const { inventory } = sim.adventure
    const foe = sim.enemies[0]!
    place(FIELD.x, FIELD.z)
    lay([['potion', 0.3], ['gold', 0.6], ['potion', 0.9]])
    place(FIELD.x, FIELD.z + INTERACTION.wary - 2, Math.PI, foe)
    for (let i = 0; i < 120 && !foe.threatening; i++) run(DT, {}, false)
    expect(foe.threatening).toBe(true)
    for (const [name, left] of [['赤い薬', ['gold', 'potion']], ['金貨', ['potion']]] as const) {
      expect(hint()).toMatchObject({ name, dodgeFirst: false })
      sim.press('interactOrDodge')
      run(DT * 2, {}, false)
      expect([sim.player.action, lying()]).toEqual(['move', left])
    }

    inventory.add('potion', STACK_LIMITS.potion)
    run(DT, {}, false)
    expect(hint()).toMatchObject({ name: '赤い薬', dodgeFirst: true })
    sim.press('interactOrDodge')
    run(DT, {}, false)
    expect([sim.player.action, lying()]).toEqual(['dodge', ['potion']])

    // 敵がいなければ、入らないことを知らせる
    foe.banish()
    run(1.5)
    place(FIELD.x, FIELD.z)
    run(0.1)
    expect(hint()).toMatchObject({ name: '赤い薬', dodgeFirst: false })
    events.length = 0
    sim.press('interactOrDodge')
    run(0.1)
    expect([sim.player.action, events.map(({ type }) => type)]).toEqual(['move', ['bagFull']])
  })

  it('会話の間は、落ちる途中で止まる', () => {
    place(FIELD.x, FIELD.z)
    sim.drops.scatter([{ id: 'potion', count: 1 }], sim.player.body.position, 0, { from: 1, to: 1 })
    run(0.1)
    const [drop] = sim.drops.active
    const before = drop!.positionAt(1)
    for (let i = 0; i < 120; i++) sim.step(DT, IDLE, true, true)
    expect(drop!.positionAt(1)).toEqual(before)
    expect(before.y).toBeGreaterThan(drop!.position.y + 0.3)
  })

  it('焚き火で過ごしても残り、旅をやり直すか記録を読むと消える。たまり過ぎたら古い物から消える', () => {
    place(FIELD.x, FIELD.z)
    lay([['potion', 3]])
    sim.restUntil(20)
    expect(lying()).toEqual(['potion'])
    const save = sim.save('灰の人')
    sim.load(save)
    expect(lying()).toEqual([])
    lay([['potion', 3], ...Array.from({ length: DROPS.limit }, (): ['gold', number] => ['gold', 3])])
    expect(lying()).toHaveLength(DROPS.limit)
    expect(lying()).not.toContain('potion')
    sim.reset()
    expect(lying()).toEqual([])
  })
})

describe('拾った物の見た目', () => {
  const { duration, chest } = DROPS.pull
  /** 形だけを箱に替えて、落とし物を描く */
  function show (): { view: DropsView, draw: (seconds: number) => void, visible: () => Vector3[], scales: () => number[] } {
    const parts = [{ name: 'box', geometry: new BoxGeometry(0.1, 0.1, 0.1), material: new MeshStandardMaterial() }]
    const ids = ['gold', ...Object.values(LOOT).flatMap(({ items }) => items.map(({ id }) => id))]
    const view = new DropsView({ drops: Object.fromEntries(ids.map((id) => [id, parts])) } as unknown as GameAssets, (x, z) => sim.terrain.heightAt(x, z))
    const models = () => view.object.children.filter((child) => child.visible && child.type === 'Group')
    let time = 0
    return {
      view,
      draw: (seconds) => view.update(time += seconds, 1, sim.drops.active, sim.player.body.position),
      visible: () => models().map(({ position }) => position.clone()),
      scales: () => models().map(({ scale }) => scale.x)
    }
  }
  const pick = (view: DropsView) => {
    events.length = 0
    sim.press('interact')
    run(DT)
    events.forEach((event) => view.handle(event))
  }

  it('地面から浮き、走る主人公を追って胸元まで縮みながら吸い込まれ、着くと消える', () => {
    place(FIELD.x, FIELD.z)
    lay([['potion', 1.2]])
    const { view, draw, visible, scales } = show()
    draw(0.1)
    const [start] = visible()
    pick(view)
    expect(lying()).toEqual([])
    const target = () => {
      const { x, y, z } = sim.player.body.position
      return new Vector3(x, y + chest, z)
    }
    const steps = 20
    const track: { away: number, scale: number, height: number }[] = []
    for (let i = 1; i < steps; i++) {
      run(duration / steps, { y: 1, sprint: true })
      draw(duration / steps)
      expect(visible()).toHaveLength(1)
      // 浮き上がる途中で草に隠れないよう、寝かせておく
      expect(view.clearings(sim.drops.active, target())).toHaveLength(1)
      track.push({ away: visible()[0]!.distanceTo(target()), scale: scales()[0]!, height: visible()[0]!.y - start!.y })
    }
    // 拾った所から続けて動き出し、縮むのは浮いた後
    expect(track[0]!.height).toBeLessThan(0.15)
    expect(track[4]!.height).toBeGreaterThan(0.2)
    expect(track[4]!.scale).toBe(1)
    expect(track.at(-1)!.away).toBeLessThan(0.35)
    expect(track.at(-1)!.scale).toBeLessThan(0.15)
    for (let i = 1; i < track.length; i++) expect(track[i]!.scale).toBeLessThanOrEqual(track[i - 1]!.scale)
    draw(duration / steps)
    draw(0.01)
    expect(visible()).toEqual([])
    expect(view.clearings(sim.drops.active, target())).toEqual([])
    view.dispose()
  })

  it('持ち切れない物は吸い込まれず、旅を読み直すと途中の物は残らない', () => {
    place(FIELD.x, FIELD.z)
    sim.adventure.inventory.add('potion', STACK_LIMITS.potion)
    lay([['potion', 0.5]])
    const { view, draw, visible } = show()
    draw(0.1)
    const before = visible()
    pick(view)
    draw(duration / 2)
    expect(visible()).toEqual(before)

    sim.adventure.inventory.remove('potion')
    pick(view)
    draw(duration / 2)
    expect(visible()).toHaveLength(1)
    view.settle()
    draw(0.01)
    expect(visible()).toEqual([])
    view.dispose()
  })
})

describe('落ちる所', () => {
  it('どの敵がどの向きに落としても、歩いて行って拾える', async () => {
    sim.dispose()
    await start(sim.county.enemies)
    const { reached } = walkFrom(sim, sim.county.spawn)
    const reach = INTERACTION.reach.item
    /** 手の届く所に、歩いて行ける升目があるか */
    const near = ({ x, y, z }: Vec3) => {
      for (let nx = Math.ceil(x - reach); nx <= x + reach; nx++) {
        for (let nz = Math.ceil(z - reach); nz <= z + reach; nz++) {
          if (Math.hypot(nx - x, nz - z) < reach && reached(nx, nz) && Math.abs(sim.terrain.heightAt(nx, nz) - y) < 1.2) return true
        }
      }
      return false
    }
    for (const foe of sim.enemies) {
      const { kind, body: { position } } = foe
      for (let k = 0; k < 8; k++) {
        const yaw = (k / 8) * Math.PI * 2
        sim.drops.clear()
        sim.drops.scatter([{ id: 'gold', count: 1 }], position, yaw, LOOT[kind].scatter)
        const place = sim.drops.active[0]!.position
        expect(near(place), `${kind} ${position.x.toFixed(0)},${position.z.toFixed(0)} ${k}`).toBe(true)
      }
    }
  })
})

it('敵が落とす物には、どれも地面に落ちた形がある', () => {
  const file = readFileSync('public/assets/models/drops.glb')
  const { nodes } = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as { nodes: { name: string }[] }
  const names = new Set(nodes.map(({ name }) => name))
  // 剣と盾は、主人公が持つ物の形を使う
  const gear = ['steelSword', 'wardenShield']
  for (const id of ['gold', ...Object.values(LOOT).flatMap(({ items }) => items.map((item) => item.id))]) {
    expect(names.has(id) || gear.includes(id), id).toBe(true)
  }
})
