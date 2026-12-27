import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DIALOGUE } from '../../data/dialogue'
import { BAG_SLOTS, ITEMS, type ItemId } from '../../data/items'
import { CHESTS } from '../../data/places'
import { QUESTS } from '../../data/quests'
import { SIMULATION } from '../../data/simulation'
import { Simulation } from '../../game/core/Simulation'
import { noticesFor } from '../../game/core/snapshots'
import type { Adventure } from '../../game/systems/Adventure'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { Conversation } from '../../game/systems/conversation'
import { parseSave } from '../../game/systems/saveData'

// 埋まったときの扱いを、枠を減らして確かめる
vi.mock('../../data/items', async (original) => ({ ...await original<typeof import('../../data/items')>(), BAG_SLOTS: 12 }))

const DT = SIMULATION.fixedStep
let sim: Simulation
let adventure: Adventure
let events: CombatEvent[]

beforeEach(async () => {
  events = []
  sim = await Simulation.create((event) => events.push(event), [])
  adventure = sim.adventure
})
afterEach(() => sim.dispose())

describe('荷物の上限', () => {
  /** 指定した物のほかで、空きが free だけ残るまで詰める */
  const fill = (free: number, except: readonly ItemId[]) => {
    const { inventory } = adventure
    for (const id of Object.keys(ITEMS) as ItemId[]) {
      if (inventory.used < BAG_SLOTS - free && inventory.count(id) === 0 && !except.includes(id)) inventory.add(id)
    }
    expect(inventory.used).toBe(BAG_SLOTS - free)
  }

  it('枠が埋まると新しい種類は持てないが、持っている物には重ねられる', () => {
    const { inventory } = adventure
    fill(0, ['bronzeFinger'])
    expect([inventory.hasRoom('bronzeFinger'), inventory.add('bronzeFinger')]).toEqual([false, 0])
    expect(inventory.add('potion')).toBe(1)
    inventory.remove('potion', inventory.count('potion'))
    expect(inventory.add('bronzeFinger')).toBe(1)
  })

  it('同じ武具も1つずつ枠を使い、枠が埋まれば、持っている武具でも拾えず買えない', () => {
    const { inventory } = adventure
    const free = BAG_SLOTS - inventory.used
    expect([inventory.add('steelSword', free + 3), inventory.used]).toEqual([free, BAG_SLOTS])
    inventory.gold = 500
    expect([adventure.pickUp({ id: 'steelSword', count: 1 }), adventure.buy('steelSword', 'smith'), inventory.gold]).toEqual([false, false, 500])
    // 1つ売れば、その枠に別の物が入る
    expect([adventure.sell('steelSword', 'merchant'), inventory.used, adventure.buy('steelSword', 'smith')]).toEqual([true, BAG_SLOTS - 1, true])
    expect(parseSave(sim.save('灰の人'))!.items.steelSword).toBe(free)
  })

  it('入り切らない宝箱は開かずに残り、空ければ開けられる', () => {
    fill(0, ['bronzeFinger', 'plumbBob', 'starPlate'])
    const { gold } = adventure.inventory
    expect(adventure.open('lair')).toBe(false)
    expect([adventure.openedChests.size, adventure.inventory.gold]).toEqual([0, gold])
    expect(events.flatMap(noticesFor)[0]!.text).toContain('荷物がいっぱい')
    // 薬だけの箱は、もう薬を持っているので開く
    expect(adventure.open('camp')).toBe(true)
    adventure.inventory.remove('potion', adventure.inventory.count('potion'))
    expect(adventure.open('lair')).toBe(true)
    expect(adventure.inventory.count('bronzeFinger')).toBe(1)
  })

  it('礼を受け取れない依頼は報告を待つ。届けた物の分の枠は空く', () => {
    const { inventory, quests } = adventure
    inventory.remove('potion', 3)
    inventory.add('woodenBird')
    fill(0, ['potion'])
    quests.records.set('hounds', { stage: 'ready', count: 5 })
    const talk = new Conversation('keeper', adventure)
    talk.choose(talk.view.options.findIndex((option) => option.includes('門の外の野犬')))
    expect(talk.view.text).toBe(DIALOGUE.bagFull)
    expect(quests.stageOf('hounds')).toBe('ready')

    quests.records.set('woodenBird', { stage: 'ready', count: 0 })
    expect(adventure.turnIn('woodenBird')).toBe(true)
    expect([inventory.count('woodenBird'), inventory.count('potion')]).toEqual([0, 3])
    expect(adventure.turnIn('hounds')).toBe(true)
    expect(inventory.count('potion')).toBe(5)
  })

  it('届ける物が入らなければ預かれず、空ければ引き受けられる。渡すときは、その枠が空く', () => {
    const { inventory, quests } = adventure
    fill(0, ['charcoal', 'bronzeShard'])
    const ask = () => {
      const talk = new Conversation('charcoalBurner', adventure)
      for (const label of [QUESTS.charcoal.title, '引き受ける']) talk.choose(talk.view.options.findIndex((option) => option.includes(label)))
      return talk.view.text
    }
    expect([ask(), quests.stageOf('charcoal'), inventory.count('charcoal')]).toEqual([DIALOGUE.noRoom, 'available', 0])
    inventory.remove('kiteShield')
    expect([ask(), quests.stageOf('charcoal'), inventory.used]).toEqual([QUESTS.charcoal.waiting, 'active', BAG_SLOTS])
    expect([adventure.handOver('charcoal'), inventory.count('charcoal'), inventory.used]).toEqual([true, 0, BAG_SLOTS - 1])
  })

  it('枠が埋まっていると、店でも新しい物は買えない', () => {
    fill(0, ['wardenShield'])
    adventure.inventory.gold = 500
    expect(adventure.buy('wardenShield', 'merchant')).toBe(false)
    expect(adventure.inventory.gold).toBe(500)
    expect(adventure.buy('potion', 'merchant')).toBe(true)
  })

  it('枠の上限ができる前の記録は、はみ出した物も失わずに読む', () => {
    const items = Object.fromEntries(Object.keys(ITEMS).map((id) => [id, 1])) as Record<ItemId, number>
    const loaded = parseSave({ ...sim.save('灰の人'), version: 5, items })!
    expect(loaded.items).toEqual(items)
    adventure.restore(loaded)
    expect(adventure.inventory.used).toBeGreaterThan(BAG_SLOTS)
    expect(adventure.inventory.add('potion')).toBe(1)
    adventure.discard('starPlate')
    expect(adventure.inventory.hasRoom('starPlate')).toBe(false)
  })

  it('世界でも、入り切らない宝箱は開いた音を立てずに残り、空けてから触れると開く', () => {
    fill(0, ['bronzeFinger'])
    const { x, z, yaw } = CHESTS.lair
    sim.player.placeAt({ x: x + Math.sin(yaw) * 1.2, y: sim.terrain.heightAt(x, z) + 0.1, z: z + Math.cos(yaw) * 1.2 }, yaw + Math.PI)
    const touch = () => {
      sim.press('interact')
      for (let i = 0; i < 2 / DT; i++) sim.step(DT, { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }, true)
      return [sim.adventure.openedChests.has('lair'), ...['bagFull', 'openChest'].map((type) => events.filter((event) => event.type === type).length)]
    }
    expect(touch()).toEqual([false, 1, 0])
    expect(adventure.discard('steelSword')).toBe(true)
    expect(touch()).toEqual([true, 1, 1])
  })
})
