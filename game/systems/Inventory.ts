import { GEAR_SCALE, ITEMS, MAX_POTIONS, STARTING_GEAR, type EquipSlot, type ItemId } from '../../data/items'

export type ItemCounts = Partial<Record<ItemId, number>>
export type Equipment = Record<EquipSlot, ItemId>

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

  private roomFor (id: ItemId): number {
    return id === 'potion' ? Math.max(0, MAX_POTIONS - this.count(id)) : Infinity
  }

  hasRoom (id: ItemId): boolean {
    return this.roomFor(id) > 0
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

  get attack (): number {
    return ITEMS[this.equipment.sword].power ?? 0
  }

  get defense (): number {
    const { shield, armor } = this.equipment
    return (ITEMS[shield].power ?? 0) + (ITEMS[armor].power ?? 0)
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
