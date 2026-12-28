import { expect, it } from 'vitest'
import { BALANCE } from '../../data/balance'
import { BEAST } from '../../data/beast'
import { PLAYER_COMBAT } from '../../data/combat'
import { ITEMS, type ItemId } from '../../data/items'
import type { PersonId } from '../../data/people'
import { CHESTS, INSCRIPTIONS } from '../../data/places'
import { QUEST_ORDER, QUESTS, type QuestId } from '../../data/quests'
import { SIMULATION } from '../../data/simulation'
import type { EnemyKind } from '../../data/world'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { describeJournal, describePlay } from '../../game/core/snapshots'
import type { Enemy } from '../../game/entities/Enemy'
import { Conversation, Epilogue, type Dialogue } from '../../game/systems/conversation'
import { commission, sellAll } from './trade'

const DT = SIMULATION.fixedStep
const IDLE: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

/** 移動だけを省き、戦い、会話、買い物、調べ物は実際の配置と操作で行う */
it('すべての依頼を実際の配置で果たし、報酬で装備を整えて、結びまでたどり着ける', async () => {
  let dialogue: Dialogue | null = null
  const sim = await Simulation.create(() => {})
  sim.host = { converse: (opened) => { dialogue = opened }, save: () => {} }
  const { player, adventure } = sim
  const { inventory, quests } = adventure
  const stage = (id: QuestId) => quests.records.get(id)?.stage

  const run = (seconds: number, hidden = false, intent: Partial<StepIntent> = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT, { ...IDLE, ...intent }, hidden)
  }
  const stand = (x: number, z: number, yaw: number) => {
    player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.03, z }, yaw)
    sim.physics.step()
  }
  /** 振り終わるのを待ってから剣を納め、動けるようになるまで進める */
  const sheathe = () => {
    const ready = () => player.getPose(1).action === 'move'
    for (let i = 0; i < 5 / DT && (player.armed || !ready()); i++) {
      if (player.armed && ready()) sim.press('toggleWeapon')
      sim.step(DT, IDLE, true)
    }
    run(0.2, true)
    expect([player.armed, ready()]).toEqual([false, true])
  }
  const touch = ({ x, z, yaw }: { x: number, z: number, yaw: number }) => {
    stand(x + Math.sin(yaw) * 1.3, z + Math.cos(yaw) * 1.3, yaw + Math.PI)
    sheathe()
    sim.press('interact')
    run(1.8, true)
  }
  const talk = (id: PersonId, ...labels: string[]): Conversation => {
    // 住人は歩き回るため、剣を納めてから近づく
    sheathe()
    const { position, yaw } = sim.villagers.find((villager) => villager.id === id)!.body
    stand(position.x + Math.sin(yaw) * 2.1, position.z + Math.cos(yaw) * 2.1, yaw + Math.PI)
    dialogue = null
    sim.press('interact')
    run(0.5, true)
    expect(dialogue, id).toBeInstanceOf(Conversation)
    const opened = dialogue as unknown as Conversation
    for (const label of labels) opened.choose(opened.view.options.findIndex((option) => option.includes(label)))
    sim.endDialogue()
    return opened
  }
  const accept = (id: QuestId) => {
    talk(QUESTS[id].giver, QUESTS[id].title, '引き受ける')
    expect(stage(id), id).toBeDefined()
  }
  const report = (id: QuestId) => {
    expect(stage(id), id).toBe('ready')
    const talked = talk(QUESTS[id].giver, QUESTS[id].title)
    expect(stage(id), id).toBe('done')
    return talked
  }
  /** 店で買って身に着ける。敵が落とした物を拾っていれば、買わずに済ませる */
  const buy = (person: PersonId, id: ItemId) => {
    if (inventory.count(id) === 0) expect(talk(person, '品物').buy(id), `${id} 金貨${inventory.gold}`).toBe(true)
    expect(inventory.equip(id)).toBe(true)
  }

  /** 倒した敵の戦利品を、すべて商人に売る。拾った剣と盾は、この後で使うので残す */
  const sellSpoils = () => {
    const talked = talk('merchant', '品物を売る')
    const spoils = () => talked.view.shop!.entries.filter(({ id }) => ITEMS[id].kind === 'spoil')
    for (const { piece } of spoils()) sellAll(talked, piece)
    expect(spoils()).toEqual([])
  }

  const distance = ({ body }: Enemy) => Math.hypot(body.position.x - player.body.position.x, body.position.z - player.body.position.z)
  /** 近くの敵と戦う。見て避け、減れば薬を飲む。体力は戦いの前にだけ、祠で祈ったものとして戻す */
  const defeat = (target: Enemy) => {
    player.recover()
    const { position, yaw } = target.body
    const gap = target.kind === 'beast' ? 11 : 6
    stand(position.x + Math.sin(yaw) * gap, position.z + Math.cos(yaw) * gap, yaw + Math.PI)
    if (!player.armed) sim.press('toggleWeapon')
    let evaded = false
    for (let i = 0; i < 180 / DT && target.alive && player.alive; i++) {
      const foe = sim.enemies.filter(({ alive, present }) => alive && present).sort((a, b) => distance(a) - distance(b))[0]!
      const { state, stateTime } = foe.getPose(1)
      const { x, z } = foe.body.position
      const cameraYaw = Math.atan2(x - player.body.position.x, z - player.body.position.z)
      const danger = (state === 'attack' && stateTime > 0.45 && stateTime < 0.95) || (state === 'charge' && distance(foe) < 5)
      if (danger && !evaded) sim.press('dodge')
      evaded = danger
      const reach = foe.kind === 'beast' ? BEAST.walk.stopDistance + 0.4 : 1.9
      if (!danger && player.health < 45 && i % 20 === 0) sim.press('potion')
      else if (!danger && distance(foe) < reach && i % 14 === 0) sim.press('attack')
      sim.step(DT, { ...IDLE, cameraYaw, x: danger ? 1 : 0, y: !danger && distance(foe) > reach ? 1 : 0 })
    }
    expect([target.kind, target.alive, player.alive]).toEqual([target.kind, false, true])
    run(0.5, true)
  }
  /** 地面に落ちている物を、そばに立ってすべて拾う。上限まで持っている薬は、残す */
  const gather = () => {
    expect(sim.drops.active.length).toBeGreaterThan(0)
    // 剣を振り終えるのを待つ
    run(1.5, true)
    for (const drop of [...sim.drops.active]) {
      if (!adventure.hasRoomFor(drop.piece)) continue
      stand(drop.position.x, drop.position.z, 0)
      // 近くに重なって落ちた物は、先に拾っていることがある
      for (let i = 0; i < 3 && sim.drops.active.includes(drop); i++) {
        run(0.1, true)
        sim.press('interact')
        run(0.1, true)
      }
      expect(sim.drops.active, drop.piece.id).not.toContain(drop)
    }
  }
  const hunt = (id: QuestId, kind: EnemyKind) => {
    for (const enemy of sim.enemies) if (enemy.kind === kind && enemy.present && enemy.alive && stage(id) !== 'ready') defeat(enemy)
    gather()
  }
  const marks = () => describeJournal(sim, '灰の人', 'map').marks.map(({ label }) => label)

  accept('hounds')
  hunt('hounds', 'hound')
  report('hounds')
  accept('woodenBird')
  touch(CHESTS.hunter)
  report('woodenBird')
  // 届け物は、相手のいる所が地図に出る
  accept('charcoal')
  expect(marks()).toEqual(['ドゥランに届け物'])
  talk('smith', '斧置きの炭')
  expect(stage('charcoal')).toBe('done')
  // 頼めるようになった鍛冶屋に、集めた毛皮で盾を鍛えてもらう
  const bench = talk('smith', '武具を鍛える')
  expect(commission(bench, bench.view.forge!.findIndex(({ piece }) => piece === 'kiteShield')), `毛皮${inventory.count('houndPelt')} 金貨${inventory.gold}`).toBe('kiteShield+1')
  expect(inventory.equipment.shield).toBe('kiteShield+1')
  accept('marauders')
  hunt('marauders', 'marauder')
  report('marauders')
  sellSpoils()
  buy('smith', 'steelSword')
  accept('ruins')
  for (const tablet of Object.values(INSCRIPTIONS)) {
    touch(tablet)
    sim.endDialogue()
  }
  report('ruins')
  // 野営地の宝箱は、倒した略奪者のすぐそばにある
  touch(CHESTS.camp)
  buy('merchant', 'wardenShield')
  while (inventory.count('potion') < 4) expect(talk('merchant', '品物').buy('potion')).toBe(true)

  accept('bronzeEater')
  hunt('bronzeEater', 'beast')
  expect(report('bronzeEater').concluded).toBe(true)
  expect(QUEST_ORDER.every((id) => stage(id) === 'done')).toBe(true)
  expect(new Epilogue('灰の人', adventure.balance.leaning).view.text.length).toBeGreaterThan(20)
  expect(player.health).toBeLessThanOrEqual(PLAYER_COMBAT.maxHealth)
  sim.dispose()
}, 120_000)

