import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { BALANCE, BOONS } from '../../data/balance'
import { GRAUEN } from '../../data/counties/grauen'
import { CLOCK } from '../../data/daylight'
import { BAG_SLOTS, ITEMS, SHOPS, STACK_LIMITS, STARTING_GEAR, type ItemId } from '../../data/items'
import { LOOT } from '../../data/loot'
import { PEOPLE, type PersonId } from '../../data/people'
import { CHESTS, INSCRIPTIONS, type ChestId, type InscriptionId } from '../../data/places'
import { QUEST_ORDER, QUESTS, type QuestId } from '../../data/quests'
import type { EnemyKind } from '../../data/world'
import { createRandom } from '../../game/core/math'
import { noticesFor, rewardFor } from '../../game/core/snapshots'
import { Adventure } from '../../game/systems/Adventure'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { Campfire, Conversation, Epilogue, Reading } from '../../game/systems/conversation'
import { DEFAULT_NAME, NAME_LENGTH, parseSave, SAVE_VERSION, toHeroName, withEquipment, type SaveData } from '../../game/systems/saveData'

const MAX_POTIONS = STACK_LIMITS.potion

let adventure: Adventure
let events: CombatEvent[]

beforeEach(() => {
  events = []
  adventure = new Adventure((event) => events.push(event), createRandom(5), () => ({ x: 0, y: 0, z: 0 }))
})

const record = (): SaveData => ({
  version: SAVE_VERSION, name: '灰の人', hour: 21.5, county: GRAUEN.id, position: { x: 1, y: 2, z: 3 }, yaw: 0.4, health: 80, stamina: 60, mana: 40,
  ...adventure.record()
})

describe('所持品と装備', () => {
  it('旅の始まりの装備では、与える傷も受ける傷も基準のまま', () => {
    const { inventory } = adventure
    expect([inventory.attackScale, inventory.damageScale]).toEqual([1, 1])
    expect(inventory.gold).toBe(STARTING_GEAR.gold)
  })

  it('装備を替えると攻撃力と防御力が変わり、持っていない物や装備でない物には替えられない', () => {
    const { inventory } = adventure
    expect(inventory.equip('steelSword')).toBe(false)
    expect(inventory.equip('potion')).toBe(false)
    inventory.add('steelSword')
    inventory.add('plateArmor')
    expect([inventory.equip('steelSword'), inventory.equip('plateArmor')]).toEqual([true, true])
    expect(inventory.attack).toBe(ITEMS.steelSword.power)
    expect(inventory.attackScale).toBeGreaterThan(1)
    expect(inventory.damageScale).toBeLessThan(0.9)
  })

  it('武具を外すと、その分の攻撃力と防御力がなくなり、着けていない物は外せない', () => {
    const { inventory } = adventure
    inventory.add('steelSword')
    expect([inventory.unequip('steelSword'), inventory.unequip('potion')]).toEqual([false, false])
    expect([inventory.unequip('ironSword'), inventory.unequip('kiteShield')]).toEqual([true, true])
    expect([inventory.attack, inventory.defense]).toEqual([0, ITEMS.leatherArmor.power])
    inventory.unequip('leatherArmor')
    expect(inventory.equipment).toEqual({ sword: null, shield: null, armor: null })
    expect(inventory.damageScale).toBeGreaterThan(1)
    // 外しても、持ってはいる
    expect(inventory.count('ironSword')).toBe(1)
    expect(inventory.equip('ironSword')).toBe(true)
    expect(inventory.attackScale).toBe(1)
  })

  it('薬は決まった数までしか持てない', () => {
    const { inventory } = adventure
    expect(inventory.add('potion', 20)).toBe(MAX_POTIONS - 3)
    expect(inventory.count('potion')).toBe(MAX_POTIONS)
  })

  it('道具は1つずつ捨てられ、武具と依頼の品は捨てられない', () => {
    const { inventory } = adventure
    inventory.add('woodenBird')
    inventory.add('starPlate')
    expect(['ironSword', 'leatherArmor', 'woodenBird', 'plumbBob'].map((id) => adventure.discard(id as ItemId))).toEqual([false, false, false, false])
    expect(inventory.count('woodenBird')).toBe(1)
    events.length = 0
    expect([adventure.discard('potion'), adventure.discard('starPlate'), adventure.discard('starPlate')]).toEqual([true, true, false])
    expect([inventory.count('potion'), inventory.count('starPlate')]).toEqual([2, 0])
    expect(events.map(({ type }) => type)).toEqual(['discard', 'discard'])
    // 依頼で届ける物は、どれも捨てられない
    for (const { goal } of Object.values(QUESTS)) {
      if (goal.type !== 'bring') continue
      inventory.add(goal.item)
      expect(adventure.discard(goal.item), goal.item).toBe(false)
    }
  })

  it('荷物の枠は、縦6横6の36。今ある品物は、すべての種類を一度に持てる', () => {
    const { inventory } = adventure
    for (const id of Object.keys(ITEMS) as ItemId[]) inventory.add(id)
    expect([BAG_SLOTS, inventory.used]).toEqual([36, Object.keys(ITEMS).length])
  })

  it('品物ごとに、別の絵がある', () => {
    const images = Object.keys({ ...ITEMS, gold: null }).map((id) => readFileSync(`public/assets/icons/${id}.webp`).toString('base64'))
    expect(new Set(images).size).toBe(images.length)
  })
})

