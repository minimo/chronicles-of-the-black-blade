import { DIALOGUE } from '../../data/dialogue'
import { EPILOGUE } from '../../data/epilogue'
import { ITEMS, SHOPS, type ItemId } from '../../data/items'
import { PEOPLE, type PersonId } from '../../data/people'
import { INSCRIPTIONS, type InscriptionId } from '../../data/places'
import { QUESTS, type Delivery, type QuestId } from '../../data/quests'
import { REST, type RestChoice } from '../../data/rest'
import { SMITHING } from '../../data/smithing'
import { clamp } from '../core/math'
import type { Adventure } from './Adventure'
import { describeHour, isWithin } from './Clock'
import type { Leaning } from './CosmicBalance'
import { idOf, nextForge, powerOf, valueOf, type Piece } from './gear'

/** 買う画面か、売る画面か */
export type Trade = 'buy' | 'sell'

export interface ShopEntry {
  id: ItemId
  piece: Piece
  /** 売り買いの値段と、持っている数。worn なら、そのうち1つを身に着けている */
  price: number
  owned: number
  worn: boolean
  available: boolean
}

/** 売る前の確認。選んだ物を売るといくらになるかを見せる */
export interface SaleView {
  id: ItemId
  piece: Piece
  /** 売る数と、売れる数、受け取る金貨の合計 */
  amount: number
  most: number
  total: number
  /** way は売り方を選ぶ、amount は数量を決める、confirm は売るかどうかだけを決める */
  stage: 'way' | 'amount' | 'confirm'
}

/** 鍛えられる武具。同じ物を複数持っていても、まとめずに1つずつ並べる */
export interface ForgeEntry {
  id: ItemId
  piece: Piece
  power: number
  worn: boolean
  /** もう1段鍛えたときの値と、要る物。最高の段階なら null */
  next: { piece: Piece, power: number, gold: number, materials: { id: ItemId, count: number, held: number }[] } | null
  available: boolean
}

/** 会話の画面に出す内容 */
export interface DialogueView {
  /** 話し手の名前と肩書き。話し手のいない文章なら、どちらも空 */
  speaker: string
  role: string
  text: string
  /** 何番目の台詞か。同じ台詞を聞き直しても進むので、書き出し直す合図になる */
  line: number
  options: string[]
  /** used は、使っている荷物の枠の数 */
  shop: { side: Trade, used: number, entries: ShopEntry[] } | null
  /** 売る物を選び、確かめている間だけ出す。その間も、shop は売る画面のまま */
  sale: SaleView | null
  /** 武具を鍛える画面 */
  forge: ForgeEntry[] | null
  /** 鍛える武具を選び、確かめている間だけ出す。その間も、forge は出したまま */
  order: ForgeEntry | null
}

/** 店も鍛冶もない、読むだけの画面 */
const PLAIN = { shop: null, sale: null, forge: null, order: null } as const

interface Option {
  label: string
  /** 選んだ後に続ける。false を返すと会話を終える */
  choose: () => boolean
}

/** 会話や刻文の画面。進み具合に応じて、選べる項目を作り直す */
export interface Dialogue {
  readonly view: DialogueView
  /** 項目を選ぶ。会話が終わったら false を返す */
  choose (index: number): boolean
}

/** 鍛える画面に並ぶ武具の1つ */
interface Work { piece: Piece, worn: boolean }

export class Conversation implements Dialogue {
  /** この会話で最後の依頼を果たしたか */
  concluded = false
  private text: string
  private line = 0
  private options: Option[] = []
  /** 開いている店か鍛冶の画面 */
  private counter: Trade | 'forge' | null = null
  /** 鍛える画面に並べた武具。鍛えた物が同じ行に残るよう、開いている間は並べ直さない */
  private bench: Work[] = []
  /** 鍛える前に確かめている武具 */
  private order: Work | null = null
  /** 売る前に確かめている物 */
  private sale: { piece: Piece, amount: number, stage: SaleView['stage'] } | null = null

