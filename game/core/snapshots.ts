import { PLAYER_COMBAT } from '../../data/combat'
import { COUNTIES } from '../../data/counties'
import { DAY_NOTICES } from '../../data/daylight'
import type { ItemId } from '../../data/items'
import { MAGIC, SPELL_ORDER, SPELLS } from '../../data/magic'
import { INTERACTION } from '../../data/places'
import { PEOPLE, type PersonId } from '../../data/people'
import { QUEST_ORDER, QUESTS, type QuestId } from '../../data/quests'
import type { Player } from '../entities/Player'
import { describeHour, isWithin } from '../systems/Clock'
import type { CombatEvent } from '../systems/combatEvents'
import type { Leaning } from '../systems/CosmicBalance'
import { idOf, isGear, type Piece } from '../systems/gear'
import type { Inventory, ItemCounts } from '../systems/Inventory'
import { needOf } from '../systems/QuestLog'
import type { SaveData, SaveSlot } from '../systems/saveData'
import type { JournalPage, JournalQuest, JournalView, MagicSnapshot, MapMark, Notice, PlaySnapshot, Reward, SaveList, SaveSummary } from '../types'
import { mapExtent } from '../world/mapImage'
import type { SaveStore } from './SaveStore'
import type { Simulation } from './Simulation'

function describeMagic (player: Player): MagicSnapshot | null {
  if (!player.knowsMagic) return null
  return {
    mana: player.mana, maxMana: MAGIC.maxMana, spell: player.spell,
    spells: SPELL_ORDER.map((id) => ({
      id, cooldown: player.cooldownOf(id) / SPELLS[id].cooldown, affordable: player.mana >= player.manaCostOf(id)
    })),
    barrier: player.barrierTime / MAGIC.barrier.duration
  }
}

/** 進行の状態から、操作中の画面に出す分を取り出す */
export function describePlay (simulation: Simulation): PlaySnapshot {
  const { player, adventure, clock, reachable, enemies, kills } = simulation
  const { balance, inventory } = adventure
  const { position, speed, grounded } = player.body
  return {
    hour: clock.hour, time: describeHour(clock.hour), position, speed, grounded,
    health: player.health, maxHealth: PLAYER_COMBAT.maxHealth,
    stamina: player.stamina, maxStamina: PLAYER_COMBAT.maxStamina, exhausted: player.exhausted,
    magic: describeMagic(player),
    potions: player.potions, gold: inventory.gold, balance: adventure.hasBlackSword ? balance.value : null,
    hint: reachable && player.action === 'move'
      ? { label: INTERACTION.labels[reachable.spot.kind], name: reachable.spot.name, dodgeFirst: simulation.dodgeFirst }
      : null,
    armed: player.armed, hasSword: player.hasSword, hasShield: player.hasShield, action: player.action, kills,
    threatened: enemies.some((enemy) => enemy.threatening)
  }
}

function describeQuests ({ adventure: { quests, facts } }: Simulation): JournalQuest[] {
  return QUEST_ORDER.flatMap((id) => {
    const stage = quests.stageOf(id)
    return stage === 'locked' || stage === 'available' ? [] : [{ id, stage, progress: quests.progressOf(id, facts) }]
  })
}

/** 依頼の目的地と、報告や届け物を待っている人のいる所。同じ人への用は、1つの印にまとめる */
function describeMarks (simulation: Simulation, quests: readonly JournalQuest[]): MapMark[] {
  const marks: MapMark[] = []
  const errands = new Map<PersonId, Set<'報告' | '届け物'>>()
  for (const { id, stage } of quests) {
    if (stage === 'done') continue
    const { title, giver, goal, place } = QUESTS[id]
    if (stage === 'active' && place) {
      marks.push({ x: place.x, z: place.z, label: title, ready: false })
      continue
    }
    const delivery = stage === 'active' && goal.type === 'deliver'
    const person = delivery ? goal.to : giver
    errands.set(person, (errands.get(person) ?? new Set()).add(delivery ? '届け物' : '報告'))
  }
  for (const [person, kinds] of errands) {
    const { x, z } = simulation.villagers.find(({ id }) => id === person)!.body.position
    marks.push({ x, z, label: `${PEOPLE[person].name}に${[...kinds].join('と')}`, ready: kinds.has('報告') })
  }
  return marks
}

/** 荷物の枠を1つずつ並べる。武具は1つずつ分け、身に着けている物は同じ武具の先頭に置く */
export function listSlots (inventory: Inventory): JournalView['items'] {
  return (Object.entries(inventory.counts) as [Piece, number][]).flatMap(([piece, count]) => {
    const id = idOf(piece)
    if (!isGear(piece)) return [{ key: piece, id, piece, count, equipped: false }]
    return Array.from({ length: count }, (_, i) => ({ key: i === 0 ? piece : `${piece}-${i + 1}`, id, piece, count: 1, equipped: i === 0 && inventory.isWorn(piece) }))
  })
}