describe('商人', () => {
  it('金貨を払って買い、足りなければ買えず、同じ装備は二つ買えない', () => {
    const { inventory } = adventure
    expect(adventure.buy('wardenShield', 'merchant')).toBe(false)
    inventory.gold = 500
    expect(adventure.buy('wardenShield', 'merchant')).toBe(true)
    expect(inventory.gold).toBe(500 - ITEMS.wardenShield.price!)
    expect(adventure.buy('wardenShield', 'merchant')).toBe(false)
    // 店に並んでいない物は買えない
    expect(adventure.buy('steelSword', 'merchant')).toBe(false)
    expect(adventure.buy('blackSword', 'smith')).toBe(false)
  })

  it('遺物と戦利品は商人だけが買い取り、装備は売れない', () => {
    adventure.inventory.add('bronzeShard')
    expect(adventure.sell('bronzeShard', 'smith')).toBe(false)
    expect(adventure.sell('ironSword', 'merchant')).toBe(false)
    expect(adventure.sell('bronzeShard', 'merchant')).toBe(true)
    expect(adventure.inventory.gold).toBe(STARTING_GEAR.gold + ITEMS.bronzeShard.value!)
    expect(adventure.sell('bronzeShard', 'merchant')).toBe(false)
    adventure.slay('hound')
    expect([adventure.sell('houndPelt', 'smith'), adventure.sell('houndPelt', 'merchant')]).toEqual([false, true])
  })
})