it('神殿跡の宝箱からは王国の長剣が手に入り、均衡は黒の剣を持つまで画面に出ない', async () => {
  const sim = await Simulation.create(() => {}, [])
  const { adventure, player } = sim
  const shown = () => [describePlay(sim).balance, describeJournal(sim, '灰の人', 'items').balance]
  expect(shown()).toEqual([null, null])

  const { x, z, yaw } = CHESTS.hall
  player.body.teleport({ x: x + Math.sin(yaw) * 1.3, y: sim.terrain.heightAt(x, z) + 0.03, z: z + Math.cos(yaw) * 1.3 }, yaw + Math.PI)
  sim.physics.step()
  sim.press('interact')
  for (let i = 0; i < 1.8 / DT; i++) sim.step(DT, IDLE, true)
  expect(adventure.inventory.count('soldierSword')).toBe(1)
  expect(shown()).toEqual([null, null])

  adventure.inventory.add('blackSword')
  expect(shown()).toEqual([0, 0])
  adventure.balance.shift(BALANCE.soulDrain.shift.wraith)
  expect(shown()).toEqual([BALANCE.soulDrain.shift.wraith, BALANCE.soulDrain.shift.wraith])
  // 鞘に納めたままでも、別の剣を佩いても、手に入れた後は出したままにする
  expect(adventure.inventory.equipment.sword).not.toBe('blackSword')
  sim.dispose()
})
