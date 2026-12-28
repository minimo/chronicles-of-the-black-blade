import { expect, it } from 'vitest'
import { ITEMS } from '../../data/items'
import { CHESTS } from '../../data/places'
import { QUESTS } from '../../data/quests'
import { SIMULATION } from '../../data/simulation'
import type { PersonId } from '../../data/people'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { Conversation, type Dialogue } from '../../game/systems/conversation'
import { parseSave } from '../../game/systems/saveData'
import { sellAll } from './trade'

const DT = SIMULATION.fixedStep
const IDLE: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

it('依頼、戦い、宝箱、報酬、買い物、装備を経て、強くなって次の旅へ出られる', async () => {
  const hounds = Array.from({ length: 5 }, (_, i) => ({ kind: 'hound' as const, x: 30 + i * 12, z: 96 }))
  let dialogue: Dialogue | null = null
  const sim = await Simulation.create(() => {}, hounds)
  sim.host = { converse: (opened) => { dialogue = opened }, save: () => {} }
  const { player, adventure } = sim
  const { inventory, quests } = adventure

  const run = (seconds: number, hidden = false, intent: Partial<StepIntent> = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT, { ...IDLE, ...intent }, hidden)
  }
  const stand = (x: number, z: number, yaw: number) => {
    player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.03, z }, yaw)
    sim.physics.step()
  }
  /** 正面に立って話しかけ、名前に label を含む項目を順に選ぶ */
  const talk = (id: PersonId, ...labels: string[]): Conversation => {
    const { position, yaw } = sim.villagers.find((villager) => villager.id === id)!.body
    stand(position.x + Math.sin(yaw) * 2.1, position.z + Math.cos(yaw) * 2.1, yaw + Math.PI)
    dialogue = null
    sim.press('interact')
    run(0.5, true)
    expect(dialogue, id).toBeInstanceOf(Conversation)
    const opened = dialogue as unknown as Conversation
    for (const label of labels) {
      const index = opened.view.options.findIndex((option) => option.includes(label))
      expect(index, `${label} / ${opened.view.options.join('、')}`).toBeGreaterThanOrEqual(0)
      opened.choose(index)
    }
    return opened
  }
  const leave = () => sim.endDialogue()
  /** 野犬の一撃で減る体力 */
  const bite = () => {
    player.health = 100
    run(1.5, true)
    player.receiveHit(20, { x: 0, y: 0, z: 0 })
    return 100 - player.health
  }
  const before = bite()
  run(1.5, true)

  talk('keeper', QUESTS.hounds.title, '引き受ける')
  leave()
  expect(quests.records.get('hounds')).toEqual({ stage: 'active', count: 0 })

  for (const hound of sim.enemies) {
    const { x, z } = hound.body.position
    player.health = 100
    stand(x, z - 1.6, 0)
    for (let i = 0; i < 40 && hound.alive; i++) {
      const me = player.body.position
      const foe = hound.body.position
      const cameraYaw = Math.atan2(foe.x - me.x, foe.z - me.z)
      sim.press('attack')
      run(0.25, false, { cameraYaw, y: Math.hypot(foe.x - me.x, foe.z - me.z) > 1.7 ? 1 : 0 })
    }
    expect([hound.alive, player.alive]).toEqual([false, true])
    run(1.5, true)
    for (const { position } of [...sim.drops.active]) {
      stand(position.x, position.z, 0)
      run(0.1, true)
      sim.press('interact')
      run(0.1, true)
    }
    expect(sim.drops.active).toEqual([])
  }
  expect(quests.records.get('hounds')?.stage).toBe('ready')

  const { x, z, yaw } = CHESTS.camp
  stand(x + Math.sin(yaw) * 1.3, z + Math.cos(yaw) * 1.3, yaw + Math.PI)
  if (player.armed) sim.press('toggleWeapon')
  run(1.2, true)
  sim.press('interact')
  run(1.6, true)
  expect(adventure.openedChests.has('camp')).toBe(true)

  talk('keeper', QUESTS.hounds.title)
  leave()
  expect(quests.records.get('hounds')?.stage).toBe('done')
  // 金貨だけでは足りないが、野犬の毛皮を売れば盾が買える
  expect(inventory.count('houndPelt')).toBe(5)
  expect(inventory.gold).toBeLessThan(ITEMS.wardenShield.price!)
  const shop = talk('merchant', '品物を売る')
  for (const { piece } of shop.view.shop!.entries) sellAll(shop, piece)
  expect(inventory.count('houndPelt')).toBe(0)
  leave()

  expect(talk('merchant', '品物を買う').buy('wardenShield')).toBe(true)
  leave()
  expect(inventory.equip('wardenShield')).toBe(true)
  run(0.2, true)
  expect(bite()).toBeLessThan(before)

  // 記録から戻っても強さは残り、敵はまた現れ、次の依頼が待っている
  sim.load(parseSave(JSON.parse(JSON.stringify(sim.save('灰の人'))))!)
  expect(inventory.equipment.shield).toBe('wardenShield')
  expect(sim.enemies.every((enemy) => enemy.alive)).toBe(true)
  expect(talk('keeper').view.options.some((option) => option.includes(QUESTS.ruins.title))).toBe(true)
  sim.dispose()
}, 60_000)