describe('依頼', () => {
  const stage = (id: QuestId) => adventure.quests.stageOf(id)

  it('受けてから倒した数だけを数え、そろうと報告でき、報酬は一度だけ受け取れる', () => {
    adventure.slay('hound')
    adventure.accept('hounds')
    for (let i = 0; i < 4; i++) adventure.slay('hound')
    adventure.slay('marauder')
    expect([stage('hounds'), adventure.quests.progressOf('hounds', adventure.facts)]).toEqual(['active', [4, 5]])
    expect(adventure.turnIn('hounds')).toBe(false)
    adventure.slay('hound')
    expect(stage('hounds')).toBe('ready')
    const { gold } = adventure.inventory
    expect(adventure.turnIn('hounds')).toBe(true)
    expect(adventure.inventory.gold).toBe(gold + QUESTS.hounds.reward.gold)
    expect(adventure.inventory.count('potion')).toBe(5)
    expect(adventure.turnIn('hounds')).toBe(false)
    expect(adventure.accept('hounds')).toBe(false)
  })

  it('刻文を先に読み、小鳥を先に拾っていても、受けた時に達成になる', () => {
    for (const id of Object.keys(INSCRIPTIONS) as InscriptionId[]) adventure.read(id)
    adventure.open('hunter')
    adventure.accept('ruins')
    adventure.accept('woodenBird')
    expect([stage('ruins'), stage('woodenBird')]).toEqual(['ready', 'ready'])
    adventure.turnIn('woodenBird')
    expect(adventure.inventory.count('woodenBird')).toBe(0)
  })

  it('青銅喰いの依頼は、二つ果たすと頼まれる。先に倒していても受けられる', () => {
    expect(stage('bronzeEater')).toBe('locked')
    expect(adventure.accept('bronzeEater')).toBe(false)
    adventure.slay('beast')
    for (const id of Object.keys(INSCRIPTIONS) as InscriptionId[]) adventure.read(id)
    adventure.open('hunter')
    for (const id of ['ruins', 'woodenBird'] as const) {
      adventure.accept(id)
      adventure.turnIn(id)
    }
    expect(stage('bronzeEater')).toBe('available')
    adventure.accept('bronzeEater')
    expect(stage('bronzeEater')).toBe('ready')
  })

  it('依頼と宝箱の品が、実際の配置で果たせる数になっている', () => {
    for (const id of QUEST_ORDER) {
      const { goal } = QUESTS[id]
      if (goal.type === 'slay') {
        const always = GRAUEN.enemies.filter(({ kind, balance }) => kind === goal.kind && !balance)
        expect(always.length, id).toBeGreaterThanOrEqual(goal.count)
      }
      if (goal.type === 'inspect') expect(goal.count).toBe(Object.keys(INSCRIPTIONS).length)
      if (goal.type === 'bring') expect(Object.values(CHESTS).some(({ items }) => items && goal.item in items)).toBe(true)
    }
  })

  it('遺跡の宝箱の剣は、始めの剣より強く、店の剣には及ばない。黒の剣は、まだどこからも手に入らない', () => {
    expect(CHESTS.hall.items).toEqual({ soldierSword: 1 })
    expect(ITEMS.soldierSword.power).toBeGreaterThan(ITEMS.ironSword.power!)
    expect(ITEMS.soldierSword.power).toBeLessThan(ITEMS.steelSword.power!)
    const found = [
      ...Object.values(CHESTS).map(({ items }) => items), ...Object.values(QUESTS).map(({ reward }) => reward.items), STARTING_GEAR.items
    ].flatMap((items) => Object.keys(items ?? {}))
    expect([...found, ...SHOPS.merchant.goods, ...SHOPS.smith.goods]).not.toContain('blackSword')
  })
})

