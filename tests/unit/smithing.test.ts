import { beforeEach, describe, expect, it } from 'vitest'
import { ATTACKS } from '../../data/combat'
import { GRAUEN } from '../../data/counties/grauen'
import { HOUND } from '../../data/hound'
import { ITEMS, SHOPS, STARTING_GEAR, type EquipSlot, type ItemId } from '../../data/items'
import { LOOT } from '../../data/loot'
import { PEOPLE } from '../../data/people'
import { QUESTS } from '../../data/quests'
import { SMITHING, type ForgeStep } from '../../data/smithing'
import { createRandom } from '../../game/core/math'
import { Simulation } from '../../game/core/Simulation'
import { listSlots } from '../../game/core/snapshots'
import { Adventure } from '../../game/systems/Adventure'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { Conversation } from '../../game/systems/conversation'
import { idOf, levelOf, nameOf, nextForge, parsePiece, powerOf, valueOf, type Piece } from '../../game/systems/gear'
import { parseSave, SAVE_VERSION, withEquipment, type SaveData } from '../../game/systems/saveData'
import { commission, pick } from './trade'

let adventure: Adventure
let events: CombatEvent[]

beforeEach(() => {
  events = []
  adventure = new Adventure((event) => events.push(event), createRandom(5), () => ({ x: 0, y: 0, z: 0 }))
})

const limits = Object.entries(SMITHING.limits) as [ItemId, number][]
/** 炭の依頼を果たし、金貨と素材をたっぷり持たせる */
function supply (): void {
  adventure.quests.records.set('charcoal', { stage: 'done', count: 0 })
  adventure.inventory.gold = 5000
  for (const id of ['ironScrap', 'houndPelt', 'houndTail', 'silverClasp', 'wraithAsh', 'beastFang', 'beastHorn'] as const) adventure.inventory.add(id, 20)
}
const record = (): SaveData => ({
  version: SAVE_VERSION, name: '灰の人', hour: 12, county: GRAUEN.id, position: { x: 1, y: 2, z: 3 }, yaw: 0, health: 80, stamina: 60, mana: 40, ...adventure.record()
})
const reread = (value: unknown) => parseSave(JSON.parse(JSON.stringify(value)))

describe('鍛える値', () => {
  it('武具だけに最高の段階があり、そこまでの費用と素材が決まっている。黒の剣は鍛えられない', () => {
    for (const [id, limit] of limits) {
      const slot = ITEMS[id].kind as EquipSlot
      expect(SMITHING.steps[slot].length, id).toBeGreaterThanOrEqual(limit)
      let piece: Piece = id
      while (nextForge(piece)) piece = nextForge(piece)!.piece
      expect([idOf(piece), levelOf(piece), powerOf(piece)]).toEqual([id, limit, ITEMS[id].power! + limit * SMITHING.gain[slot]])
      expect(nameOf(piece)).toBe(`${ITEMS[id].name} +${limit}`)
    }
    expect([nextForge('blackSword'), nextForge('potion')]).toEqual([null, null])
    expect(nameOf('steelSword')).toBe(ITEMS.steelSword.name)
  })

  it('素材は、どれも敵が落とす物で、1つの枠に重ねて持てる数に収まる', () => {
    const dropped = new Set(Object.values(LOOT).flatMap(({ items }) => items.map(({ id }) => id)))
    for (const { id, count } of Object.values(SMITHING.steps).flat().flatMap(({ materials }) => materials)) {
      expect([dropped.has(id), ITEMS[id].kind], id).toEqual([true, 'spoil'])
      expect(count, id).toBeLessThanOrEqual(20)
    }
  })

  it('鍛えると売値は1割ずつ上がるが、払う金貨より少なく、鍛えて売っても得にならない', () => {
    expect((['steelSword', 'steelSword+1', 'steelSword+2', 'steelSword+3'] as const).map(valueOf)).toEqual([80, 88, 96, 104])
    expect((['wardenShield+3', 'mailArmor+3', 'plateArmor+3'] as const).map(valueOf)).toEqual([78, 130, 260])
    for (const [id, limit] of limits) {
      for (let piece: Piece = id, i = 0; i < limit; i++) {
        const { piece: better, step }: { piece: Piece, step: ForgeStep } = nextForge(piece)!
        if (valueOf(piece) === null) expect(valueOf(better), better).toBeNull()
        else expect(valueOf(better)! - valueOf(piece)!, better).toBeLessThan(step.gold)
        piece = better
      }
    }
  })

  it('最も強く鍛えた剣でも、野犬を強攻撃の1回では倒せない', () => {
    const strongest = Math.max(...limits.filter(([id]) => ITEMS[id].kind === 'sword').map(([id, limit]) => powerOf(`${id}+${limit}`)))
    expect(ATTACKS.heavy.damage * strongest / 10).toBeLessThan(HOUND.maxHealth)
  })
})

