import { BAG_SLOTS, GEAR_SCALE, ITEMS, STACK_LIMITS, STARTING_GEAR, type EquipSlot, type ItemId } from '../../data/items'
import { idOf, isGear, levelOf, nextForge, powerOf, slotOf, type Piece } from './gear'

/** 品物ごとの数。鍛えた武具は、段階ごとに分けて数える */
export type ItemCounts = Partial<Record<Piece, number>>
/** 身に着けている武具。外している所は null */
export type Equipment = Record<EquipSlot, Piece | null>
/** 身に着けている武具の種類。鍛えても見た目は変わらないので、段階を含めない */
export type Outfit = Record<EquipSlot, ItemId | null>

const ORDER = Object.keys(ITEMS) as ItemId[]
/** count 個を持つのに使う枠の数 */
const slotsOf = (piece: Piece, count: number): number => isGear(piece) ? count : count > 0 ? 1 : 0
const kindOf = (piece: Piece | null): ItemId | null => piece && idOf(piece)

/** 所持品、装備、金貨 */
export class Inventory {
  gold: number = STARTING_GEAR.gold
  equipment: Equipment = { ...STARTING_GEAR.equipment }
  outfit: Outfit = { ...STARTING_GEAR.equipment }
  private items = new Map<Piece, number>()

  constructor () {
    this.reset()
  }

  count (piece: Piece): number {
    return this.items.get(piece) ?? 0
  }

  isWorn (piece: Piece): boolean {
    return Object.values(this.equipment).includes(piece)
  }

  /** 身に着けている1つを除いた、手放せる数 */
  spare (piece: Piece): number {
    return this.count(piece) - (this.isWorn(piece) ? 1 : 0)
  }

  /** worn なら身に着けている方を、そうでなければ予備を持っているか */
  holds (piece: Piece, worn: boolean): boolean {
    return worn ? this.isWorn(piece) : this.spare(piece) > 0
  }

  /** 使っている枠の数 */
  get used (): number {
    return [...this.items].reduce((sum, [piece, count]) => sum + slotsOf(piece, count), 0)
  }

  private roomFor (piece: Piece): number {
    const free = Math.max(0, BAG_SLOTS - this.used)
    if (isGear(piece)) return free
    if (this.count(piece) === 0 && free === 0) return 0
    return Math.max(0, STACK_LIMITS[ITEMS[idOf(piece)].kind] - this.count(piece))
  }

  hasRoom (piece: Piece): boolean {
    return this.roomFor(piece) > 0
  }

  /** 新しく使う枠の分だけ、空いているか。given は、受け取る前に1つ手放す物 */
  hasSlotsFor (items: ItemCounts, given: Piece | null = null): boolean {
    const added = (piece: Piece, amount: number) => slotsOf(piece, this.count(piece) + amount) - slotsOf(piece, this.count(piece))
    const fresh = (Object.entries(items) as [Piece, number][]).reduce((sum, [piece, amount]) => sum + added(piece, amount), 0)
    const freed = given ? -added(given, -1) : 0
    return fresh === 0 || this.used - freed + fresh <= BAG_SLOTS
  }

  /** 持ち切れない分は受け取らない。実際に増えた数を返す */
  add (piece: Piece, amount = 1): number {
    const added = Math.min(amount, this.roomFor(piece))
    if (added > 0) this.items.set(piece, this.count(piece) + added)
    return added
  }

  remove (piece: Piece, amount = 1): boolean {
    const left = this.count(piece) - amount
    if (left < 0) return false
    if (left === 0) this.items.delete(piece)
    else this.items.set(piece, left)
    return true
  }

  /** 武具を1つだけ、1段鍛えた物に替える。worn なら身に着けている方を、そうでなければ予備を替える。替えられなければ null */
  strengthen (piece: Piece, worn: boolean): Piece | null {
    const next = nextForge(piece)?.piece
    if (!next || !this.holds(piece, worn) || !this.remove(piece)) return null
    this.items.set(next, this.count(next) + 1)
    if (worn) this.wear(slotOf(piece)!, next)
    return next
  }

  private wear (slot: EquipSlot, piece: Piece | null): void {
    this.dress({ ...this.equipment, [slot]: piece })
  }

  private dress (equipment: Equipment): void {
    this.equipment = equipment
    this.outfit = { sword: kindOf(equipment.sword), shield: kindOf(equipment.shield), armor: kindOf(equipment.armor) }
  }

  /** 持っている装備に替える。替えられない物なら false */
  equip (piece: Piece): boolean {
    const slot = slotOf(piece)
    if (!slot || this.count(piece) === 0) return false
    this.wear(slot, piece)
    return true
  }

  /** 身に着けている武具を外す。身に着けていなければ false */
  unequip (piece: Piece): boolean {
    const slot = slotOf(piece)
    if (!slot || !this.isWorn(piece)) return false
    this.wear(slot, null)
    return true
  }

  private powerIn (slot: EquipSlot): number {
    const piece = this.equipment[slot]
    return piece ? powerOf(piece) : 0
  }

  get attack (): number {
    return this.powerIn('sword')
  }

  get defense (): number {
    return this.powerIn('shield') + this.powerIn('armor')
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

  /** 品物の一覧。並びは data/items.ts の順で、同じ武具は段階の低い順 */
  get counts (): ItemCounts {
    return Object.fromEntries([...this.items].sort(([a], [b]) => ORDER.indexOf(idOf(a)) - ORDER.indexOf(idOf(b)) || levelOf(a) - levelOf(b)))
  }

  reset (): void {
    this.restore(STARTING_GEAR.gold, STARTING_GEAR.items, STARTING_GEAR.equipment)
  }

  restore (gold: number, items: ItemCounts, equipment: Equipment): void {
    this.gold = gold
    this.items = new Map(Object.entries(items) as [Piece, number][])
    this.dress({ ...equipment })
  }
}