describe('宝箱と報酬', () => {
  it('宝箱は一度しか開かない', () => {
    const { gold } = adventure.inventory
    expect(adventure.open('fort')).toBe(true)
    expect(adventure.open('fort')).toBe(false)
    expect(adventure.inventory.gold).toBe(gold + CHESTS.fort.gold!)
    expect(adventure.inventory.count('starPlate')).toBe(1)
  })

  /** 何度も倒して、1体ごとに得た金貨と品物を集める */
  const plunder = (kind: EnemyKind, times: number) => {
    events.length = 0
    for (let i = 0; i < times; i++) {
      adventure.slay(kind)
      // 荷物の上限に掛からないようにする
      for (const { id } of LOOT[kind].items) adventure.inventory.remove(id, adventure.inventory.count(id))
    }
    return events.flatMap((event) => event.type === 'gain' ? [event] : [])
  }

  it('略奪者は決まった範囲の金貨を落とし、ときどき品物も落とす', () => {
    const { min, max } = LOOT.marauder.gold!
    const gains = plunder('marauder', 60)
    expect(gains).toHaveLength(60)
    for (const { gold } of gains) {
      expect(gold).toBeGreaterThanOrEqual(min)
      expect(gold).toBeLessThanOrEqual(max)
    }
    for (const { id } of LOOT.marauder.items) {
      const dropped = gains.filter(({ items }) => items[id]).length
      expect(dropped, id).toBeGreaterThan(0)
      expect(dropped, id).toBeLessThan(60)
    }
  })

  it.each(['hound', 'wraith', 'beast'] as const)('%s は金貨を持たず、売れる物を必ず落とす', (kind) => {
    const gains = plunder(kind, 40)
    for (const { gold, items } of gains) {
      const ids = Object.keys(items) as ItemId[]
      expect(gold).toBe(0)
      expect(ids.length).toBeGreaterThan(0)
      for (const id of ids) expect(ITEMS[id].value, id).toBeGreaterThan(0)
    }
    for (const { id } of LOOT[kind].items) expect(gains.some(({ items }) => items[id]), id).toBe(true)
  })

  it('落とした物を持ち切れなければ、増えた分だけを受け取って知らせる', () => {
    const { inventory } = adventure
    inventory.add('beastFang', STACK_LIMITS.spoil - 1)
    events.length = 0
    adventure.slay('beast')
    expect([inventory.count('beastFang'), inventory.count('beastHorn')]).toEqual([STACK_LIMITS.spoil, 1])
    expect(events.flatMap(noticesFor).map(({ text }) => text)).toEqual(['青銅喰いの角 +1、青銅喰いの牙 +1', '荷物がいっぱいで、持ち切れない'])
  })

  it('宝箱と依頼の礼は中央に、敵が落とした物は端に知らせ、同じ物を両方には出さない', () => {
    const shown = () => {
      const gains = events.splice(0).filter(({ type }) => type === 'gain')
      return { rewards: gains.map(rewardFor), notices: gains.flatMap(noticesFor) }
    }
    adventure.open('hunter')
    expect(shown()).toEqual({ rewards: [{ title: '宝箱から手に入れた', gold: 15, items: [{ id: 'woodenBird', count: 1 }] }], notices: [] })
    adventure.quests.records.set('hounds', { stage: 'ready', count: 5 })
    adventure.turnIn('hounds')
    expect(shown()).toEqual({ rewards: [{ title: '「門の外の野犬」の報酬を受け取った', gold: 60, items: [{ id: 'potion', count: 2 }] }], notices: [] })
    adventure.slay('hound')
    const hunted = shown()
    expect(hunted.rewards).toEqual([null])
    expect(hunted.notices.map(({ text }) => text)).toEqual([expect.stringMatching(/^野犬の毛皮 \+1(、野犬の尾 \+1)?$/)])
    adventure.slay('marauder')
    expect(shown().notices.map(({ text }) => text)).toEqual([expect.stringMatching(/^金貨 \+(1[2-9]|20)(、|$)/)])
  })

  it('持ち切れなかった薬は、受け取った物として出さない', () => {
    adventure.inventory.add('potion', MAX_POTIONS)
    adventure.open('field')
    expect(events.map(rewardFor).filter(Boolean)).toEqual([{ title: '宝箱から手に入れた', gold: 0, items: [{ id: 'bronzeShard', count: 1 }] }])
  })

  it('序盤の依頼と敵だけで、最初の装備が買える', () => {
    const first = Math.min(...[...SHOPS.merchant.goods, ...SHOPS.smith.goods].filter((id) => ITEMS[id].kind !== 'potion').map((id) => ITEMS[id].price!))
    const { goal, reward } = QUESTS.hounds
    const pelts = goal.type === 'slay' ? goal.count * ITEMS.houndPelt.value! : 0
    expect(STARTING_GEAR.gold + reward.gold + pelts + QUESTS.ruins.reward.gold).toBeGreaterThanOrEqual(first)
    expect(STARTING_GEAR.gold).toBeLessThan(first)
  })
})

