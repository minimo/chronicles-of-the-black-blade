import { expect, test, type Page } from '@playwright/test'
import { GRAUEN } from '../../data/counties/grauen'
import { SHRINES } from '../../data/counties/grauen/places'
import { ROUTINES } from '../../data/counties/grauen/routines'
import { DIALOGUE } from '../../data/dialogue'
import { ROOM } from '../../data/dwellings'
import { BAG_SLOTS, STARTING_GEAR } from '../../data/items'
import { PEOPLE } from '../../data/people'
import { CHESTS } from '../../data/places'
import { restingFires } from '../../data/rest'
import structureParts from '../../data/structureParts.json' with { type: 'json' }
import { localToWorld } from '../../game/core/math'
import { skipPrologue } from './prologue'
import { facing, placeSave, SAVE_KEY } from './savedGame'

test.setTimeout(150_000)

test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  Object.assign(page, { problems })
  await page.addInitScript(() => { navigator.getGamepads = () => [] })
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { problems: string[] }).problems).toEqual([])
})

const resume = async (page: Page, slot = 1) => {
  await page.getByTestId(`continue-${slot}`).click({ timeout: 90_000 })
  await expect(page.getByTestId('title-screen')).toBeHidden()
}
const gauge = async (page: Page, name: string) => Number(await page.getByRole('meter', { name }).getAttribute('aria-valuenow'))
/** 初めての品物の詳細を閉じる。連打で閉じないよう、出た直後の操作は受けないので、閉じるまで押す */
const closeFound = (page: Page) => expect(async () => {
  // 計算機が混んでいると、前の回で押した分が後から効く。もう閉じていれば押さない
  if (await page.getByTestId('found-item').isVisible()) await page.getByTestId('found-close').click({ timeout: 1000 })
  await expect(page.getByTestId('found-item')).toBeHidden({ timeout: 300 })
}).toPass()
const saved = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), SAVE_KEY)

test('名前を付けて旅を始め、記録があれば続きからも始められる', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('hero-name').fill('アルド', { timeout: 90_000 })
  await page.getByTestId('hero-name').press('Enter')
  await expect(page.getByTestId('title-screen')).toBeHidden()
  await skipPrologue(page)
  await page.keyboard.press('KeyI')
  // 所持品とステータスは、別の頁にある
  await expect(page.getByTestId('bag')).toHaveText(`4 / ${BAG_SLOTS}`)
  await expect(page.getByTestId('attack')).toBeHidden()
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('journal-name')).toHaveText('アルド')
  await expect(page.getByTestId('attack')).toHaveText('10')
  await expect(page.getByTestId('defense')).toHaveText('10')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('journal')).toBeHidden()

  await page.keyboard.press('Escape')
  await page.getByTestId('to-title').click()
  await expect(page.getByTestId('continue-1')).toContainText('アルド')
  await page.getByTestId('new-game').click()
  await expect(page.getByTestId('hero-name')).toBeFocused()
  await page.getByTestId('cancel-new').click()
  await resume(page)
  await expect(page.getByTestId('prologue')).toBeHidden()
})

test('3つの旅を別々に残し、選んだ旅の続きから始められる', async ({ page }) => {
  await placeSave(page, { ...facing(SHRINES[0]!, 1.7), gold: 77 })
  await page.goto('/')
  const start = async (name: string) => {
    await page.getByTestId('hero-name').fill(name)
    await page.getByTestId('start').click()
    await skipPrologue(page)
    await page.keyboard.press('Escape')
    await page.getByTestId('to-title').click()
  }
  // 空いている番号が先に選ばれ、前の旅は消えない
  await page.getByTestId('new-game').click({ timeout: 90_000 })
  await expect(page.getByTestId('slot-2')).toBeChecked()
  await expect(page.getByTestId('overwrite-warning')).toBeHidden()
  await start('アルド')
  await page.getByTestId('new-game').click()
  await expect(page.getByTestId('slot-3')).toBeChecked()
  await start('ノエル')
  await expect(page.getByTestId('continue-1')).toContainText('ミラ')
  await expect(page.getByTestId('continue-2')).toContainText('アルド')
  await expect(page.getByTestId('continue-3')).toContainText('ノエル')
  await page.screenshot({ path: 'test-results/slots.png' })

  // 空きがなければ最後に遊んだ番号が選ばれ、選んだ番号の記録だけが置き換わる
  await page.getByTestId('new-game').click()
  await expect(page.getByTestId('slot-3')).toBeChecked()
  await page.getByTestId('slot-2').check()
  await expect(page.getByTestId('overwrite-warning')).toContainText('アルド')
  await page.screenshot({ path: 'test-results/slots-new.png' })
  await start('セナ')
  await page.reload()
  await expect(page.getByTestId('continue-2')).toContainText('セナ', { timeout: 90_000 })
  await expect(page.getByTestId('continue-3')).toContainText('ノエル')

  await resume(page)
  await expect(page.getByTestId('hud-gold')).toHaveText('77')
  await page.keyboard.press('KeyI')
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('journal-name')).toHaveText('ミラ')
})

test('旅を始めると、名前の入った序文が1文字ずつ現れ、読み終えると旅に出る', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('hero-name').fill('アルド', { timeout: 90_000 })
  await page.getByTestId('start').click()
  const text = page.getByTestId('prologue-text')
  await expect(text).toContainText('滅びた古い王国の辺境にアルドという者がいた。')
  const total = await text.locator('span').count()
  const written = () => text.locator('span:not(.opacity-0)').count()
  await expect.poll(written).toBeGreaterThan(3)
  expect(await written()).toBeLessThan(total)
  await expect(text).toHaveAttribute('data-finished', 'false')

  // 何も押さなくても、最後の題まで書き終える
  await expect(text).toHaveAttribute('data-finished', 'true', { timeout: 40_000 })
  expect(await written()).toBe(total)
  await expect(text).toContainText('- 黒の剣の年代記 -')
  await page.getByTestId('prologue-next').click()
  await expect(page.getByTestId('prologue')).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
})

