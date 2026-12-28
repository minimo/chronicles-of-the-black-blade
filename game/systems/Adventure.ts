import type { Point } from '../../data/county'
import { DISCARDABLE_KINDS, ITEMS, SHOPS, type ItemId } from '../../data/items'
import { LOOT, type LootPiece } from '../../data/loot'
import { CHESTS, type ChestId, type InscriptionId } from '../../data/places'
import { QUESTS, type QuestGoal, type QuestId } from '../../data/quests'
import { SMITHING } from '../../data/smithing'
import type { EnemyKind } from '../../data/world'
import { lerp } from '../core/math'
import type { Vec3 } from '../types'
import type { CombatEvent, GainSource } from './combatEvents'
import { CosmicBalance } from './CosmicBalance'
import { idOf, nextForge, valueOf, type Piece } from './gear'
import { Inventory, type ItemCounts } from './Inventory'
import { QuestLog, type QuestFacts } from './QuestLog'
import type { SaveData } from './saveData'

export type ShopId = keyof typeof SHOPS

/** 報告するときに手放す物 */
function handedIn (goal: QuestGoal): ItemId | null {
  if (goal.type === 'bring') return goal.item
  return goal.type === 'deliver' ? (goal.back ?? goal).item : null
}

/** 旅の進み具合。所持品、依頼、均衡、開けた箱をまとめ、報酬の受け渡しを行う */
export class Adventure {
  readonly inventory = new Inventory()
  readonly balance = new CosmicBalance()
  readonly quests = new QuestLog()
  readonly openedChests = new Set<ChestId>()
  /** この旅で手に入れたことのある品物。初めから持つ物と、店で買った物も含める */
  readonly obtainedItems = new Set<ItemId>()
  beastSlain = false
  /** 吊り橋の修理の段階。終えた依頼の数から決まるので、記録には残さない */
  bridgeStage = 0

  /** where は、出来事の起きた位置として知らせる主人公の位置 */
  constructor (
    private readonly emit: (event: CombatEvent) => void, private readonly random: () => number, private readonly where: () => Vec3
  ) {
    this.noteHeld()
  }

  /** 黒の剣を手に入れたか。均衡は人には分からないものなので、それを傾ける剣を手に入れるまで画面に出さない */
  get hasBlackSword (): boolean {
    return this.inventory.count('blackSword') > 0
  }

  /** 依頼の達成に関わる、依頼の外の状況 */
  get facts (): QuestFacts {
    return { has: (item) => this.inventory.count(item) > 0, beastSlain: this.beastSlain }
  }

  /** 敵を倒した。依頼を進め、地面に落とす物を返す。home は、その敵が居着いていた所 */
  slay (kind: EnemyKind, home?: Point): LootPiece[] {
    const { gold, items } = LOOT[kind]
    if (kind === 'beast') this.beastSlain = true
    const pieces: LootPiece[] = gold ? [{ id: 'gold', count: Math.round(lerp(gold.min, gold.max, this.random())) }] : []
    for (const { id, chance, count = 1 } of items) {
      if (this.random() < chance) for (let i = 0; i < count; i++) pieces.push({ id, count: 1 })
    }
    this.quests.countSlain(kind, home)
    this.settleQuests()
    return pieces
  }

  hasRoomFor ({ id }: LootPiece): boolean {
    return id === 'gold' || this.inventory.hasRoom(id)
  }

  /** 地面に落ちている物を拾う。持ち切れなければ false を返し、失わないよう地面に残す */
  pickUp (piece: LootPiece): boolean {
    const { id, count } = piece
    if (!this.hasRoomFor(piece)) {
      this.emit({ type: 'bagFull', position: this.where() })
      return false
    }
    if (id === 'gold') this.gain('ground', count)
    else this.gain('ground', 0, { [id]: count })
    return true
  }