describe('武具を鍛える', () => {
  it('金貨と素材を渡して1段ずつ鍛え、身に着けたまま強くなる', () => {
    supply()
    const { inventory } = adventure
    const [first] = SMITHING.steps.sword
    const { gold } = inventory
    expect(adventure.forge('ironSword')).toBe('ironSword+1')
    expect([inventory.gold, inventory.count('ironScrap')]).toEqual([gold - first!.gold, 20 - first!.materials[0]!.count])
    expect([inventory.count('ironSword'), inventory.count('ironSword+1'), inventory.equipment.sword, inventory.outfit.sword]).toEqual([0, 1, 'ironSword+1', 'ironSword'])
    expect(inventory.attack).toBe(ITEMS.ironSword.power! + 1)
    expect(events.map(({ type }) => type)).toEqual(['forge'])
    const before = inventory.defense
    adventure.forge('kiteShield')
    adventure.forge('leatherArmor')
    expect(inventory.defense).toBe(before + 3)
    // 最高の段階より先へは鍛えられない
    expect(adventure.forge('ironSword+1')).toBe('ironSword+2')
    expect([adventure.canForge('ironSword+2'), adventure.forge('ironSword+2')]).toEqual([false, null])
  })

  it('炭の依頼を果たすまでは頼めず、金貨か素材が1つでも足りなければ何も減らない', () => {
    supply()
    const { inventory, quests } = adventure
    const refused = () => {
      const before = [inventory.gold, inventory.counts]
      expect(adventure.forge('ironSword')).toBeNull()
      expect([inventory.gold, inventory.counts]).toEqual(before)
    }
    quests.records.set('charcoal', { stage: 'active', count: 0 })
    refused()
    quests.records.set('charcoal', { stage: 'done', count: 0 })
    inventory.gold = SMITHING.steps.sword[0]!.gold - 1
    refused()
    inventory.gold++
    inventory.remove('ironScrap', 19)
    refused()
    inventory.add('ironScrap')
    expect(adventure.forge('ironSword')).toBe('ironSword+1')
    expect([inventory.gold, inventory.count('ironScrap')]).toEqual([0, 0])
    expect(adventure.forge('steelSword')).toBeNull()
  })

  it('同じ武具も、それぞれ別々に鍛え、装備し、手放せる', () => {
    supply()
    const { inventory } = adventure
    inventory.add('steelSword', 3)
    inventory.equip('steelSword')
    // 身に着けている方から鍛える
    adventure.forge('steelSword')
    expect(inventory.equipment.sword).toBe('steelSword+1')
    adventure.forge('steelSword')
    adventure.forge('steelSword+1')
    expect([inventory.equipment.sword, inventory.count('steelSword'), inventory.count('steelSword+1'), inventory.count('steelSword+2')]).toEqual(['steelSword+2', 1, 1, 1])
    const swords = listSlots(inventory).filter(({ id }) => id === 'steelSword')
    expect(swords.map(({ key, piece, equipped }) => [key, piece, equipped])).toEqual([
      ['steelSword', 'steelSword', false], ['steelSword+1', 'steelSword+1', false], ['steelSword+2', 'steelSword+2', true]
    ])
    inventory.equip('steelSword')
    expect(inventory.attack).toBe(ITEMS.steelSword.power)
    // 予備だけを鍛えれば、身に着けている方は変わらない
    inventory.add('steelSword')
    expect([adventure.forge('steelSword', false), inventory.equipment.sword, inventory.count('steelSword+1')]).toEqual(['steelSword+1', 'steelSword', 2])
    expect([adventure.canForge('steelSword', false), adventure.forge('steelSword', false), adventure.forge('steelSword+1', true)]).toEqual([false, null, null])
    inventory.remove('steelSword+1')
    expect([adventure.discard('steelSword'), adventure.discard('steelSword+1'), adventure.sell('steelSword+2', 'merchant')]).toEqual([false, true, true])
    expect([inventory.count('steelSword'), inventory.count('steelSword+1'), inventory.count('steelSword+2')]).toEqual([1, 0, 0])
  })

  it('荷物がいっぱいでも、入れ替わるだけなので鍛えられる', () => {
    supply()
    const { inventory } = adventure
    while (inventory.add('steelSword') > 0) continue
    const { used } = inventory
    expect([adventure.forge('steelSword'), inventory.used]).toEqual(['steelSword+1', used])
  })
})