test('序文は、画面のクリックで残りがすべて現れ、Esc で飛ばせる', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('start').click({ timeout: 90_000 })
  const text = page.getByTestId('prologue-text')
  await expect(text).toHaveAttribute('data-finished', 'false')
  await text.click()
  await expect(text).toHaveAttribute('data-finished', 'true')
  // 書き終えた後は、旅に出るボタンを押すまで閉じない
  await text.click()
  await expect(text).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(text).toBeHidden()
  await expect(page.getByTestId('hud-gold')).toBeVisible()
})

test('街道沿いの集落で住人と話せ、地図に名前が載る', async ({ page }) => {
  // 前は直している荷車でふさがっているので、背中の側から話しかける
  const { x, z, yaw } = ROUTINES.wheelwright.stops[0]!
  await placeSave(page, facing({ x, z, yaw: yaw + Math.PI }, 1.9))
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('ラーデ')
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('dialogue')).toContainText(PEOPLE.wheelwright.greeting.even)
  await page.getByText(DIALOGUE.bridge).click()
  await expect(page.getByTestId('dialogue')).toContainText(PEOPLE.wheelwright.bridge![0]!)
  await page.getByText('集落の名前について').click()
  await expect(page.getByTestId('dialogue')).toContainText('轍')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()
  await page.keyboard.press('KeyM')
  await expect(page.getByTestId('map')).toContainText('轍の集落')
  await expect(page.getByTestId('map')).toContainText('斧置きの集落')
  // 郡の端に近い地名も、地図からはみ出さない
  const chart = (await page.getByTestId('map').boundingBox())!
  const name = (await page.getByTestId('map').getByText('東の吊り橋').boundingBox())!
  expect(name.x + name.width).toBeLessThanOrEqual(chart.x + chart.width)
  await page.screenshot({ path: 'test-results/map-bridge.png' })
})

test('台詞は1文字ずつ現れて早送りでき、選択肢は台詞の後に出る', async ({ page }) => {
  // 配信物にテスト用の入口を足さず、描画時に実際に渡された口の開きを記録する
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const { getUniformLocation, uniform1f } = gl
    const speech = new WeakSet<WebGLUniformLocation>()
    gl.getUniformLocation = function (program, name) {
      const location = getUniformLocation.call(this, program, name)
      if (location && name === 'uSpeech') speech.add(location)
      return location
    }
    gl.uniform1f = function (location, value) {
      if (location && speech.has(location) && value > 0.15) performance.mark('speaking')
      uniform1f.call(this, location, value)
    }
  })
  const openings = () => page.evaluate(() => performance.getEntriesByName('speaking').length)
  await placeSave(page, facing(ROUTINES.keeper.stops[0]!, 2.2))
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('話す')
  await page.keyboard.press('KeyE')
  const text = page.getByTestId('dialogue-text')
  const options = page.getByTestId('option')
  await expect(text).toHaveAttribute('data-finished', 'false')
  await expect(options).toHaveCount(0)
  // 早送りしなくても、最後まで出れば選べる
  await expect(text).toHaveAttribute('data-finished', 'true', { timeout: 15_000 })
  await expect(options.first()).toBeFocused()
  expect(await openings()).toBeGreaterThan(1)

  const next = async () => {
    await expect(text).toHaveAttribute('data-finished', 'false')
    await expect(options).toHaveCount(0)
  }
  const { topics } = PEOPLE.keeper
  // 台詞が替わって最初に描かれるコマで、書く前の文字が見えていない
  const flash = text.evaluate((line) => new Promise<number>((resolve) => {
    const observer = new MutationObserver(() => {
      observer.disconnect()
      requestAnimationFrame(() => resolve(Number(getComputedStyle(line.querySelectorAll('[data-letter]')[10]!).opacity)))
    })
    observer.observe(line, { childList: true, characterData: true, subtree: true })
  }))
  await page.getByText(topics[0]!.label).click()
  expect(await flash).toBe(0)
  await next()
  await expect(text).toHaveText(topics[0]!.text)
  await page.mouse.click(300, 200)
  await expect(text).toHaveAttribute('data-finished', 'true')
  // 2行にわたる台詞は、言葉の途中ではなく文の切れ目で折り返す
  const lines = await text.evaluate((line) => {
    const rows = new Map<number, string>()
    for (const letter of line.querySelectorAll('[data-letter]')) {
      const top = Math.round(letter.getBoundingClientRect().top)
      rows.set(top, (rows.get(top) ?? '') + letter.textContent)
    }
    return [...rows.values()]
  })
  expect(lines.length).toBeGreaterThan(1)
  for (const row of lines) expect(row).toMatch(/。$/)
  // マウスで早送りしても、選んでいる項目が光る。マウスを乗せると選択が移り、光るのは常に1つだけ
  const lit = () => options.evaluateAll((items) => {
    const colors = items.map((item) => getComputedStyle(item).borderLeftColor)
    return colors.flatMap((color, i) => colors.filter((other) => other === color).length === 1 ? [i] : [])
  })
  await expect(options.first()).toBeFocused()
  await expect.poll(lit).toEqual([0])
  // 早送り直後の閉じかけの時間を除き、選択中に再び口を開かない
  await expect.poll(() => page.evaluate(() => performance.now() - performance.getEntriesByName('speaking').at(-1)!.startTime)).toBeGreaterThan(150)
  const stopped = await openings()
  await options.nth(3).hover()
  await expect(options.nth(3)).toBeFocused()
  await expect.poll(lit).toEqual([3])
  expect(await openings()).toBe(stopped)
  // 選択肢の並ぶ所をクリックしても早送りになり、マウスの下の項目が選ばれる
  await options.nth(3).click()
  await next()
  await page.mouse.down()
  await page.mouse.up()
  await expect(options.nth(3)).toBeFocused()
  await expect.poll(lit).toEqual([3])
  // 同じ話を聞き直しても、また書き出す。話しかけるキーと Enter でも早送りできる
  await page.getByText(topics[0]!.label).click()
  await next()
  await page.keyboard.press('KeyE')
  await expect(options.first()).toBeFocused()
  await page.getByText(topics[1]!.label).click()
  await next()
  await page.keyboard.press('Enter')
  await expect(options.first()).toBeFocused()
  await expect(text).toHaveText(topics[1]!.text)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()
})