  /** late は、家に帰った後に訪ねたとき */
  constructor (readonly person: PersonId, private readonly adventure: Adventure, private readonly late = false) {
    const { greeting } = PEOPLE[person]
    const { balance, beastSlain } = adventure
    this.text = greeting[balance.leaning]
    if (late) this.text = greeting.night
    else if (beastSlain && balance.leaning === 'even') this.text = greeting.peace
    this.showTopics()
  }

  get view (): DialogueView {
    const { name, role } = PEOPLE[this.person]
    return {
      speaker: name, role, text: this.text, line: this.line, options: this.options.map(({ label }) => label),
      shop: this.counter === 'buy' || this.counter === 'sell' ? this.shopView(this.counter) : null,
      sale: this.saleView(), forge: this.counter === 'forge' ? this.bench.map((work) => this.workView(work)) : null,
      order: this.order && this.workView(this.order)
    }
  }

  choose (index: number): boolean {
    return this.options[index]?.choose() ?? true
  }

  buy (id: ItemId): boolean {
    const { shop } = PEOPLE[this.person]
    return this.counter === 'buy' && shop !== undefined && this.adventure.buy(id, shop)
  }

  /** 売る物を選ぶ。すぐには売らず、いくらになるかを見せて確かめる。2つ以上あれば、先に売り方を選ぶ */
  offerSale (piece: Piece): boolean {
    if (this.counter !== 'sell' || valueOf(piece) === null) return false
    const most = this.adventure.inventory.spare(piece)
    if (most === 0) return false
    if (most === 1) return this.confirmSale(piece, 1, () => this.openCounter('sell'))
    this.sale = { piece, amount: 1, stage: 'way' }
    const again = () => this.offerSale(piece)
    this.options = [
      { label: '数量を選択して売る', choose: () => this.confirmSale(piece, 1, again, 'amount') },
      { label: '全て売る', choose: () => this.confirmSale(piece, most, again) },
      { label: 'やめる', choose: () => this.openCounter('sell') }
    ]
    return true
  }

  /** 売る数を決める。持っている数を超えない */
  setSaleAmount (amount: number): boolean {
    const { sale } = this
    if (sale?.stage !== 'amount') return false
    sale.amount = clamp(Math.floor(amount), 1, this.adventure.inventory.spare(sale.piece))
    return true
  }

  private confirmSale (piece: Piece, amount: number, back: () => boolean, stage: 'amount' | 'confirm' = 'confirm'): boolean {
    const sale = this.sale = { piece, amount, stage }
    this.options = [
      {
        label: '売る',
        choose: () => {
          this.adventure.sell(piece, PEOPLE[this.person].shop!, sale.amount)
          return this.openCounter('sell')
        }
      },
      { label: 'やめる', choose: back }
    ]
    return true
  }

  /** 1つ前の選択肢へ戻る。最後に並ぶ「戻る」「やめる」「今はやめておく」を選んだのと同じ。最初の選択肢では「立ち去る」なので、会話を終えて false を返す */
  back (): boolean {
    return this.options.at(-1)!.choose()
  }

  /** 並んでいる武具のうち、row 番目を選ぶ。すぐには鍛えず、渡す物と上がる値を見せて確かめる */
  offerForge (row: number): boolean {
    const work = this.counter === 'forge' ? this.bench[row] : undefined
    if (!work || !this.adventure.canForge(work.piece, work.worn)) return false
    this.order = work
    this.options = [
      {
        label: '鍛える',
        choose: () => {
          work.piece = this.adventure.forge(work.piece, work.worn) ?? work.piece
          return this.openCounter('forge')
        }
      },
      { label: 'やめる', choose: () => this.openCounter('forge') }
    ]
    return true
  }