/** 手帳に書かれている内容 */
export function describeJournal (simulation: Simulation, name: string, page: JournalPage): JournalView {
  const { clock, county, terrain, player: { body: { position, yaw }, health, stamina, mana, knowsMagic }, adventure: { inventory, balance, hasBlackSword } } = simulation
  const { equipment, attack, defense, gold } = inventory
  const quests = describeQuests(simulation)
  return {
    page, name, time: describeHour(clock.hour),
    health, maxHealth: PLAYER_COMBAT.maxHealth, stamina, maxStamina: PLAYER_COMBAT.maxStamina, mana: knowsMagic ? mana : null, maxMana: MAGIC.maxMana,
    attack, defense, gold, balance: hasBlackSword ? balance.value : null, equipment,
    items: listSlots(inventory),
    quests,
    chart: { county: county.name, extent: mapExtent(terrain), places: county.placeNames },
    position: { x: position.x, z: position.z }, yaw,
    marks: describeMarks(simulation, quests)
  }
}

/** 記録の、続きを選ぶ画面に出す分 */
function describeSave ({ name, county, position, gold }: SaveData): SaveSummary {
  const nearest = COUNTIES.get(county)!.placeNames.reduce((best, place) => {
    const distance = Math.hypot(place.x - position.x, place.z - position.z)
    return distance < best.distance ? { name: place.name, distance } : best
  }, { name: '', distance: Infinity })
  return { name, gold, place: nearest.name }
}

export function describeSaves (store: SaveStore): SaveList {
  const summarize = (slot: SaveSlot) => {
    const data = store.load(slot)
    return data && describeSave(data)
  }
  return { current: store.current, records: { 1: summarize(1), 2: summarize(2), 3: summarize(3) } }
}

/** 進行中の依頼の、進み具合。変わったことを知らせるために比べる */
export function questCounts ({ adventure: { quests, facts } }: Simulation): Map<QuestId, number> {
  return new Map([...quests.records].filter(([, { stage }]) => stage === 'active').map(([id]) => [id, quests.progressOf(id, facts)[0]]))
}

export function progressNotice (id: QuestId, count: number): Notice {
  const { title, goal } = QUESTS[id]
  return { tone: 'quest', text: `${title}  ${count} / ${needOf(goal)}` }
}

/** 時刻が from から to へ進む間に迎えた、日暮れや夜明けの知らせ */
export function dayNotices (from: number, to: number): Notice[] {
  return DAY_NOTICES.filter(({ hour }) => isWithin(hour, from, to)).map(({ text, detail }) => ({ tone: 'time', text, detail }))
}

export const LEANING_NOTICES: Record<Leaning, string> = {
  law: '土地が法へ傾いた。道端に結晶が芽吹き、亡霊が遠のく。',
  even: '法と混沌が釣り合った。',
  chaos: '土地が混沌へ傾いた。異形の草が根を張り、亡霊が増える。'
}

const listItems = (items: ItemCounts) => (Object.entries(items) as [Piece, number][]).map(([piece, count]) => ({ id: idOf(piece), count }))

/** 宝箱か依頼の礼で受け取った物。地面から拾った物、住人から預かった物、薬を持ち切れずに何も増えなかったときは null */
export function rewardFor (event: CombatEvent): Reward | null {
  if (event.type !== 'gain' || event.source === 'ground') return null
  // 預かった物は、依頼の品なのでいつも初めてになり、詳細が出る
  if (typeof event.source === 'object' && 'person' in event.source) return null
  const items = listItems(event.items)
  if (event.gold === 0 && items.length === 0) return null
  return { title: event.source === 'chest' ? '宝箱から手に入れた' : `「${QUESTS[event.source.quest].title}」の報酬を受け取った`, gold: event.gold, items }
}

/** 出来事のうち、画面の端に文字でも知らせるもの。宝箱と依頼の礼は画面の中央に出し、拾った物は、吸い込まれる様子で足りるので文字にしない */
export function noticesFor (event: CombatEvent): Notice[] {
  switch (event.type) {
    case 'quest': {
      const detail = { active: '依頼を引き受けた', ready: '依頼の目的を果たした', done: '依頼を終えた' }[event.stage]
      return [{ tone: 'quest', text: QUESTS[event.id].title, detail }]
    }
    case 'bagFull': return [{ tone: 'warning', text: '荷物がいっぱいで、持ち切れない', detail: '要らない物は、手帳で捨てられる' }]
    case 'swordless': return [{ tone: 'warning', text: '剣を身に着けていない', detail: '手帳で装備できる' }]
    case 'fizzle': return [{ tone: 'warning', text: '魔力が足りない' }]
    default: return []
  }
}