test('戸口から家に入るとカメラが寄り、戻ると外へ出られる', async ({ page }) => {
  const { x, z, yaw = 0 } = GRAUEN.sites.village!.find(({ model }) => model === 'house_a')!
  const door = structureParts.house_a.doors[0]!
  const front = localToWorld([door.x + door.width / 2, 0, door.z + 2.4], { x, y: 0, z }, yaw)
  await placeSave(page, { position: { ...front, y: 0 }, yaw: yaw + Math.PI })
  await page.goto('/')
  await resume(page)
  await page.keyboard.press('KeyL')
  const metric = async (name: string) => Number(await page.locator(`[data-metric="${name}"]`).textContent())
  /** 戸口から測った、家の外へ向かう距離 */
  const outside = async () => ((await metric('x')) - x) * Math.sin(yaw) + ((await metric('z')) - z) * Math.cos(yaw) - door.z
  await expect.poll(outside).toBeGreaterThan(2)

  await page.keyboard.down('KeyW')
  await expect.poll(outside, { timeout: 15_000 }).toBeLessThan(-1)
  await page.keyboard.up('KeyW')
  await expect.poll(() => metric('camera'), { timeout: 15_000 }).toBeLessThan(ROOM.cameraDistance + 0.6)

  // 走る勢いが残ったまま逆を向くと、弧を描いて横へずれ、戸の脇の壁に当たる。止まってから戻る
  await expect.poll(() => metric('speed')).toBe(0)
  await page.keyboard.down('KeyS')
  await expect.poll(outside, { timeout: 15_000 }).toBeGreaterThan(1.6)
  await page.keyboard.up('KeyS')
})

test('夜明けが知らされ、画面と手帳に時刻が載り、商人はまだ店に出ていない', async ({ page }) => {
  await placeSave(page, { ...facing(ROUTINES.merchant.stops[0]!, 2.2), hour: 5.45 })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('notices')).toContainText('夜が明けた', { timeout: 30_000 })
  await expect(page.getByTestId('hint')).toBeHidden()
  await expect(page.getByTestId('clock')).toContainText('朝 5時')
  await page.keyboard.press('KeyI')
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('time')).toHaveText('朝 5時')
})

test('集落の焚き火のそばで、夜まで、朝まで過ごすと、暗転の後に時刻が変わって記録される', async ({ page }) => {
  const { x, z } = restingFires(GRAUEN)[0]!
  await placeSave(page, { position: { x, y: 0, z: z - 1.7 }, yaw: 0, health: 40 })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('clock')).toContainText('昼下がり 15時')
  const spend = async (label: string) => {
    await expect(page.getByTestId('hint')).toContainText('休む')
    await page.keyboard.press('KeyE')
    await page.getByText(label, { exact: false }).click()
    await expect(page.getByTestId('rest-veil')).toBeVisible()
    // 暗い間に閉じる操作をしても、過ごし終えるまで戻らない
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('rest-veil')).toBeHidden()
  }
  await spend('夜まで過ごす')
  await expect(page.getByTestId('clock')).toContainText('宵 20時')
  await expect(page.getByTestId('notices')).toContainText('夜になった')
  await expect(page.getByTestId('notices')).toContainText('旅を記録した')
  await expect.poll(() => gauge(page, '体力')).toBe(100)
  expect((await saved(page)).hour).toBe(20)
  await page.screenshot({ path: 'test-results/rest-night.png' })

  await spend('朝まで過ごす')
  await expect(page.getByTestId('clock')).toContainText('朝 7時')
  // 過ごしている間の夜明けは、別には知らせない
  await expect(page.getByTestId('notices')).toContainText('朝になった')
  await expect(page.getByTestId('notices')).not.toContainText('夜が明けた')
  await page.screenshot({ path: 'test-results/rest-morning.png' })

  // 何もせずに離れれば、時刻は変わらない
  await page.keyboard.press('KeyE')
  await page.getByText('離れる').click()
  await expect(page.getByTestId('dialogue')).toBeHidden()
  await expect(page.getByTestId('clock')).toContainText('朝 7時')
})

/** 会話の選択肢。番号の後の文字が、すべて同じ物を選ぶ */
const choice = (page: Page, label: string) => page.getByTestId('option').filter({ hasText: new RegExp(`^\\d+${label}$`) })