describe('宇宙の均衡', () => {
  it('黒の剣を持っていても、祈り、敵を倒し、依頼を果たすだけでは動かない', () => {
    adventure.inventory.add('blackSword')
    adventure.pray('chaos')
    for (const kind of Object.keys(LOOT) as EnemyKind[]) adventure.slay(kind)
    for (const id of QUEST_ORDER) {
      adventure.quests.records.set(id, { stage: 'ready', count: 5 })
      expect(adventure.turnIn(id)).toBe(true)
    }
    expect(adventure.balance.value).toBe(0)
  })

  it('黒の剣を持たない記録は、均衡が動いていても釣り合った所から始める', () => {
    adventure.inventory.add('blackSword')
    adventure.balance.value = 14
    const held = record()
    adventure.restore(held)
    expect(adventure.balance.value).toBe(14)
    const { blackSword, ...items } = held.items
    expect(blackSword).toBe(1)
    adventure.restore({ ...held, items })
    expect(adventure.balance.value).toBe(0)
  })

  it('祭壇の加護は1つだけで、時間が過ぎると切れる', () => {
    adventure.pray('chaos')
    expect(adventure.modifiers.dealt).toBeGreaterThan(1)
    adventure.pray('law')
    expect([adventure.modifiers.dealt, adventure.modifiers.taken < 1]).toEqual([1, true])
    adventure.update(BOONS.law.duration - 1)
    expect(adventure.boon?.id).toBe('law')
    adventure.update(2)
    expect([adventure.boon, adventure.modifiers.taken]).toEqual([null, 1])
    expect(events.at(-1)?.type).toBe('boonEnd')
  })

  it('上限を超えて傾かず、傾きに応じて呼び名と現れる敵が変わる', () => {
    for (let i = 0; i < 20; i++) adventure.balance.shift(-14)
    expect([adventure.balance.value, adventure.balance.leaning]).toEqual([-BALANCE.limit, 'law'])
    const present = (value: number, kind: string) => {
      adventure.balance.value = value
      return GRAUEN.enemies.filter((spawn) => spawn.kind === kind && adventure.balance.allows(spawn.balance)).length
    }
    expect(present(90, 'wraith')).toBeGreaterThan(present(0, 'wraith') + 4)
    expect(present(-90, 'wraith')).toBeLessThan(present(0, 'wraith'))
    expect(present(-90, 'marauder')).toBeGreaterThan(present(0, 'marauder'))
    expect(present(90, 'hound')).toBeLessThan(present(0, 'hound'))
  })
})