  /** 宝箱を開ける。荷物に入り切らなければ、中身を失わないよう開けずに残す */
  open (id: ChestId): boolean {
    if (this.openedChests.has(id)) return false
    const { gold = 0, items = {} } = CHESTS[id]
    if (!this.inventory.hasSlotsFor(items)) {
      this.emit({ type: 'bagFull', position: this.where() })
      return false
    }
    this.openedChests.add(id)
    this.gain('chest', gold, items)
    this.settleQuests()
    return true
  }

  read (id: InscriptionId): void {
    this.quests.inscriptions.add(id)
    this.settleQuests()
  }

  /** 依頼を受ける。届ける物が荷物に入り切らなければ、受けられない */
  accept (id: QuestId): boolean {
    const { goal, giver } = QUESTS[id]
    const entrusted: ItemCounts = goal.type === 'deliver' ? { [goal.item]: 1 } : {}
    if (!this.inventory.hasSlotsFor(entrusted) || !this.quests.accept(id)) return false
    this.emit({ type: 'quest', id, stage: 'active', position: this.where() })
    if (goal.type === 'deliver') this.gain({ person: giver }, 0, entrusted)
    // 受ける前に済ませていた依頼は、その場で報告できる
    this.settleQuests()
    return true
  }

  /** 届け物を相手に渡す。持ち帰る物があれば代わりに受け取り、なければ、その場で礼をもらって終える */
  handOver (id: QuestId): boolean {
    const { goal, reward } = QUESTS[id]
    if (goal.type !== 'deliver' || this.quests.stageOf(id) !== 'active') return false
    const { item, to, back } = goal
    const received: ItemCounts = back ? { [back.item]: 1 } : reward.items ?? {}
    if (!this.inventory.hasSlotsFor(received, item)) return false
    this.quests.deliver(id)
    if (!back) return this.turnIn(id)
    this.inventory.remove(item)
    this.emit({ type: 'quest', id, stage: 'ready', position: this.where() })
    this.gain({ person: to }, 0, received)
    return true
  }

  /** 依頼を報告して礼を受け取る。礼が荷物に入り切らなければ、受け取れるようになるまで報告を待つ */
  turnIn (id: QuestId): boolean {
    const { goal, reward } = QUESTS[id]
    const brought = handedIn(goal)
    if (!this.inventory.hasSlotsFor(reward.items ?? {}, brought) || !this.quests.complete(id)) return false
    if (brought) this.inventory.remove(brought)
    this.emit({ type: 'quest', id, stage: 'done', position: this.where() })
    this.gain({ quest: id }, reward.gold, reward.items)
    return true
  }

  /** 店で買えるか。金貨が足りないか、持ち切れなければ false */
  canBuy (id: ItemId, shop: ShopId): boolean {
    const { price } = ITEMS[id]
    return price !== undefined && SHOPS[shop].goods.includes(id) && this.inventory.gold >= price && this.inventory.hasRoom(id)
  }

  buy (id: ItemId, shop: ShopId): boolean {
    if (!this.canBuy(id, shop)) return false
    this.inventory.add(id)
    this.inventory.gold -= ITEMS[id].price!
    this.obtainedItems.add(id)
    this.emit({ type: 'trade', position: this.where() })
    return true
  }

  /** amount 個をまとめて売る。身に着けている武具は売れない */
  sell (piece: Piece, shop: ShopId, amount = 1): boolean {
    const value = valueOf(piece)
    if (value === null || !SHOPS[shop].buys || amount < 1 || this.inventory.spare(piece) < amount) return false
    this.inventory.remove(piece, amount)
    this.inventory.gold += value * amount
    this.emit({ type: 'trade', position: this.where() })
    return true
  }

  /** 鍛冶屋に武具を鍛えてもらえるようになったか */
  get canCommission (): boolean {
    return this.quests.stageOf(SMITHING.quest) === 'done'
  }

  /** 金貨と素材がそろい、もう1段鍛えられるか。worn は、身に着けている方か、予備か */
  canForge (piece: Piece, worn = this.inventory.isWorn(piece)): boolean {
    const next = nextForge(piece)
    const { inventory } = this
    return next !== null && this.canCommission && inventory.holds(piece, worn) && inventory.gold >= next.step.gold &&
      next.step.materials.every(({ id, count }) => inventory.count(id) >= count)
  }

