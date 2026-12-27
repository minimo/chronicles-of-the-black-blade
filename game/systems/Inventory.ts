import { BAG_SLOTS, GEAR_KINDS, GEAR_SCALE, ITEMS, STACK_LIMITS, STARTING_GEAR, type EquipSlot, type ItemId } from '../../data/items'

export type ItemCounts = Partial<Record<ItemId, number>>
/** 身に着けている武具。外している所は null */
export type Equipment = Record<EquipSlot, ItemId | null>

const isGear = (id: ItemId) => GEAR_KINDS.includes(ITEMS[id].kind)
/** count 個を持つのに使う枠の数 */
const slotsOf = (id: ItemId, count: number): number => isGear(id) ? count : count > 0 ? 1 : 0

/** 所持品、装備、金貨 */
export class Inventory {
  gold: number = STARTING_GEAR.gold
  equipment: Equipment = { ...STARTING_GEAR.equipment }
  private items = new Map<ItemId, number>()

  constructor () {
    this.reset()
  }

  count (id: ItemId): number {
    return this.items.get(id) ?? 0
  }

  isWorn (id: ItemId): boolean {
    return Object.values(this.equipment).includes(id)
  }

  /** 身に着けている1つを除いた、手放せる数 */
  spare (id: ItemId): number {
    return this.count(id) - (this.isWorn(id) ? 1 : 0)
  }

  /** 使っている枠の数 */
  get used (): number {
    return [...this.items].reduce((sum, [id, count]) => sum + slotsOf(id, count), 0)
  }

  private roomFor (id: ItemId): number {
    const free = Math.max(0, BAG_SLOTS - this.used)
    if (isGear(id)) return free
    if (this.count(id) === 0 && free === 0) return 0
    return Math.max(0, STACK_LIMITS[ITEMS[id].kind] - this.count(id))
  }

  hasRoom (id: ItemId): boolean {
    return this.roomFor(id) > 0
  }

  /** 新しく使う枠の分だけ、空いているか。given は、受け取る前に1つ手放す物 */
  hasSlotsFor (items: ItemCounts, given: ItemId | null = null): boolean {
    const added = (id: ItemId, amount: number) => slotsOf(id, this.count(id) + amount) - slotsOf(id, this.count(id))
    const fresh = (Object.entries(items) as [ItemId, number][]).reduce((sum, [id, amount]) => sum + added(id, amount), 0)
    const freed = given ? -added(given, -1) : 0
    return fresh === 0 || this.used - freed + fresh <= BAG_SLOTS
  }

  /** 持ち切れない分は受け取らない。実際に増えた数を返す */
  add (id: ItemId, amount = 1): number {
    const added = Math.min(amount, this.roomFor(id))
    if (added > 0) this.items.set(id, this.count(id) + added)
    return added
  }

  remove (id: ItemId, amount = 1): boolean {
    const left = this.count(id) - amount
    if (left < 0) return false
    if (left === 0) this.items.delete(id)
    else this.items.set(id, left)
    return true
  }

  /** 持っている装備に替える。替えられない物なら false */
  equip (id: ItemId): boolean {
    const { kind } = ITEMS[id]
    if ((kind !== 'sword' && kind !== 'shield' && kind !== 'armor') || this.count(id) === 0) return false
    this.equipment = { ...this.equipment, [kind]: id }
    return true
  }

  /** 身に着けている武具を外す。身に着けていなければ false */
  unequip (id: ItemId): boolean {
    const slot = (Object.keys(this.equipment) as EquipSlot[]).find((each) => this.equipment[each] === id)
    if (!slot) return false
    this.equipment = { ...this.equipment, [slot]: null }
    return true
  }

  private powerOf (slot: EquipSlot): number {
    const id = this.equipment[slot]
    return id ? ITEMS[id].power ?? 0 : 0
  }

  get attack (): number {
    return this.powerOf('sword')
  }

  get defense (): number {
    return this.powerOf('shield') + this.powerOf('armor')
  }

  /** 与えるダメージの倍率 */
  get attackScale (): number {
    return this.attack / GEAR_SCALE.attack
  }

  /** 受けるダメージの倍率 */
  get damageScale (): number {
    const { defense, softness } = GEAR_SCALE
    return (defense + softness) / (this.defense + softness)
  }

  /** 品物の一覧。並びは data/items.ts の順 */
  get counts (): ItemCounts {
    return Object.fromEntries((Object.keys(ITEMS) as ItemId[]).filter((id) => this.items.has(id)).map((id) => [id, this.count(id)]))
  }

  reset (): void {
    this.restore(STARTING_GEAR.gold, STARTING_GEAR.items, STARTING_GEAR.equipment)
  }

  restore (gold: number, items: ItemCounts, equipment: Equipment): void {
    this.gold = gold
    this.items = new Map(Object.entries(items) as [ItemId, number][])
    this.equipment = { ...equipment }
  }
}