test('売る前に金額を見て確かめ、2つ以上あれば、数量を選ぶか全て売るかを選べる', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.merchant.stops[0]!, 2.2), gold: 0,
    items: { ...STARTING_GEAR.items, 'steelSword+2': 1, houndPelt: 12, beastFang: 2 }, obtainedItems: ['steelSword', 'houndPelt', 'beastFang']
  })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('話す')
  await page.keyboard.press('KeyE')
  await page.getByText('品物を売る').click()
  const gold = page.getByTestId('shop-gold')
  const question = page.getByTestId('sale-question')
  const sale = page.getByTestId('sale')

  // 数量を選ぶ。初めは1つで、選択は数量の欄にある
  await page.getByTestId('sell-houndPelt').click()
  await expect(page.getByTestId('option')).toHaveText(['1数量を選択して売る', '2全て売る', '3やめる'])
  await page.screenshot({ path: 'test-results/sale-way.png' })
  await page.keyboard.press('Digit1')
  await expect(question).toHaveText('野犬の毛皮 1個を金貨8で売りますか？')
  await expect(page.getByTestId('sale-amount')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sale).toHaveAttribute('data-stage', 'amount')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(question).toHaveText('野犬の毛皮 5個を金貨40で売りますか？')
  await page.getByTestId('sale-less').click()
  await page.getByTestId('sale-more').click()
  await page.getByTestId('sale-more').click()
  await expect(question).toHaveText('野犬の毛皮 6個を金貨48で売りますか？')
  await expect(page.getByTestId('sale-amount')).toBeFocused()
  await page.screenshot({ path: 'test-results/sale-amount.png' })
  await choice(page, '売る').click()
  await expect(gold).toHaveText('48')
  await expect(page.getByTestId('sell-houndPelt')).toContainText('所持 6')

  // 全て売る。続けて決定しても売れないよう、「やめる」が選ばれている。Esc は1つずつ戻る
  await page.keyboard.press('Tab')
  await page.getByTestId('sell-houndPelt').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Digit2')
  await expect(question).toHaveText('野犬の毛皮 6個を金貨48で売りますか？')
  await expect(choice(page, 'やめる')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sale).toHaveAttribute('data-stage', 'way')
  await page.keyboard.press('Digit2')
  await choice(page, '売る').click()
  await expect(gold).toHaveText('96')
  await expect(page.getByTestId('sell-houndPelt')).toBeHidden()

  // 鍛えた武具は、鍛えた分だけ高い。1つだけなら、売るかどうかだけを尋ねる
  await page.getByTestId('sell-steelSword+2').click()
  await expect(question).toHaveText('鋼の長剣 +2を金貨96で売りますか？')
  await expect(page.getByTestId('option')).toHaveText(['1売る', '2やめる'])
  await page.screenshot({ path: 'test-results/sale-confirm.png' })
  await page.keyboard.press('Escape')
  await expect(gold).toHaveText('96')
  await expect(page.getByTestId('sell-steelSword+2')).toBeVisible()
  // 一覧からは初めの選択肢へ戻り、そこで初めて会話が閉じる
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('shop')).toBeHidden()
  await expect(choice(page, '品物を売る')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()
})

test('炭を届けた後は、鍛冶屋に金貨と素材を渡して武具を鍛えられ、記録に残る', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.smith.stops[0]!, 2.2), gold: 200, quests: { charcoal: { stage: 'done', count: 0 } },
    items: { ...STARTING_GEAR.items, steelSword: 2, mailArmor: 1, ironScrap: 5, houndPelt: 7, wraithAsh: 1 },
    obtainedItems: ['steelSword', 'mailArmor', 'ironScrap', 'houndPelt', 'wraithAsh']
  })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('ドゥラン')
  await page.keyboard.press('KeyE')
  await page.getByText('武具を鍛える').click()
  await expect(page.getByTestId('forge')).toContainText('攻撃力 10 → 11')
  // 同じ武具もまとめず、1つずつ並ぶ
  await expect(page.getByTestId('forge-steelSword')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/forge.png' })
  // すぐには鍛えず、渡す物と上がる値を見せて尋ねる。初めは「やめる」が選ばれていて、Esc でも一覧へ戻る
  await page.getByTestId('forge-ironSword').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('order-question')).toHaveText('金貨40で鉄の剣を +1 に鍛えますか？')
  await expect(page.getByTestId('order')).toContainText('攻撃力 10 → 11')
  await expect(page.getByTestId('order')).toContainText('鉄片 ×2 (所持 5)')
  await expect(page.getByTestId('option')).toHaveText(['1鍛える', '2やめる'])
  await expect(choice(page, 'やめる')).toBeFocused()
  await page.screenshot({ path: 'test-results/forge-order.png' })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('forge-gold')).toHaveText('200')
  await expect(page.getByTestId('forge-ironSword')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Digit1')
  await expect(page.getByTestId('forge-gold')).toHaveText('160')
  const sword = page.getByTestId('forge-ironSword+1')
  await expect(sword).toContainText('鉄の剣 +1')
  // 鍛えた物が選ばれたままになる。灰が足りないので、次の段へは進めない
  await expect(sword).toBeFocused()
  await expect(sword).toHaveAttribute('aria-disabled', 'true')
  await expect(sword).toContainText('亡霊の灰 ×2 (所持 1)')
  // aria-disabled の行は、Playwright が使えるようになるまで待ってしまうので、待たずに押す
  await sword.click({ force: true })
  await expect(page.getByTestId('forge-gold')).toHaveText('160')
  await page.getByTestId('forge-kiteShield').click()
  await choice(page, '鍛える').click()
  await expect(page.getByTestId('forge-gold')).toHaveText('130')
  await page.screenshot({ path: 'test-results/forged.png' })
  // 一覧を下まで送っても、見出しと金貨は残る
  await page.getByTestId('forge').locator('button').last().focus()
  await expect(page.getByTestId('forge').locator('button').last()).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('forge').locator('button').first()).not.toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('forge').getByRole('heading')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: 'test-results/forge-scrolled.png' })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('forge')).toBeHidden()
  await expect(choice(page, '武具を鍛える')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()

  await page.reload()
  await resume(page)
  await page.keyboard.press('KeyI')
  await page.getByTestId('item-ironSword+1').click()
  await expect(page.getByTestId('item-detail')).toContainText('鉄の剣 +1')
  await expect(page.getByTestId('gear-change')).toHaveText('全体の攻撃力 11 → 0')
  await page.screenshot({ path: 'test-results/forged-item.png' })
  await page.getByTestId('close-menu').click()
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('worn-sword')).toContainText('鉄の剣 +1')
  await expect(page.getByTestId('attack')).toHaveText('11')
  await expect(page.getByTestId('defense')).toHaveText('11')
  await expect(page.getByTestId('gold')).toHaveText('130')
})

