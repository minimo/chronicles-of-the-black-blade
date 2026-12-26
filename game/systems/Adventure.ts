import { BOONS, type AltarId } from '../../data/balance'
import { DISCARDABLE_KINDS, ITEMS, SHOPS, type ItemId } from '../../data/items'
import { LOOT } from '../../data/loot'
import { CHESTS, type ChestId, type InscriptionId } from '../../data/places'
import { QUESTS, type QuestId } from '../../data/quests'
import type { EnemyKind } from '../../data/world'
import { lerp } from '../core/math'
import type { Vec3 } from '../types'
import type { CombatEvent, GainSource } from './combatEvents'
import { CosmicBalance } from './CosmicBalance'
import { Inventory, type ItemCounts } from './Inventory'
import { QuestLog, type QuestFacts } from './QuestLog'
import type { SaveData } from './saveData'

/** 加護による、主人公の能力の倍率 */
export interface Modifiers {
  dealt: number
  taken: number
  cost: number
  staminaRegen: number
}

export const NO_MODIFIERS: Modifiers = { dealt: 1, taken: 1, cost: 1, staminaRegen: 1 }

export type ShopId = keyof typeof SHOPS

/** 旅の進み具合。所持品、依頼、均衡、開けた箱、加護をまとめ、報酬の受け渡しを行う */
export class Adventure {
  readonly inventory = new Inventory()
  readonly balance = new CosmicBalance()
  readonly quests = new QuestLog()
  readonly openedChests = new Set<ChestId>()
  beastSlain = false
  /** 祭壇で得た加護と、残り時間 (秒) */
  boon: { id: AltarId, remaining: number } | null = null

  /** where は、出来事の起きた位置として知らせる主人公の位置 */
  constructor (
    private readonly emit: (event: CombatEvent) => void, private readonly random: () => number, private readonly where: () => Vec3
  ) {}

  get modifiers (): Modifiers {
    return this.boon ? BOONS[this.boon.id] : NO_MODIFIERS
  }

  /** 黒の剣を手に入れたか。均衡は人には分からないものなので、それを傾ける剣を手に入れるまで画面に出さない */
  get hasBlackSword (): boolean {
    return this.inventory.count('blackSword') > 0
  }

  /** 依頼の達成に関わる、依頼の外の状況 */
  get facts (): QuestFacts {
    return { has: (item) => this.inventory.count(item) > 0, beastSlain: this.beastSlain }
  }

  update (dt: number): void {
    if (!this.boon) return
    this.boon.remaining -= dt
    if (this.boon.remaining > 0) return
    this.emit({ type: 'boonEnd', altar: this.boon.id, position: this.where() })
    this.boon = null
  }

  /** 敵を倒した。落とした物を荷物に入れ、依頼を進める。持ち切れなかった物は失う */
  slay (kind: EnemyKind): void {
    const { gold, items } = LOOT[kind]
    if (kind === 'beast') this.beastSlain = true
    const dropped: ItemCounts = {}
    for (const { id, chance, count = 1 } of items) if (this.random() < chance) dropped[id] = count
    const received = this.gain('foe', gold ? Math.round(lerp(gold.min, gold.max, this.random())) : 0, dropped)
    if ((Object.keys(dropped) as ItemId[]).some((id) => received[id] !== dropped[id])) this.emit({ type: 'bagFull', position: this.where() })
    this.quests.countSlain(kind)
    this.settleQuests()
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

  pray (altar: AltarId): void {
    this.boon = { id: altar, remaining: BOONS[altar].duration }
    this.emit({ type: 'pray', altar, position: this.where() })
  }

  accept (id: QuestId): boolean {
    if (!this.quests.accept(id)) return false
    this.emit({ type: 'quest', id, stage: 'active', position: this.where() })
    // 受ける前に済ませていた依頼は、その場で報告できる
    this.settleQuests()
    return true
  }

  /** 依頼を報告して礼を受け取る。礼が荷物に入り切らなければ、受け取れるようになるまで報告を待つ */
  turnIn (id: QuestId): boolean {
    const { goal, reward } = QUESTS[id]
    const brought = goal.type === 'bring' ? goal.item : null
    if (!this.inventory.hasSlotsFor(reward.items ?? {}, brought) || !this.quests.complete(id)) return false
    if (brought) this.inventory.remove(brought)
    this.emit({ type: 'quest', id, stage: 'done', position: this.where() })
    this.gain({ quest: id }, reward.gold, reward.items)
    return true
  }

  /** 店で買う。金貨が足りないか、持ち切れなければ false */
  buy (id: ItemId, shop: ShopId): boolean {
    const { price } = ITEMS[id]
    const { inventory } = this
    if (price === undefined || !SHOPS[shop].goods.includes(id) || inventory.gold < price) return false
    if (inventory.add(id) === 0) return false
    inventory.gold -= price
    this.emit({ type: 'trade', position: this.where() })
    return true
  }

  sell (id: ItemId, shop: ShopId): boolean {
    const { value } = ITEMS[id]
    if (value === undefined || !SHOPS[shop].buys || !this.inventory.remove(id)) return false
    this.inventory.gold += value
    this.emit({ type: 'trade', position: this.where() })
    return true
  }

  /** 道具を1つ捨てる。武具と、依頼に関わる物は捨てられない */
  discard (id: ItemId): boolean {
    if (!DISCARDABLE_KINDS.includes(ITEMS[id].kind) || !this.inventory.remove(id)) return false
    this.emit({ type: 'discard', position: this.where() })
    return true
  }

  /** 金貨と品物を受け取り、実際に増えた品物を返す */
  private gain (source: GainSource, gold: number, items: ItemCounts = {}): ItemCounts {
    this.inventory.gold += gold
    const received: ItemCounts = {}
    for (const [id, count] of Object.entries(items) as [ItemId, number][]) {
      const added = this.inventory.add(id, count)
      if (added > 0) received[id] = added
    }
    this.emit({ type: 'gain', source, gold, items: received, position: this.where() })
    return received
  }

  private settleQuests (): void {
    for (const id of this.quests.settle(this.facts)) this.emit({ type: 'quest', id, stage: 'ready', position: this.where() })
  }

  reset (): void {
    this.inventory.reset()
    this.balance.value = 0
    this.quests.reset()
    this.openedChests.clear()
    this.beastSlain = false
    this.boon = null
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
    this.beastSlain = data.beastSlain
  }

  /** 保存する内容のうち、旅の進み具合にあたる部分 */
  record (): Pick<SaveData, 'gold' | 'items' | 'equipment' | 'quests' | 'inscriptions' | 'balance' | 'openedChests' | 'beastSlain'> {
    const { inventory, balance, quests, openedChests, beastSlain } = this
    return {
      gold: inventory.gold, items: inventory.counts, equipment: { ...inventory.equipment },
      quests: Object.fromEntries([...quests.records].map(([id, record]) => [id, { ...record }])),
      inscriptions: [...quests.inscriptions], balance: balance.value, openedChests: [...openedChests], beastSlain
    }
  }
}
