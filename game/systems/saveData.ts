import { BALANCE } from '../../data/balance'
import { PLAYER_COMBAT } from '../../data/combat'
import { COUNTIES } from '../../data/counties'
import type { County } from '../../data/county'
import { CLOCK } from '../../data/daylight'
import { BAG_SLOTS, ITEMS, STACK_LIMITS, type EquipSlot, type ItemId } from '../../data/items'
import { MAGIC } from '../../data/magic'
import { CHESTS, INSCRIPTIONS, type ChestId, type InscriptionId } from '../../data/places'
import { QUESTS, type QuestId } from '../../data/quests'
import { clamp } from '../core/math'
import type { Vec3 } from '../types'
import { wrapHour } from './Clock'
import { idOf, isGear, parsePiece, slotOf } from './gear'
import type { Equipment, ItemCounts } from './Inventory'
import type { QuestRecord } from './QuestLog'

export const SAVE_VERSION = 9

/** 旅の記録の番号。この数だけ別々に残せる */
export const SAVE_SLOTS = [1, 2, 3] as const
export type SaveSlot = typeof SAVE_SLOTS[number]

/** 前の版の記録で使っていた、依頼と所持品の名前 */
const RENAMED: Record<string, QuestId | ItemId> = {
  // 版1
  bellEater: 'bronzeEater', handBell: 'woodenBird', bellShard: 'bronzeShard', tuningFork: 'plumbBob', clapper: 'bronzeFinger',
  weepingRust: 'blackSword',
  // 版2と版3
  balanceEater: 'bronzeEater', herbScale: 'woodenBird', balanceShard: 'bronzeShard', counterweight: 'bronzeFinger'
}

/** 記録に郡を残していなかった版6までの、ただ1つの郡 */
const ONLY_COUNTY = 'grauen'

/** 保存する内容。ここに無いものは、読み込んだ時に初めの状態へ戻る */
export interface SaveData {
  version: typeof SAVE_VERSION
  name: string
  /** 世界の時刻 */
  hour: number
  /** 今いる郡の id。position はその郡の中の位置 */
  county: string
  position: Vec3
  yaw: number
  health: number
  stamina: number
  mana: number
  gold: number
  /** 鍛えた武具は、名前の後ろに段階を付けて残す */
  items: ItemCounts
  equipment: Equipment
  quests: Partial<Record<QuestId, QuestRecord>>
  inscriptions: InscriptionId[]
  balance: number
  openedChests: ChestId[]
  /** 手に入れたことのある品物 */
  obtainedItems: ItemId[]
  beastSlain: boolean
}

export const NAME_LENGTH = 12
export const DEFAULT_NAME = 'エーリッヒ'

export function toHeroName (value: string): string {
  return [...value.trim()].slice(0, NAME_LENGTH).join('') || DEFAULT_NAME
}

/** 記録のうち、身に着けている物だけを書き換える。記録した後に手に入れた物は、記録の中ではまだ持っていないため残さない */
export function withEquipment (data: SaveData, worn: Equipment): SaveData {
  const equipment = { ...data.equipment }
  for (const slot of Object.keys(equipment) as EquipSlot[]) {
    const piece = worn[slot]
    if (piece === null || data.items[piece]) equipment[slot] = piece
  }
  return { ...data, equipment }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const keysOf = <K extends string>(record: Record<K, unknown>) => new Set<string>(Object.keys(record))

function listOf<K extends string> (value: unknown, known: Record<K, unknown>): K[] {
  const keys = keysOf(known)
  return Array.isArray(value) ? [...new Set(value.filter((id): id is K => typeof id === 'string' && keys.has(id)))] : []
}

const renamed = (value: unknown): unknown =>
  isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [RENAMED[key] ?? key, item])) : value

/**
 * 前の版の記録は、変わった名前を直し、版4まで無かった時刻と、版6まで無かった郡を補って読む。版5までは、武具を外せなかった。
 * 版7まで無かった、手に入れたことのある品物は空で読み、続けるときに、持っている物を加える。
 * 版8までの武具は、どれも鍛えていない物として読む
 */