describe('鍛冶屋との会話', () => {
  it('炭を届ける前は訳を話し、果たすと頼めるようになり、夜は断る', () => {
    const { forge } = PEOPLE.smith
    const early = new Conversation('smith', adventure)
    expect(early.view.options).not.toContain('武具を鍛える')
    pick(early, '武具の打ち直しについて')
    expect([early.view.text, early.view.forge]).toEqual([forge!.wanting, null])
    expect(early.offerForge(0)).toBe(false)

    supply()
    const night = new Conversation('smith', adventure, true)
    pick(night, '武具を鍛える')
    expect([night.view.text, night.view.forge, night.offerForge(0)]).toEqual([forge!.night, null, false])
    expect(new Conversation('merchant', adventure).view.options.some((option) => option.includes('武具'))).toBe(false)
  })

  it('持っている武具が、次の値、費用、素材の数と一緒に1つずつ並ぶ。身に着けている物が先で、黒の剣は出ない', () => {
    supply()
    const { inventory } = adventure
    for (const id of ['blackSword', 'steelSword', 'steelSword'] as const) inventory.add(id)
    inventory.remove('ironScrap', 19)
    const talk = new Conversation('smith', adventure)
    pick(talk, '武具を鍛える')
    const { forge } = talk.view
    expect(forge!.map(({ piece, worn }) => [piece, worn])).toEqual([
      ['ironSword', true], ['kiteShield', true], ['leatherArmor', true], ['steelSword', false], ['steelSword', false]
    ])
    expect(forge![0]).toMatchObject({ power: 10, next: { piece: 'ironSword+1', power: 11, gold: 40, materials: [{ id: 'ironScrap', count: 2, held: 1 }] }, available: false })
    expect(forge![1]!.available).toBe(true)
    expect([commission(talk, 1), commission(talk, 1)]).toEqual(['kiteShield+1', null])
    inventory.add('ironScrap', 5)
    commission(talk, 1)
    expect(talk.view.forge![1]).toMatchObject({ piece: 'kiteShield+2', power: 6, next: null, available: false })
    pick(talk, '戻る')
    expect(talk.view.forge).toBeNull()
    expect(talk.view.options).toContain('武具を鍛える')
  })

  it('同じ武具が複数あれば、選んだ1つだけを鍛え、鍛えた物は同じ行に残る', () => {
    supply()
    const { inventory } = adventure
    inventory.add('steelSword', 3)
    inventory.equip('steelSword')
    const talk = new Conversation('smith', adventure)
    pick(talk, '武具を鍛える')
    const swords = () => talk.view.forge!.filter(({ id }) => id === 'steelSword').map(({ piece, worn }) => [piece, worn])
    const row = talk.view.forge!.findIndex(({ id, worn }) => id === 'steelSword' && !worn)
    expect(swords()).toEqual([['steelSword', true], ['steelSword', false], ['steelSword', false]])
    expect([commission(talk, row), commission(talk, row)]).toEqual(['steelSword+1', 'steelSword+2'])
    expect(swords()).toEqual([['steelSword', true], ['steelSword+2', false], ['steelSword', false]])
    expect([inventory.equipment.sword, inventory.count('steelSword'), inventory.count('steelSword+2')]).toEqual(['steelSword', 2, 1])
    // 身に着けている方の行なら、装備したまま強くなる
    commission(talk, talk.view.forge!.findIndex(({ id, worn }) => id === 'steelSword' && worn))
    expect([inventory.equipment.sword, inventory.count('steelSword')]).toEqual(['steelSword+1', 1])
    expect(commission(talk, 99)).toBeNull()
  })

  it('選んでもすぐには鍛えず、渡す物と上がる値を見せて確かめる。「やめる」と1つ戻る操作では、何も減らない', () => {
    supply()
    const { inventory } = adventure
    const talk = new Conversation('smith', adventure)
    pick(talk, '武具を鍛える')
    const before = [inventory.gold, inventory.counts]
    expect(talk.offerForge(0)).toBe(true)
    expect(talk.view.order).toEqual(talk.view.forge![0])
    expect(talk.view.order).toMatchObject({ piece: 'ironSword', worn: true, power: 10, next: { piece: 'ironSword+1', power: 11, gold: 40 } })
    expect(talk.view.options).toEqual(['鍛える', 'やめる'])
    pick(talk, 'やめる')
    expect([talk.view.order, talk.view.options]).toEqual([null, ['戻る']])
    talk.offerForge(0)
    expect([talk.back(), talk.view.order, talk.view.forge!.length]).toEqual([true, null, 3])
    expect([inventory.gold, inventory.counts, events]).toEqual([...before, []])
    talk.offerForge(0)
    pick(talk, '鍛える')
    expect([talk.view.order, talk.view.options, inventory.equipment.sword]).toEqual([null, ['戻る'], 'ironSword+1'])
    // 素材か金貨が足りなければ、尋ねもしない
    inventory.gold = 0
    expect([talk.offerForge(0), talk.view.order]).toEqual([false, null])
    // 一覧からは、会話を閉じずに、初めの選択肢へ戻る
    expect([talk.back(), talk.view.forge]).toEqual([true, null])
    expect(talk.view.options).toContain('武具を鍛える')
    expect(talk.back()).toBe(false)
  })

  it('しなくても困らない。店の武具は、鍛えていない物だけが並ぶ', () => {
    for (const id of Object.values(SHOPS).flatMap(({ goods }) => goods)) expect(levelOf(id)).toBe(0)
    for (const { goal } of Object.values(QUESTS)) if ('item' in goal) expect(SMITHING.limits[goal.item]).toBeUndefined()
  })
})