  /** 最初の選択肢。用事のある依頼を上に並べる */
  private showTopics (): void {
    const { quests } = this.adventure
    const { topics, shop, bridge, forge } = PEOPLE[this.person]
    this.counter = null
    this.options = [
      ...quests.deliveriesTo(this.person).map(({ id, goal }): Option => ({ label: `「${ITEMS[goal.item].name}」を渡す`, choose: () => this.handOver(id, goal) })),
      ...quests.offeredBy(this.person).map(({ id, stage }): Option => {
        const { title } = QUESTS[id]
        if (stage === 'ready') return { label: `「${title}」を報告する`, choose: () => this.report(id) }
        if (stage === 'active') return { label: `「${title}」について`, choose: () => this.say(QUESTS[id].waiting) }
        return { label: `頼み事を聞く「${title}」`, choose: () => this.offer(id) }
      }),
      ...(shop ? [{ label: '品物を買う', choose: () => this.openCounter('buy') }] : []),
      ...(shop && SHOPS[shop].buys ? [{ label: '品物を売る', choose: () => this.openCounter('sell') }] : []),
      ...(forge ? [this.forgeOption(forge)] : []),
      ...(bridge ? [{ label: DIALOGUE.bridge, choose: () => this.say(bridge[this.adventure.bridgeStage]!) }] : []),
      ...topics.map(({ label, text }): Option => ({ label, choose: () => this.say(text) })),
      { label: '立ち去る', choose: () => false }
    ]
  }

  private say (text: string): boolean {
    this.speak(text)
    this.showTopics()
    return true
  }

  private speak (text: string): void {
    this.text = text
    this.line++
  }

  private offer (id: QuestId): boolean {
    this.speak(QUESTS[id].offer)
    this.options = [
      { label: '引き受ける', choose: () => this.accept(id) },
      { label: '今はやめておく', choose: () => this.say(PEOPLE[this.person].refused ?? PEOPLE[this.person].farewell) }
    ]
    return true
  }

  private accept (id: QuestId): boolean {
    return this.say(this.adventure.accept(id) ? QUESTS[id].waiting : DIALOGUE.noRoom)
  }

  private handOver (id: QuestId, { back }: Delivery): boolean {
    return this.say(this.adventure.handOver(id) ? back?.words ?? QUESTS[id].thanks : DIALOGUE.bagFull)
  }

  private report (id: QuestId): boolean {
    if (!this.adventure.turnIn(id)) return this.say(DIALOGUE.bagFull)
    this.concluded ||= QUESTS[id].final === true
    return this.say(QUESTS[id].thanks)
  }

  /** 武具を鍛える項目。まだ頼めないうちは訳を話し、火を落とした後は断る */
  private forgeOption ({ wanting, night }: { wanting: string, night: string }): Option {
    if (!this.adventure.canCommission) return { label: DIALOGUE.unforged, choose: () => this.say(wanting) }
    return { label: DIALOGUE.forge, choose: () => this.late ? this.say(night) : this.openCounter('forge') }
  }

  /** 買う画面、売る画面、鍛える画面のどれかを開く。戻っても台詞は変えず、続けてほかの画面へ移れるようにする */
  private openCounter (counter: Trade | 'forge'): boolean {
    if (counter === 'forge' && this.counter !== 'forge') this.bench = this.layOut()
    this.counter = counter
    this.sale = null
    this.order = null
    this.options = [{
      label: '戻る',
      choose: () => {
        this.showTopics()
        return true
      }
    }]
    return true
  }

  private shopView (side: Trade): NonNullable<DialogueView['shop']> {
    const { inventory } = this.adventure
    if (side === 'sell') {
      const goods = (Object.keys(inventory.counts) as Piece[]).filter((piece) => valueOf(piece) !== null && inventory.spare(piece) > 0)
      return {
        side, used: inventory.used,
        entries: goods.map((piece) => ({
          id: idOf(piece), piece, price: valueOf(piece)!, owned: inventory.count(piece), worn: inventory.isWorn(piece), available: true
        }))
      }
    }
    const shop = PEOPLE[this.person].shop!
    return {
      side, used: inventory.used,
      entries: SHOPS[shop].goods.map((id) => ({
        id, piece: id, price: ITEMS[id].price ?? 0, owned: inventory.count(id), worn: inventory.isWorn(id), available: this.adventure.canBuy(id, shop)
      }))
    }
  }