test('商人と売り買いし、装備を替え、読み直しても続きから始められる', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.merchant.stops[0]!, 2.2), gold: 380,
    items: { ironSword: 1, blackSword: 1, kiteShield: 1, leatherArmor: 1, potion: 1, bronzeShard: 1 }
  })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('話す')
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('dialogue')).toContainText('オルベ')
  await page.getByText('品物を買う').click()
  await expect(page.getByTestId('sell-bronzeShard')).toBeHidden()
  // 同じ武具も続けて買え、1つずつ枠を使う
  await page.getByTestId('buy-wardenShield').click()
  await expect(page.getByTestId('shop-gold')).toHaveText('200')
  await page.getByTestId('buy-wardenShield').click()
  await expect(page.getByTestId('shop-gold')).toHaveText('20')
  await expect(page.getByTestId('shop-bag')).toContainText(`8 / ${BAG_SLOTS}`)
  // 金貨が足りない物は買えない
  await expect(page.getByTestId('buy-wardenShield')).toBeDisabled()
  // 売る画面は別にあり、戻ればすぐに選べる
  await page.getByText('戻る').click()
  await page.getByText('品物を売る').click()
  await expect(page.getByTestId('buy-wardenShield')).toBeHidden()
  await page.getByTestId('sell-bronzeShard').click()
  await expect(page.getByTestId('sale-question')).toHaveText('神代の青銅片を金貨45で売りますか？')
  await choice(page, '売る').click()
  await expect(page.getByTestId('shop-gold')).toHaveText('65')
  await expect(page.getByTestId('sell-bronzeShard')).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()

  // 黒の剣を持っているので、均衡が見える
  await expect(page.getByTestId('balance')).toBeVisible()
  await page.keyboard.press('KeyI')
  for (const id of ['wardenShield', 'blackSword']) {
    await page.getByTestId(`item-${id}`).click()
    await page.getByTestId('equip').click()
    await expect(page.getByTestId(`item-${id}`)).toHaveAccessibleName(/装備中/)
  }
  await expect(page.getByTestId('item-ironSword')).not.toHaveAccessibleName(/装備中/)
  // 身に着けた物と同じ盾は、別の枠に残り、重ねて装備することはできない
  await page.getByTestId('item-wardenShield-2').click()
  await expect(page.getByTestId('item-wardenShield-2')).not.toHaveAccessibleName(/装備中/)
  await expect(page.getByTestId('discard')).toBeVisible()
  await expect(page.getByTestId('equip')).toBeHidden()
  await expect(page.getByTestId('item-note')).toContainText('もう身に着けている')
  await page.getByTestId('close-menu').click()
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('journal-balance')).toBeVisible()
  await expect(page.getByTestId('defense')).toHaveText('14')
  await expect(page.getByTestId('attack')).toHaveText('14')
  await page.keyboard.press('KeyM')
  await expect(page.getByTestId('map')).toBeVisible()
  await expect(page.getByTestId('map-here')).toBeVisible()
  await page.keyboard.press('KeyM')
  await expect(page.getByTestId('journal')).toBeHidden()

  // 話し終えると記録される
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('dialogue')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('dialogue')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull()
  await page.getByTestId('to-title').click()
  await expect(page.getByTestId('continue-1')).toContainText('65')
  await page.reload()
  await resume(page)
  await expect(page.getByTestId('hud-gold')).toHaveText('65')
  await page.keyboard.press('KeyI')
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('attack')).toHaveText('14')
  await expect(page.getByTestId('defense')).toHaveText('14')
})