describe('会話', () => {
  const open = (person: PersonId) => new Conversation(person, adventure)
  const pick = (talk: Conversation, label: string) => {
    const index = talk.view.options.findIndex((option) => option.includes(label))
    expect(index, `${label} / ${talk.view.options.join('、')}`).toBeGreaterThanOrEqual(0)
    return talk.choose(index)
  }

  it('依頼を聞いて引き受け、果たした後に報告すると報酬を得る', () => {
    const talk = open('keeper')
    expect(talk.view.line).toBe(0)
    pick(talk, QUESTS.hounds.title)
    expect(talk.view.text).toBe(QUESTS.hounds.offer)
    expect(talk.view.line).toBe(1)
    pick(talk, '今はやめておく')
    expect(adventure.quests.stageOf('hounds')).toBe('available')
    pick(talk, QUESTS.hounds.title)
    pick(talk, '引き受ける')
    expect(adventure.quests.stageOf('hounds')).toBe('active')
    for (let i = 0; i < 5; i++) adventure.slay('hound')
    const later = open('keeper')
    pick(later, '報告する')
    expect(later.view.text).toBe(QUESTS.hounds.thanks)
    expect(adventure.quests.stageOf('hounds')).toBe('done')
    expect(pick(later, '立ち去る')).toBe(false)
  })

  it('買う画面でだけ買え、買えない品はそう示す', () => {
    const talk = open('merchant')
    expect(talk.buy('potion')).toBe(false)
    const { line } = talk.view
    pick(talk, '品物を買う')
    expect(talk.view.shop!.side).toBe('buy')
    expect(talk.view.shop!.entries.map(({ id, available }) => [id, available])).toEqual([['potion', true], ['wardenShield', false]])
    expect(talk.buy('potion')).toBe(true)
    expect(adventure.inventory.count('potion')).toBe(4)
    // 売り買いの間は台詞が変わらず、画面で書き出し直さない
    expect(talk.view.line).toBe(line)
    adventure.inventory.add('bronzeShard')
    expect(talk.sell('bronzeShard')).toBe(false)
    expect(talk.view.options).toEqual(['戻る'])
    pick(talk, '戻る')
    expect(talk.view.shop).toBeNull()
    expect(talk.view.line).toBe(line)
    expect(talk.buy('potion')).toBe(false)
  })

  it('売る画面には売れる物だけが並び、売り切ると空になる。鍛冶屋は引き取らない', () => {
    const talk = open('merchant')
    adventure.inventory.add('bronzeShard')
    pick(talk, '品物を売る')
    const { price } = talk.view.shop!.entries[0]!
    expect(talk.view.shop).toEqual({ side: 'sell', used: adventure.inventory.used, entries: [{ id: 'bronzeShard', price: ITEMS.bronzeShard.value, owned: 1, available: true }] })
    const { gold } = adventure.inventory
    expect(talk.buy('potion')).toBe(false)
    expect(talk.sell('potion')).toBe(false)
    expect(talk.sell('bronzeShard')).toBe(true)
    expect(adventure.inventory.gold).toBe(gold + price)
    expect(talk.view.shop).toEqual({ side: 'sell', used: adventure.inventory.used, entries: [] })
    // 続けて買う画面へ移れる
    pick(talk, '戻る')
    pick(talk, '品物を買う')
    expect(talk.view.shop!.side).toBe('buy')
    expect(open('smith').view.options).toContain('品物を買う')
    expect(open('smith').view.options).not.toContain('品物を売る')
  })

  it('均衡と青銅喰いの討伐で挨拶が変わる', () => {
    const { greeting } = PEOPLE.keeper
    expect(open('keeper').view.text).toBe(greeting.even)
    adventure.balance.value = 60
    expect(open('keeper').view.text).toBe(greeting.chaos)
    adventure.balance.value = 0
    adventure.beastSlain = true
    expect(open('keeper').view.text).toBe(greeting.peace)
  })

  it('夜に家を訪ねると、昼とは違う挨拶をし、用件はいつもどおり聞ける', () => {
    for (const id of Object.keys(PEOPLE) as PersonId[]) {
      const late = new Conversation(id, adventure, true)
      expect(late.view.text, id).toBe(PEOPLE[id].greeting.night)
      expect(late.view.options, id).toEqual(open(id).view.options)
    }
  })

  it('刻文は読んだら閉じる', () => {
    const reading = new Reading('hall')
    expect(reading.view.text).toBe(INSCRIPTIONS.hall.text)
    expect(reading.choose()).toBe(false)
  })
})

describe('結び', () => {
  it('最後の依頼を報告した会話だけが結びへ続き、均衡で一節が変わる', () => {
    adventure.slay('beast')
    for (const id of Object.keys(INSCRIPTIONS) as InscriptionId[]) adventure.read(id)
    adventure.open('hunter')
    adventure.accept('woodenBird')
    adventure.turnIn('woodenBird')
    const report = (id: QuestId) => {
      adventure.accept(id)
      const talk = new Conversation(QUESTS[id].giver, adventure)
      talk.choose(talk.view.options.findIndex((label) => label.includes(QUESTS[id].title)))
      return talk.concluded
    }
    expect([report('ruins'), report('bronzeEater')]).toEqual([false, true])

    const read = (leaning: 'law' | 'even' | 'chaos') => {
      const epilogue = new Epilogue('ミラ', leaning)
      const pages = [epilogue.view.text]
      while (epilogue.choose()) pages.push(epilogue.view.text)
      return pages
    }
    expect(read('even').at(-1)).toContain('ミラ')
    expect(new Set((['law', 'even', 'chaos'] as const).map((leaning) => read(leaning)[1])).size).toBe(3)
  })
})