function upgrade (value: unknown): unknown {
  if (!isObject(value) || ![1, 2, 3, 4, 5, 6, 7, 8].includes(value.version as number)) return value
  const { equipment } = value
  const version = value.version as number
  const hour = version >= 5 ? value.hour : CLOCK.start
  const county = version >= 7 ? value.county : ONLY_COUNTY
  const worn = isObject(equipment)
    ? Object.fromEntries(Object.entries(equipment).map(([slot, id]) => [slot, typeof id === 'string' ? RENAMED[id] ?? id : id])) : equipment
  return { ...value, version: SAVE_VERSION, hour, county, items: renamed(value.items), quests: renamed(value.quests), equipment: worn }
}

/**
 * 保存された内容を確かめて読み取る。古い形式や壊れた内容なら null を返す。
 * 途中の値だけが範囲を外れていれば、遊べる範囲へ収める
 */
export function parseSave (stored: unknown, counties: ReadonlyMap<string, County> = COUNTIES): SaveData | null {
  const value = upgrade(stored)
  if (!isObject(value) || value.version !== SAVE_VERSION) return null
  const { position, equipment, items, quests } = value
  if (!isObject(position) || !isNumber(position.x) || !isNumber(position.y) || !isNumber(position.z)) return null
  const county = typeof value.county === 'string' ? counties.get(value.county) : undefined
  if (!county) return null
  const half = county.land.size / 2
  if (Math.abs(position.x) > half || Math.abs(position.z) > half) return null
  if (!isObject(equipment) || !isObject(items) || !isObject(quests)) return null
  const numbers = [value.health, value.stamina, value.mana, value.gold, value.balance, value.yaw, value.hour]
  if (!numbers.every(isNumber)) return null
  const [health, stamina, mana, gold, balance, yaw, hour] = numbers as [number, number, number, number, number, number, number]

  const counts: ItemCounts = {}
  for (const [name, count] of Object.entries(items)) {
    const piece = parsePiece(name)
    if (!piece || !isNumber(count) || count < 1) continue
    counts[piece] = Math.min((counts[piece] ?? 0) + Math.floor(count), isGear(piece) ? BAG_SLOTS : STACK_LIMITS[ITEMS[idOf(piece)].kind])
  }
  const worn = {} as Equipment
  for (const slot of ['sword', 'shield', 'armor'] satisfies EquipSlot[]) {
    const name = equipment[slot]
    if (name === null) {
      worn[slot] = null
      continue
    }
    const piece = typeof name === 'string' ? parsePiece(name) : null
    if (!piece || slotOf(piece) !== slot || !counts[piece]) return null
    worn[slot] = piece
  }
  const records: SaveData['quests'] = {}
  for (const id of Object.keys(QUESTS) as QuestId[]) {
    const record = quests[id]
    if (!isObject(record) || !isNumber(record.count)) continue
    const { stage } = record
    if (stage === 'active' || stage === 'ready' || stage === 'done') records[id] = { stage, count: Math.max(0, Math.floor(record.count)) }
  }
  return {
    version: SAVE_VERSION,
    name: toHeroName(typeof value.name === 'string' ? value.name : ''),
    hour: wrapHour(hour),
    county: county.id,
    position: { x: position.x, y: position.y, z: position.z },
    yaw,
    health: clamp(health, 1, PLAYER_COMBAT.maxHealth),
    stamina: clamp(stamina, 0, PLAYER_COMBAT.maxStamina),
    mana: clamp(mana, 0, MAGIC.maxMana),
    gold: Math.max(0, Math.floor(gold)),
    items: counts,
    equipment: worn,
    quests: records,
    inscriptions: listOf(value.inscriptions, INSCRIPTIONS),
    balance: clamp(balance, -BALANCE.limit, BALANCE.limit),
    openedChests: listOf(value.openedChests, CHESTS),
    obtainedItems: listOf(value.obtainedItems, ITEMS),
    beastSlain: value.beastSlain === true
  }
}