test('所持品を選ぶと詳細と操作の一覧が出て、武具は着け外しでき、道具は使うことも捨てることもできる', async ({ page }) => {
  await placeSave(page, {
    ...facing(SHRINES[0]!, 1.7), health: 40,
    items: { ironSword: 1, steelSword: 1, kiteShield: 1, leatherArmor: 1, potion: 2, starPlate: 1 }
  })
  await page.goto('/')
  await resume(page)
  await page.keyboard.press('KeyI')
  const detail = page.getByTestId('item-detail')
  await expect(page.getByTestId('bag')).toHaveText(`6 / ${BAG_SLOTS}`)
  await expect(page.getByTestId('empty-slot')).toHaveCount(BAG_SLOTS - 6)
  // 品物ごとに別の画像が読み込めている
  const images = page.getByTestId('journal').locator('li img')
  await expect(images).toHaveCount(6)
  await expect.poll(() => images.evaluateAll((list) => list.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
  expect(new Set(await images.evaluateAll((list) => list.map((image) => (image as HTMLImageElement).src))).size).toBe(6)

  // 操作は選んだ枠のすぐ右に出て、詳細にはボタンがない。どれを選んでも、説明の高さと下の線の位置は変わらない
  const menu = page.getByTestId('item-menu')
  await expect(menu).toBeHidden()
  const places = new Set<string>()
  for (const id of ['ironSword', 'steelSword', 'kiteShield', 'leatherArmor', 'potion', 'starPlate']) {
    await page.getByTestId(`item-${id}`).click()
    await expect(detail).toHaveAttribute('data-item', id)
    const description = await page.getByTestId('item-description').boundingBox()
    const numbers = await detail.locator('dl').boundingBox()
    places.add(`${description!.height} ${numbers!.y + numbers!.height}`)
    const slot = (await page.getByTestId(`item-${id}`).boundingBox())!
    const plate = (await menu.boundingBox())!
    expect(plate.x - slot.x - slot.width).toBeGreaterThan(0)
    expect(plate.x - slot.x - slot.width).toBeLessThan(12)
    expect(Math.abs(plate.y - slot.y)).toBeLessThan(2)
    // 一覧は隣の枠に重なるので、閉じてから次を選ぶ
    await page.getByTestId('close-menu').click()
    await expect(menu).toBeHidden()
  }
  expect([...places]).toHaveLength(1)
  await expect(detail.getByRole('button')).toHaveCount(0)
  // 同じ物をもう一度押すか、外を押すと閉じる。Esc は、手帳より先に一覧を閉じる
  await page.getByTestId('item-starPlate').click()
  await expect(menu).toBeVisible()
  await page.getByTestId('item-starPlate').click()
  await expect(menu).toBeHidden()
  await page.getByTestId('item-starPlate').click()
  await detail.click()
  await expect(menu).toBeHidden()
  await page.getByTestId('item-starPlate').click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('journal')).toBeVisible()

  await page.getByTestId('item-steelSword').click()
  await expect(detail).toHaveAttribute('data-item', 'steelSword')
  await expect(page.getByTestId('gear-change')).toContainText('10 → 13')
  await expect(page.getByTestId('discard')).toBeVisible()
  await page.getByTestId('equip').click()
  // 操作を決めると一覧が閉じ、品物の選択へ戻る
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('item-steelSword')).toBeFocused()
  await expect(page.getByTestId('item-steelSword')).toHaveAccessibleName(/装備中/)
  // 身に着けている武具は捨てられず、外せば捨てられる
  await page.getByTestId('item-steelSword').click()
  await expect(page.getByTestId('discard')).toBeHidden()
  await page.getByTestId('unequip').click()
  await expect(page.getByTestId('item-steelSword')).not.toHaveAccessibleName(/装備中/)
  await page.getByTestId('item-steelSword').click()
  await page.getByTestId('discard').click()
  await page.getByTestId('confirm-discard').click()
  await expect(page.getByTestId('item-steelSword')).toBeHidden()
  await expect(page.getByTestId('bag')).toHaveText(`5 / ${BAG_SLOTS}`)
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('worn-sword')).toContainText('なし')
  await expect(page.getByTestId('attack')).toHaveText('0')
  await page.getByTestId('tab-items').click()

  // 捨てる前に確かめる。最後の1つを捨てると、枠が空いて隣の物が選ばれる
  await page.getByTestId('item-starPlate').click()
  await expect(page.getByTestId('use')).toBeHidden()
  await page.getByTestId('discard').click()
  await page.getByTestId('cancel-discard').click()
  await expect(page.getByTestId('item-starPlate')).toBeVisible()
  await page.getByTestId('discard').click()
  await page.getByTestId('confirm-discard').click()
  await expect(page.getByTestId('item-starPlate')).toBeHidden()
  await expect(page.getByTestId('bag')).toHaveText(`4 / ${BAG_SLOTS}`)
  await expect(detail).toHaveAttribute('data-item', 'potion')
  await expect(page.getByTestId('item-count')).toHaveText('2 / 9')
  await page.getByTestId('item-potion').click()
  await expect(menu).toBeVisible()
  await page.screenshot({ path: 'test-results/items.png' })

  // 使うと手帳が閉じ、飲み終えると傷が癒える
  await page.getByTestId('use').click()
  await expect(page.getByTestId('journal')).toBeHidden()
  await expect.poll(() => gauge(page, '体力')).toBe(85)
  await expect(page.getByTestId('potions')).toHaveText('1')
  // 剣を外したままなので、斬ろうとすると知らされる
  await page.keyboard.press('KeyQ')
  await expect(page.getByTestId('notices')).toContainText('剣を身に着けていない')
  await expect(page.getByTestId('action-help')).not.toContainText('強攻撃')
  // 盾だけでも構えられ、案内もそれに合わせて変わる
  await page.mouse.down({ button: 'right' })
  await expect(page.getByTestId('action-help')).toContainText('X盾を背負う')
  await expect(page.getByTestId('action-help')).not.toContainText('納刀')
  await page.mouse.up({ button: 'right' })
})

test('手帳は、矢印キーと WASD で選び、Space か Enter で決め、Esc で1つずつ戻れる', async ({ page }) => {
  await placeSave(page, {
    ...facing(SHRINES[0]!, 1.7),
    items: { ironSword: 1, steelSword: 1, kiteShield: 1, wardenShield: 1, leatherArmor: 1, mailArmor: 1, plateArmor: 1, potion: 1 }
  })
  await page.goto('/')
  await resume(page)
  await page.keyboard.press('KeyI')
  const menu = page.getByTestId('item-menu')
  const back = page.getByTestId('close-journal')
  await expect(page.getByTestId('item-ironSword')).toBeFocused()
  await expect(page.getByTestId('action-hint')).toHaveText('Space操作を選ぶ')
  await expect(page.getByTestId('tab-previous')).toBeHidden()
  // 1段目は6つ。その下に、磨き鋼の鎧と薬がある
  for (const [key, id] of [
    ['ArrowRight', 'steelSword'], ['KeyD', 'kiteShield'], ['ArrowLeft', 'steelSword'], ['KeyA', 'ironSword'],
    ['ArrowDown', 'plateArmor'], ['ArrowUp', 'ironSword'], ['KeyS', 'plateArmor'], ['KeyW', 'ironSword'], ['KeyD', 'steelSword']
  ] as const) {
    await page.keyboard.press(key)
    await expect(page.getByTestId(`item-${id}`)).toBeFocused()
  }
  await expect(page.getByTestId('item-detail')).toHaveAttribute('data-item', 'steelSword')

  // 開いた一覧の中も、同じキーで移る。Esc では一覧だけが閉じる
  await page.keyboard.press('Space')
  await expect(page.getByTestId('equip')).toBeFocused()
  await expect(back).toHaveText('Esc戻る')
  for (const [key, id] of [['KeyS', 'discard'], ['ArrowDown', 'close-menu'], ['KeyW', 'discard'], ['ArrowUp', 'equip']] as const) {
    await page.keyboard.press(key)
    await expect(page.getByTestId(id)).toBeFocused()
  }
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('item-steelSword')).toBeFocused()
  await expect(back).toHaveText('Esc閉じる')

  // 押し続けても、開いたばかりの一覧では決定されない
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('equip')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('item-steelSword')).toHaveAccessibleName(/装備中/)
  await expect(page.getByTestId('item-steelSword')).toBeFocused()

  // 一覧が開いている間の「戻る」は、マウスで押しても一覧だけを閉じる
  await page.keyboard.press('Space')
  await expect(menu).toBeVisible()
  await back.click()
  await expect(menu).toBeHidden()
  await expect(page.getByTestId('journal')).toBeVisible()
  // Tab で選んだ見出しも、Enter で開ける
  await page.getByTestId('tab-status').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('attack')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('journal')).toBeHidden()
})