describe('焚き火', () => {
  it('朝まで過ごすか、夜まで過ごすか、離れるかを選べる', () => {
    const chosen = (index: number) => {
      const fire = new Campfire(15.5)
      expect(fire.choose(index)).toBe(false)
      return fire.choice?.hour ?? null
    }
    expect(new Campfire(15.5).view).toMatchObject({ role: '昼下がり 15時', options: ['朝まで過ごす', '夜まで過ごす', '離れる'] })
    expect([0, 1, 2].map(chosen)).toEqual([7, 20, null])
  })

  it('もう朝か夜になっていれば、次の日まで過ごすことが分かる', () => {
    const labels = (hour: number) => new Campfire(hour).view.options.slice(0, 2)
    expect(labels(6)).toEqual(['朝まで過ごす', '夜まで過ごす'])
    expect(labels(8)).toEqual(['次の朝まで過ごす', '夜まで過ごす'])
    expect(labels(23)).toEqual(['朝まで過ごす', '次の夜まで過ごす'])
    expect(labels(2)).toEqual(['朝まで過ごす', '次の夜まで過ごす'])
  })
})

describe('保存', () => {
  it('装備の変更だけを記録へ写し、記録にない物は写さない', () => {
    const { inventory } = adventure
    inventory.add('mailArmor')
    const saved = record()
    inventory.add('steelSword')
    inventory.equip('mailArmor')
    inventory.equip('steelSword')
    const next = withEquipment(saved, inventory.equipment)
    expect(next.equipment).toEqual({ ...saved.equipment, armor: 'mailArmor' })
    expect({ ...next, equipment: saved.equipment }).toEqual(saved)
  })

  it('文字にして読み戻すと、旅の状態が元どおりになる', () => {
    adventure.accept('hounds')
    adventure.slay('hound')
    adventure.open('hall')
    adventure.read('hall')
    adventure.pray('chaos')
    adventure.inventory.equip('blackSword')
    adventure.slay('beast')
    const saved = record()
    const loaded = parseSave(JSON.parse(JSON.stringify(saved)))
    expect(loaded).toEqual(saved)
    const other = new Adventure(() => {}, createRandom(1), () => ({ x: 0, y: 0, z: 0 }))
    other.restore(loaded!)
    expect(other.record()).toEqual(adventure.record())
    // 加護は保存しない
    expect(other.boon).toBeNull()
  })

  it('形式が違うか、壊れた内容は読み込まない', () => {
    const saved = record()
    const broken: unknown[] = [
      null, 'text', [], {}, { ...saved, version: 0 }, { ...saved, position: { x: 1, y: 2 } }, { ...saved, position: { x: 9999, y: 0, z: 0 } },
      { ...saved, county: undefined }, { ...saved, county: 'nowhere' }, { ...saved, county: 'constructor' },
      { ...saved, health: 'full' }, { ...saved, gold: null }, { ...saved, equipment: { ...saved.equipment, sword: 'leatherArmor' } },
      { ...saved, equipment: { ...saved.equipment, sword: 'steelSword' } }
    ]
    for (const value of broken) expect(parseSave(value), JSON.stringify(value)?.slice(0, 80)).toBeNull()
  })

  it('名前を変える前の記録は、依頼と所持品を引き継いで読む', () => {
    const { items, ...rest } = record()
    const old = {
      ...rest, version: 1, items: { ...items, weepingRust: 1, handBell: 1, bellShard: 2, tuningFork: 1, clapper: 1 },
      equipment: { ...rest.equipment, sword: 'weepingRust' },
      quests: { hounds: { stage: 'done', count: 5 }, handBell: { stage: 'ready', count: 1 }, bellEater: { stage: 'active', count: 0 } }
    }
    const loaded = parseSave(old)!
    expect(loaded.version).toBe(SAVE_VERSION)
    expect(loaded.hour).toBe(CLOCK.start)
    expect(loaded.items).toEqual({ ...items, blackSword: 1, woodenBird: 1, bronzeShard: 2, plumbBob: 1, bronzeFinger: 1 })
    expect(loaded.quests).toEqual({
      hounds: { stage: 'done', count: 5 }, woodenBird: { stage: 'ready', count: 1 }, bronzeEater: { stage: 'active', count: 0 }
    })
    expect(loaded.equipment).toEqual({ ...rest.equipment, sword: 'blackSword' })
    const middle = {
      items: { ...items, blackSword: 1, herbScale: 1, balanceShard: 3, counterweight: 1 }, quests: { balanceEater: { stage: 'ready', count: 1 } }
    }
    for (const version of [2, 3]) {
      const read = parseSave({ ...rest, ...middle, version })!
      expect(read.items).toEqual({ ...items, blackSword: 1, woodenBird: 1, bronzeShard: 3, bronzeFinger: 1 })
      expect(read.quests).toEqual({ bronzeEater: { stage: 'ready', count: 1 } })
    }
  })

  it('武具を外した記録を読み戻せて、版6までの記録も、時刻と装備を引き継ぎ、グラウエン郡から続ける', () => {
    adventure.inventory.unequip('kiteShield')
    const saved = record()
    expect(parseSave(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
    expect(saved.equipment.shield).toBeNull()
    adventure.inventory.equip('kiteShield')
    const { county, ...old } = record()
    for (const version of [5, 6]) expect(parseSave({ ...old, version })).toEqual({ ...old, version: SAVE_VERSION, county })
    expect(county).toBe('grauen')
    // 記録した後で外しても、記録の中の装備に写す
    expect(withEquipment(record(), saved.equipment).equipment).toEqual(saved.equipment)
  })

  it('時刻の無い版4の記録は、旅の始まりの時刻から続ける', () => {
    const { hour, ...rest } = record()
    expect(parseSave({ ...rest, county: undefined, version: 4 })).toEqual({ ...rest, version: SAVE_VERSION, hour: CLOCK.start })
    expect(parseSave({ ...rest, version: SAVE_VERSION })).toBeNull()
    expect(parseSave({ ...rest, version: SAVE_VERSION, hour: hour + 24 })!.hour).toBeCloseTo(hour)
  })

  it('範囲を外れた値は収め、知らない品物や依頼は捨てる', () => {
    const saved = record()
    const loaded = parseSave({
      ...saved, health: 900, mana: -5, balance: 400, gold: 12.7, items: { ...saved.items, potion: 99, excalibur: 1 },
      quests: { hounds: { stage: 'active', count: 2 }, unknown: { stage: 'done', count: 0 }, ruins: { stage: 'odd', count: 1 } }, openedChests: ['hall', 'hall', 'nowhere']
    })!
    expect([loaded.health, loaded.mana, loaded.balance, loaded.gold]).toEqual([100, 0, BALANCE.limit, 12])
    expect(loaded.items.potion).toBe(MAX_POTIONS)
    expect(Object.keys(loaded.items) as ItemId[]).not.toContain('excalibur')
    expect(loaded.quests).toEqual({ hounds: { stage: 'active', count: 2 } })
    expect(loaded.openedChests).toEqual(['hall'] satisfies ChestId[])
  })

  it('名前は前後の空白を除き、長すぎる分を切り、空なら既定の名にする', () => {
    expect(toHeroName('  灰の人 ')).toBe('灰の人')
    expect(toHeroName('')).toBe(DEFAULT_NAME)
    expect([...toHeroName('あ'.repeat(40))].length).toBe(NAME_LENGTH)
  })
})
