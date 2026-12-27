import { DIALOGUE } from '../../data/dialogue'
import { EPILOGUE } from '../../data/epilogue'
import { ITEMS, SHOPS, type ItemId } from '../../data/items'
import { PEOPLE, type PersonId } from '../../data/people'
import { INSCRIPTIONS, type InscriptionId } from '../../data/places'
import { QUESTS, type Delivery, type QuestId } from '../../data/quests'
import { REST, type RestChoice } from '../../data/rest'
import type { Adventure } from './Adventure'
import { describeHour, isWithin } from './Clock'
import type { Leaning } from './CosmicBalance'

/** 買う画面か、売る画面か */
export type Trade = 'buy' | 'sell'

export interface ShopEntry {
  id: ItemId
  /** 売り買いの値段と、持っている数。worn なら、そのうち1つを身に着けている */
  price: number
  owned: number
  worn: boolean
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
}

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

export class Conversation implements Dialogue {
  /** この会話で最後の依頼を果たしたか */
  concluded = false
  private text: string
  private line = 0
  private options: Option[] = []
  /** 開いている店の画面 */
  private trade: Trade | null = null

  /** late は、家に帰った後に訪ねたとき */
  constructor (readonly person: PersonId, private readonly adventure: Adventure, late = false) {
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
      shop: this.trade && this.shopView(this.trade)
    }
  }

  choose (index: number): boolean {
    return this.options[index]?.choose() ?? true
  }

  buy (id: ItemId): boolean {
    const { shop } = PEOPLE[this.person]
    return this.trade === 'buy' && shop !== undefined && this.adventure.buy(id, shop)
  }

  sell (id: ItemId): boolean {
    const { shop } = PEOPLE[this.person]
    return this.trade === 'sell' && shop !== undefined && this.adventure.sell(id, shop)
  }

  /** 最初の選択肢。用事のある依頼を上に並べる */
  private showTopics (): void {
    const { quests } = this.adventure
    const { topics, shop, bridge } = PEOPLE[this.person]
    this.trade = null
    this.options = [
      ...quests.deliveriesTo(this.person).map(({ id, goal }): Option => ({ label: `「${ITEMS[goal.item].name}」を渡す`, choose: () => this.handOver(id, goal) })),
      ...quests.offeredBy(this.person).map(({ id, stage }): Option => {
        const { title } = QUESTS[id]
        if (stage === 'ready') return { label: `「${title}」を報告する`, choose: () => this.report(id) }
        if (stage === 'active') return { label: `「${title}」について`, choose: () => this.say(QUESTS[id].waiting) }
        return { label: `頼み事を聞く「${title}」`, choose: () => this.offer(id) }
      }),
      ...(shop ? [{ label: '品物を買う', choose: () => this.openShop('buy') }] : []),
      ...(shop && SHOPS[shop].buys ? [{ label: '品物を売る', choose: () => this.openShop('sell') }] : []),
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

  /** 買う画面か売る画面を開く。戻っても台詞は変えず、続けてもう一方へ移れるようにする */
  private openShop (side: Trade): boolean {
    this.trade = side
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
      const goods = (Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].value !== undefined && inventory.spare(id) > 0)
      return {
        side, used: inventory.used,
        entries: goods.map((id) => ({ id, price: ITEMS[id].value!, owned: inventory.count(id), worn: inventory.isWorn(id), available: true }))
      }
    }
    const shop = PEOPLE[this.person].shop!
    return {
      side, used: inventory.used,
      entries: SHOPS[shop].goods.map((id) => ({
        id, price: ITEMS[id].price ?? 0, owned: inventory.count(id), worn: inventory.isWorn(id), available: this.adventure.canBuy(id, shop)
      }))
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
      options: [isLast ? '旅を続ける' : '続きを読む'], shop: null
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
  readonly view: DialogueView = { speaker: '', role: '', text: DIALOGUE.asleep, line: 0, options: ['離れる'], shop: null }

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
      speaker: name, role: describeHour(hour), text, line: 0, shop: null,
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
    return { speaker: title, role: '刻文', text, line: 0, options: ['離れる'], shop: null }
  }

  choose (): boolean {
    return false
  }
}