  private saleView (): SaleView | null {
    if (!this.sale) return null
    const { piece, amount, stage } = this.sale
    return { id: idOf(piece), piece, amount, stage, most: this.adventure.inventory.spare(piece), total: valueOf(piece)! * amount }
  }

  /** 鍛えられる武具を1つずつ並べる。身に着けている物が先で、黒の剣のように、鍛えられない物は出さない */
  private layOut (): Work[] {
    const { inventory } = this.adventure
    const pieces = (Object.keys(inventory.counts) as Piece[]).filter((piece) => SMITHING.limits[idOf(piece)] !== undefined)
    return [
      ...pieces.filter((piece) => inventory.isWorn(piece)).map((piece) => ({ piece, worn: true })),
      ...pieces.flatMap((piece) => Array.from({ length: inventory.spare(piece) }, () => ({ piece, worn: false })))
    ]
  }

  private workView ({ piece, worn }: Work): ForgeEntry {
    const { inventory } = this.adventure
    const next = nextForge(piece)
    return {
      id: idOf(piece), piece, power: powerOf(piece), worn,
      next: next && {
        piece: next.piece, power: powerOf(next.piece), gold: next.step.gold,
        materials: next.step.materials.map(({ id, count }) => ({ id, count, held: inventory.count(id) }))
      },
      available: this.adventure.canForge(piece, worn)
    }
  }
}

/** 最後の依頼を果たした後の結び。読み終えても旅は続けられる */
export class Epilogue implements Dialogue {
  private page = 0
  private readonly pages: string[]

  constructor (name: string, leaning: Leaning) {
    this.pages = [EPILOGUE.opening, EPILOGUE.land[leaning], EPILOGUE.closing(name)]
  }

  get view (): DialogueView {
    const isLast = this.page === this.pages.length - 1
    return {
      speaker: EPILOGUE.title, role: EPILOGUE.role, text: this.pages[this.page]!, line: this.page,
      options: [isLast ? '旅を続ける' : '続きを読む'], ...PLAIN
    }
  }

  choose (): boolean {
    if (this.page === this.pages.length - 1) return false
    this.page++
    return true
  }
}

/** 眠っている住人の様子を見る。相手は起きず、会話にはならない */
export class Slumber implements Dialogue {
  readonly view: DialogueView = { speaker: '', role: '', text: DIALOGUE.asleep, line: 0, options: ['離れる'], ...PLAIN }

  choose (): boolean {
    return false
  }
}

/** 焚き火のそばで、いつまで過ごすかを選ぶ */
export class Campfire implements Dialogue {
  /** 選んだ過ごし方。休まずに離れるなら null */
  choice: RestChoice | null = null
  readonly view: DialogueView

  constructor (hour: number) {
    const { name, text, choices } = REST
    this.view = {
      speaker: name, role: describeHour(hour), text, line: 0, ...PLAIN,
      options: [...choices.map((choice) => `${isWithin(hour, choice.hour, choice.ends) ? '次の' : ''}${choice.name}まで過ごす`), '離れる']
    }
  }

  choose (index: number): boolean {
    this.choice = REST.choices[index] ?? null
    return false
  }
}

/** 刻文を読む */
export class Reading implements Dialogue {
  constructor (private readonly id: InscriptionId) {}

  get view (): DialogueView {
    const { title, text } = INSCRIPTIONS[this.id]
    return { speaker: title, role: '刻文', text, line: 0, options: ['離れる'], ...PLAIN }
  }

  choose (): boolean {
    return false
  }
}