test('手帳と会話を Esc で閉じると、ポーズにならず、マウスを固定して操作に戻る', async ({ page }) => {
  // 試験用の Chromium は、固定中の Esc で固定を解かない。実際のブラウザと同じように、押し続けと離したことで解く
  await page.addInitScript(() => {
    for (const type of ['keydown', 'keyup'] as const) {
      window.addEventListener(type, ({ code }) => {
        if (code === 'Escape' && document.pointerLockElement) document.exitPointerLock()
      }, true)
    }
  })
  await placeSave(page, { ...facing(ROUTINES.keeper.stops[0]!, 2.2) })
  await page.goto('/')
  await resume(page)
  const locked = () => page.evaluate(() => document.pointerLockElement?.tagName)
  await expect.poll(locked).toBe('CANVAS')
  for (const [key, screen] of [['KeyI', 'journal'], ['KeyE', 'dialogue']] as const) {
    await page.keyboard.press(key)
    await expect(page.getByTestId(screen)).toBeVisible()
    await page.keyboard.down('Escape')
    await expect(page.getByTestId(screen)).toBeHidden()
    // 押し続けている間に届く繰り返し
    await page.waitForTimeout(250)
    await page.keyboard.down('Escape')
    await page.keyboard.up('Escape')
    await expect.poll(locked).toBe('CANVAS')
    await expect(page.getByTestId('pause-menu')).toBeHidden()
  }
  // 操作中の Esc では、これまでどおりポーズになる
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toBeVisible()
})

test('宝箱を開けると、初めての品物の詳細が出て、閉じると中身が示される', async ({ page }) => {
  await placeSave(page, { ...facing(CHESTS.hunter, 1.3), quests: { woodenBird: { stage: 'active', count: 0 } } })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('開ける')
  await page.keyboard.press('KeyE')
  const found = page.getByTestId('found-item')
  const reward = page.getByTestId('reward')
  await expect(found).toContainText('木彫りの小鳥')
  await expect(found).toContainText('片方の翼が欠けている')
  await expect(reward).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull()
  const close = (await page.getByTestId('found-close').boundingBox())!
  expect(Math.abs(close.x + close.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  await closeFound(page)
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
  await expect(reward).toContainText('宝箱から手に入れた')
  await expect(reward).toContainText('木彫りの小鳥')
  await expect(reward).toContainText('金貨15')
  // 左右の中央に出て、しばらくすると消える
  const { x, width } = (await reward.boundingBox())!
  expect(Math.abs(x + width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  await expect(page.getByTestId('notices')).not.toContainText('手に入れた')
  await expect(reward).toBeHidden({ timeout: 10_000 })
  await expect(page.getByTestId('hud-gold')).toHaveText('40')
  await expect(page.getByTestId('hint')).toBeHidden()
  // 黒の剣を手に入れるまで、均衡は画面にも手帳にも出ない
  await expect(page.getByTestId('balance')).toBeHidden()
  await page.keyboard.press('KeyI')
  // 依頼の品は、捨てられない。できる操作がないので、一覧も出ない
  await page.getByTestId('item-woodenBird').click()
  await expect(page.getByTestId('item-menu')).toBeHidden()
  await expect(page.getByTestId('item-detail')).toContainText('捨てられない')
  await expect(page.getByTestId('discard')).toBeHidden()
  await page.getByTestId('tab-status').click()
  await expect(page.getByTestId('defense')).toBeVisible()
  await expect(page.getByTestId('journal-balance')).toBeHidden()
  await page.getByTestId('tab-quests').click()
  await expect(page.getByTestId('quest-woodenBird')).toHaveAttribute('data-stage', 'ready')
  await expect(page.getByTestId('quest-status')).toHaveText('リウに報告する')
})

test('手帳の依頼は左の一覧で選び、終えた依頼も右に詳しく出る', async ({ page }) => {
  await placeSave(page, {
    ...facing(SHRINES[0]!, 1.7), beastSlain: true,
    quests: {
      hounds: { stage: 'done', count: 5 }, marauders: { stage: 'active', count: 2 }, ruins: { stage: 'done', count: 0 },
      woodenBird: { stage: 'active', count: 0 }, charcoal: { stage: 'active', count: 0 }, bronzeEater: { stage: 'done', count: 0 }
    }
  })
  await page.goto('/')
  await resume(page)
  await page.keyboard.press('KeyI')
  await page.getByTestId('tab-quests').click()
  const detail = page.getByTestId('quest-detail')
  const status = page.getByTestId('quest-status')
  // 受けた依頼、終えた依頼の順に並び、最初の依頼が選ばれている
  await expect(page.getByTestId('quest-marauders')).toBeFocused()
  await expect(status).toHaveText('受けた依頼')
  await expect(page.getByTestId('no-quests')).toBeHidden()
  await expect(detail).toContainText('2 / 4')
  await expect(detail).toContainText('頼まれたときの言葉')
  await expect(detail).not.toContainText('果たしたときの言葉')
  // 礼は、終えた依頼にだけ出る
  await expect(page.getByTestId('quest-reward')).toHaveCount(0)
  const list = (await page.getByTestId('quest-marauders').boundingBox())!
  expect((await detail.boundingBox())!.x).toBeGreaterThan(list.x + list.width)
  // 終えた依頼へも、そのまま下へ移れる。詳細は送らずに読める高さに収まる
  for (const [id, title] of [
    ['woodenBird', '木彫りの小鳥'], ['charcoal', '鍛冶屋の炭'], ['hounds', '門の外の野犬'], ['ruins', '神殿跡の刻文'], ['bronzeEater', '青銅喰い']
  ] as const) {
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId(`quest-${id}`)).toBeFocused()
    await expect(detail.getByRole('heading')).toHaveText(title)
    expect(await detail.evaluate((element) => {
      const body = element.closest('[data-layer]')!
      return body.scrollHeight - body.clientHeight
    })).toBe(0)
  }
  await page.getByTestId('quest-hounds').click()
  await expect(status).toHaveText('終えた依頼')
  await expect(detail).toContainText('5 / 5')
  await expect(page.getByTestId('quest-reward')).toContainText('金貨 60')
  await expect(page.getByTestId('quest-reward')).toContainText('×2')
  await expect(detail).toContainText('昨夜は静かだった')
  await page.screenshot({ path: 'test-results/quests.png' })
})

test('届け物を渡すと、その場で礼をもらって依頼が終わり、地図の印から消える', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.smith.stops[0]!, 2.2), items: { ...STARTING_GEAR.items, charcoal: 1, woodenBird: 1 }, obtainedItems: ['charcoal', 'woodenBird'],
    quests: { marauders: { stage: 'ready', count: 4 }, charcoal: { stage: 'active', count: 0 }, woodenBird: { stage: 'ready', count: 0 } }
  })
  await page.goto('/')
  await resume(page)
  const marks = page.getByTestId('map-mark')
  await page.keyboard.press('KeyM')
  // 同じ人への用は、1つの印にまとまる
  await expect(marks).toHaveText(['ドゥランに報告と届け物', 'リウに報告'])
  // 同じ村に印が並んでも、文字は重ならない
  const [first, second] = await Promise.all([0, 1].map(async (i) => (await marks.nth(i).locator('span').boundingBox())!))
  expect(Math.abs(first!.y - second!.y)).toBeGreaterThanOrEqual(Math.min(first!.height, second!.height))
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('hint')).toContainText('ドゥラン')
  await page.keyboard.press('KeyE')
  await page.getByText('「斧置きの炭」を渡す').click()
  await expect(page.getByTestId('dialogue')).toContainText('よく眠らせてある')
  await expect(page.getByTestId('reward')).toContainText('金貨35')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('hud-gold')).toHaveText('60')
  await page.keyboard.press('KeyM')
  await expect(marks).toHaveText(['ドゥランに報告', 'リウに報告'])
  await page.getByTestId('tab-quests').click()
  await page.getByTestId('quest-charcoal').click()
  await expect(page.getByTestId('quest-status')).toHaveText('終えた依頼')
})