describe('売る前の確認', () => {
  const open = () => {
    const talk = new Conversation('merchant', adventure)
    pick(talk, '品物を売る')
    return talk
  }

  it('1つだけの物は、金額を見せて、売るかどうかだけを尋ねる', () => {
    supply()
    const { inventory } = adventure
    inventory.add('steelSword')
    adventure.forge('steelSword')
    const talk = open()
    const { gold } = inventory
    expect(talk.offerSale('steelSword+1')).toBe(true)
    expect(talk.view.sale).toEqual({ id: 'steelSword', piece: 'steelSword+1', amount: 1, most: 1, total: 88, stage: 'confirm' })
    expect(talk.view.options).toEqual(['売る', 'やめる'])
    pick(talk, 'やめる')
    expect([talk.view.sale, talk.view.shop!.side, inventory.count('steelSword+1'), inventory.gold]).toEqual([null, 'sell', 1, gold])
    talk.offerSale('steelSword+1')
    pick(talk, '売る')
    expect([talk.view.sale, talk.view.shop!.side, inventory.count('steelSword+1'), inventory.gold]).toEqual([null, 'sell', 0, gold + 88])
  })

  it('2つ以上あれば、数量を選ぶか全て売るかを選び、どちらも金額を見てから決める', () => {
    const { inventory } = adventure
    inventory.add('houndPelt', 12)
    const { gold } = inventory
    const talk = open()
    talk.offerSale('houndPelt')
    expect([talk.view.sale!.stage, talk.view.options]).toEqual(['way', ['数量を選択して売る', '全て売る', 'やめる']])
    // 数量を決める画面のほかでは、数を変えられない
    expect(talk.setSaleAmount(3)).toBe(false)
    pick(talk, '全て売る')
    expect(talk.view.sale).toMatchObject({ amount: 12, total: 96, stage: 'confirm' })
    pick(talk, 'やめる')
    expect(talk.view.sale!.stage).toBe('way')
    pick(talk, '数量を選択して売る')
    expect(talk.view.sale).toMatchObject({ amount: 1, most: 12, total: 8, stage: 'amount' })
    talk.setSaleAmount(5)
    expect(talk.view.sale).toMatchObject({ amount: 5, total: 40 })
    talk.setSaleAmount(99)
    expect(talk.view.sale!.amount).toBe(12)
    talk.setSaleAmount(-2)
    expect(talk.view.sale!.amount).toBe(1)
    talk.setSaleAmount(5)
    expect(inventory.count('houndPelt')).toBe(12)
    pick(talk, '売る')
    expect([inventory.count('houndPelt'), inventory.gold - gold, talk.view.sale]).toEqual([7, 40, null])
    expect(events.filter(({ type }) => type === 'trade')).toHaveLength(1)
  })

  it('1つ戻る操作は「やめる」や「戻る」と同じで、初めの選択肢でだけ会話を閉じる', () => {
    adventure.inventory.add('houndPelt', 2)
    const talk = open()
    talk.offerSale('houndPelt')
    pick(talk, '全て売る')
    expect([talk.back(), talk.view.sale!.stage]).toEqual([true, 'way'])
    expect([talk.back(), talk.view.sale, talk.view.shop!.side]).toEqual([true, null, 'sell'])
    expect([talk.back(), talk.view.shop]).toEqual([true, null])
    expect(talk.view.options).toEqual(new Conversation('merchant', adventure).view.options)
    expect(talk.back()).toBe(false)
    // 頼み事を聞いた後は、引き受けずに初めの選択肢へ戻る
    const asked = new Conversation(QUESTS.charcoal.giver, adventure)
    pick(asked, '頼み事を聞く')
    expect(asked.view.options).toEqual(['引き受ける', '今はやめておく'])
    expect([asked.back(), asked.view.options.at(-1), adventure.quests.records.size]).toEqual([true, '立ち去る', 0])
    expect(asked.back()).toBe(false)
  })

  it('身に着けている分は数えず、売れない物と、売る画面の外では尋ねない', () => {
    const { inventory } = adventure
    inventory.add('steelSword', 2)
    inventory.equip('steelSword')
    const talk = open()
    talk.offerSale('steelSword')
    expect(talk.view.sale).toMatchObject({ most: 1, stage: 'confirm' })
    pick(talk, '売る')
    expect([talk.offerSale('steelSword'), talk.offerSale('ironSword'), talk.offerSale('potion')]).toEqual([false, false, false])
    pick(talk, '戻る')
    inventory.add('houndPelt')
    expect(talk.offerSale('houndPelt')).toBe(false)
  })
})