  /** 金貨と素材を渡し、武具を1段鍛える。鍛えた物を返し、鍛えられなければ null */
  forge (piece: Piece, worn = this.inventory.isWorn(piece)): Piece | null {
    if (!this.canForge(piece, worn)) return null
    const { gold, materials } = nextForge(piece)!.step
    this.inventory.gold -= gold
    for (const { id, count } of materials) this.inventory.remove(id, count)
    this.emit({ type: 'forge', position: this.where() })
    return this.inventory.strengthen(piece, worn)
  }

  /** 1つ捨てる。身に着けている武具と、依頼に関わる物は捨てられない */
  discard (piece: Piece): boolean {
    if (!DISCARDABLE_KINDS.includes(ITEMS[idOf(piece)].kind) || this.inventory.spare(piece) === 0) return false
    this.inventory.remove(piece)
    this.emit({ type: 'discard', position: this.where() })
    return true
  }

  /** 金貨と品物を受け取り、実際に増えた分を知らせる。初めての品物は、その前に1種類ずつ知らせる */
  private gain (source: GainSource, gold: number, items: ItemCounts = {}): void {
    this.inventory.gold += gold
    const received: ItemCounts = {}
    for (const [piece, count] of Object.entries(items) as [Piece, number][]) {
      const added = this.inventory.add(piece, count)
      if (added === 0) continue
      received[piece] = added
      const id = idOf(piece)
      if (this.obtainedItems.has(id)) continue
      this.obtainedItems.add(id)
      this.emit({ type: 'discover', source, id, position: this.where() })
    }
    this.emit({ type: 'gain', source, gold, items: received, position: this.where() })
  }

  private settleQuests (): void {
    for (const id of this.quests.settle(this.facts)) this.emit({ type: 'quest', id, stage: 'ready', position: this.where() })
  }

  /** 今持っている物は、手に入れたことがある */
  private noteHeld (): void {
    for (const piece of Object.keys(this.inventory.counts) as Piece[]) this.obtainedItems.add(idOf(piece))
  }

  reset (): void {
    this.inventory.reset()
    this.balance.value = 0
    this.quests.reset()
    this.openedChests.clear()
    this.obtainedItems.clear()
    this.noteHeld()
    this.beastSlain = false
    this.bridgeStage = 0
  }

  restore (data: SaveData): void {
    this.reset()
    this.inventory.restore(data.gold, data.items, data.equipment)
    // 剣がなくても均衡が動いていた頃の記録は、釣り合った所から始める
    this.balance.value = this.hasBlackSword ? data.balance : 0
    for (const [id, record] of Object.entries(data.quests) as [QuestId, NonNullable<SaveData['quests'][QuestId]>][]) {
      this.quests.records.set(id, { ...record })
    }
    data.inscriptions.forEach((id) => this.quests.inscriptions.add(id))
    data.openedChests.forEach((id) => this.openedChests.add(id))
    data.obtainedItems.forEach((id) => this.obtainedItems.add(id))
    // 手に入れた物を残していなかった頃の記録でも、持っている物は初めてにしない
    this.noteHeld()
    this.beastSlain = data.beastSlain
  }

  /** 保存する内容のうち、旅の進み具合にあたる部分 */
  record (): Pick<SaveData, 'gold' | 'items' | 'equipment' | 'quests' | 'inscriptions' | 'balance' | 'openedChests' | 'obtainedItems' | 'beastSlain'> {
    const { inventory, balance, quests, openedChests, obtainedItems, beastSlain } = this
    return {
      gold: inventory.gold, items: inventory.counts, equipment: { ...inventory.equipment },
      quests: Object.fromEntries([...quests.records].map(([id, record]) => [id, { ...record }])),
      inscriptions: [...quests.inscriptions], balance: balance.value, openedChests: [...openedChests], obtainedItems: [...obtainedItems], beastSlain
    }
  }
}