test('受けた依頼がなければ、手帳に依頼はないと出て、終えた依頼はその下で選べる', async ({ page }) => {
  await placeSave(page, { ...facing(SHRINES[0]!, 1.7), quests: { hounds: { stage: 'done', count: 5 } } })
  await page.goto('/')
  await resume(page)
  await page.keyboard.press('KeyI')
  await page.getByTestId('tab-quests').click()
  const none = page.getByTestId('no-quests')
  await expect(none).toHaveText('依頼はない')
  await expect(page.getByTestId('quest-hounds')).toBeFocused()
  expect((await none.boundingBox())!.y).toBeLessThan((await page.getByTestId('quest-hounds').boundingBox())!.y)
  await expect(page.getByTestId('quest-detail')).toContainText('門の外の野犬')
  await page.screenshot({ path: 'test-results/quests-done.png' })
})

test('魔術は使えず画面にも出ない。祠で祈ると傷が癒えて旅が記録される', async ({ page }) => {
  await placeSave(page, { ...facing(SHRINES[0]!, 1.7), health: 30 })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('祈る')
  await page.keyboard.press('Digit3')
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(1500)
  expect(await gauge(page, '体力')).toBe(30)
  await expect(page.getByRole('meter', { name: '魔力' })).toHaveCount(0)
  await expect(page.getByTestId('spell-name')).toHaveCount(0)
  await page.keyboard.press('KeyE')
  await expect(page.getByTestId('notices')).toContainText('旅を記録した')
  await expect.poll(() => gauge(page, '体力')).toBe(100)
  expect((await saved(page)).health).toBe(100)
})

test('最後の依頼を報告すると結びが流れ、読み終えると旅を続けられる', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.keeper.stops[0]!, 2.2), beastSlain: true,
    quests: { hounds: { stage: 'done', count: 5 }, ruins: { stage: 'done', count: 3 }, bronzeEater: { stage: 'ready', count: 1 } }
  })
  await page.goto('/')
  await resume(page)
  await expect(page.getByTestId('hint')).toContainText('話す')
  await page.keyboard.press('KeyE')
  await page.getByText('「青銅喰い」を報告する').click()
  const reward = page.getByTestId('reward')
  await expect(reward).toContainText('「青銅喰い」の報酬を受け取った')
  await expect(reward).toContainText('金貨400')
  await page.getByText('立ち去る').click()
  await expect(page.getByTestId('dialogue')).toContainText('灯の残る夜')
  await page.getByText('続きを読む').click()
  await page.getByText('続きを読む').click()
  await expect(page.getByTestId('dialogue-text')).toContainText('ミラの名は')
  await page.screenshot({ path: 'test-results/epilogue.png' })
  await page.getByText('旅を続ける').click()
  await expect(page.getByTestId('dialogue')).toBeHidden()
  await expect(page.getByTestId('hud-gold')).toHaveText('425')
  expect((await saved(page)).quests.bronzeEater.stage).toBe('done')
})