describe('記録', () => {
  it('鍛えた段階と、どれを身に着けているかを、読み戻せる', () => {
    supply()
    const { inventory } = adventure
    inventory.add('steelSword', 2)
    inventory.equip('steelSword')
    adventure.forge('steelSword')
    const saved = record()
    expect([saved.items.steelSword, saved.items['steelSword+1'], saved.equipment.sword]).toEqual([1, 1, 'steelSword+1'])
    expect(reread(saved)).toEqual(saved)
    const other = new Adventure(() => {}, createRandom(1), () => ({ x: 0, y: 0, z: 0 }))
    other.restore(reread(saved)!)
    expect([other.inventory.counts, other.inventory.equipment, other.inventory.gold]).toEqual([inventory.counts, inventory.equipment, inventory.gold])
    expect(other.inventory.attack).toBe(ITEMS.steelSword.power! + 1)
    inventory.equip('steelSword')
    expect(withEquipment(saved, inventory.equipment).equipment.sword).toBe('steelSword')
  })

  it('版8までの記録は、どの武具も鍛えていない物として続けられる', () => {
    adventure.inventory.add('steelSword', 2)
    const old = record()
    expect(reread({ ...old, version: 8 })).toEqual(old)
    expect(old.equipment).toEqual(STARTING_GEAR.equipment)
  })

  it('最高を超えた段階は収め、知らない物と、鍛えられない物の段階は読まない', () => {
    expect((['steelSword+9', 'ironSword+3', 'blackSword+1', 'potion+2', 'steelSword+0'] as const).map(parsePiece))
      .toEqual(['steelSword+3', 'ironSword+2', 'blackSword', 'potion', 'steelSword'])
    expect(['excalibur+1', 'steelSword+', 'steelSword+-1', '+1', 'constructor', ''].map(parsePiece)).toEqual([null, null, null, null, null, null])
    const saved = record()
    const loaded = reread({ ...saved, items: { ...saved.items, 'steelSword+3': 1, 'steelSword+7': 2 }, equipment: { ...saved.equipment, sword: 'steelSword+7' } })!
    expect([loaded.items['steelSword+3'], loaded.equipment.sword]).toEqual([3, 'steelSword+3'])
    expect(reread({ ...saved, equipment: { ...saved.equipment, sword: 'ironSword+1' } })).toBeNull()
  })
})

it('端数の出る攻撃力でも、ちょうど体力を削り切れば倒れる', async () => {
  const { light1, light2, light3 } = ATTACKS
  const scale = 1.2
  // 計算の上では、ごくわずかな体力が残る
  expect(HOUND.maxHealth - light1.damage * scale - light2.damage * scale - light3.damage * scale).toBeGreaterThan(0)
  const sim = await Simulation.create(() => {}, [{ kind: 'hound', x: 0, z: 22 }])
  const [hound] = sim.enemies
  for (const { damage } of [light1, light2, light3]) {
    hound!.receiveHit({ part: 'body', damage: damage * scale, stagger: 0, heavy: false, direction: { x: 0, y: 0, z: 1 }, knockback: 0 })
  }
  expect(hound!.alive).toBe(false)
  sim.dispose()
})
