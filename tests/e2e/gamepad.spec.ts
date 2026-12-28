import { expect, test, type Locator, type Page } from '@playwright/test'
import { ROUTINES } from '../../data/counties/grauen/routines'
import { facing, placeSave } from './savedGame'

// 実機の代わりに、ブラウザが返すコントローラーの状態を差し替えて確認する
const PS4 = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'
const BUTTON = { south: 0, east: 1, west: 2, north: 3, l1: 4, r1: 5, r2: 7, share: 8, start: 9, l3: 10, up: 12, down: 13, left: 14, right: 15 }

interface PadState { id: string, axes: number[], buttons: number[] }
type PadWindow = Window & { pad: PadState | null }

test.setTimeout(150_000)

test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  Object.assign(page, { problems })
  await page.addInitScript(() => {
    const target = window as unknown as PadWindow
    target.pad = null
    navigator.getGamepads = () => [target.pad && {
      id: target.pad.id, index: 0, connected: true, mapping: 'standard', axes: [...target.pad.axes],
      buttons: target.pad.buttons.map((value) => ({ value, pressed: value > 0, touched: value > 0 }))
    } as unknown as Gamepad]
  })
})

const open = async (page: Page, button = 'start') => {
  await page.goto('/')
  await expect(page.getByTestId(button)).toBeEnabled({ timeout: 90_000 })
}

test.afterEach(async ({ page }) => {
  expect((page as Page & { problems: string[] }).problems).toEqual([])
})

const setButton = (page: Page, index: number, value: number) => page.evaluate(([index, value]) => {
  (window as unknown as PadWindow).pad!.buttons[index!] = value!
}, [index, value])

const tilt = (page: Page, ...axes: number[]) => page.evaluate((axes) => {
  (window as unknown as PadWindow).pad!.axes = axes
}, axes)

/** 右スティックを右へ ms の間だけ倒す。画面とのやり取りが遅れて回り過ぎないよう、時間は画面の側で計る */
const turnRight = (page: Page, ms: number) => page.evaluate((ms) => new Promise<void>((resolve) => {
  const pad = (window as unknown as PadWindow).pad!
  const start = performance.now()
  pad.axes = [0, 0, 1, 0]
  const wait = () => {
    if (performance.now() - start < ms) return void requestAnimationFrame(wait)
    pad.axes = [0, 0, 0, 0]
    resolve()
  }
  requestAnimationFrame(wait)
}), ms)

/** 描画が2回進むのを待ち、押下と解放を確実に読み取らせる */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
}))

/** 押して、すぐに離す。画面とのやり取りが遅れて押し続けた扱いにならないよう、画面の側で続けて行う */
const tap = (page: Page, index: number) => page.evaluate(async (index) => {
  const { buttons } = (window as unknown as PadWindow).pad!
  for (const value of [1, 0]) {
    buttons[index] = value
    await new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())) })
  }
}, index)

/** ブラウザは最初のボタンが押された時点で機器を知らせるため、押した状態で現れて、すぐに離す */
async function connect (page: Page, id: string, button: number): Promise<void> {
  await page.evaluate(([id, button]) => {
    const buttons = Array<number>(17).fill(0)
    buttons[button] = 1
    ;(window as unknown as PadWindow).pad = { id, axes: [0, 0, 0, 0], buttons }
  }, [id, button] as const)
  await settle(page)
  await setButton(page, button, 0)
  await settle(page)
}

const text = (page: Page, name: string) => page.locator(`[data-metric="${name}"]`).textContent()
const metric = async (page: Page, name: string) => Number(await text(page, name))

/** 操作一覧に出ている絵を、形ごとに確かめる */
async function expectGlyphs (page: Page, glyphs: Record<string, string[]>): Promise<void> {
  const guide = page.getByTestId('control-guide')
  for (const [shape, labels] of Object.entries(glyphs)) await expect(guide.locator(`[data-shape="${shape}"]`)).toHaveText(labels)
}

test('PS4 のコントローラーだけで、開始、移動、戦闘ができる', async ({ page }) => {
  await open(page)
  // つなぐ前は、キーとマウスの絵が出ている
  await expectGlyphs(page, {
    wasd: ['WASD', 'WASD'], pointer: ['マウス'], mouse: ['ホイール', '左クリック', '左クリック', '右クリック', '中クリック'],
    key: ['Q', 'Shift', 'E', 'X', 'R', 'Ctrl', 'C', 'I', 'M', 'Esc', 'L'], face: []
  })
  await connect(page, PS4, BUTTON.south)
  // 最初のボタンは持ち替えの合図。案内が切り替わり、開始ボタンが選ばれる
  await expect(page.getByTestId('control-guide')).toContainText('OPTIONS')
  await expect(page.getByTestId('start')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('title-screen')).toBeHidden()
  // 序文は、✕で残りをすべて出し、もう一度押すと旅に出る
  const next = page.getByTestId('prologue-next')
  await expect(next).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(next).toHaveText('旅に出る')
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('potion-key')).toHaveText('□')
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull()

  // 計測表示の切り替えはキーボードにしかない。直後にコントローラーへ戻る
  await page.keyboard.press('KeyL')
  await expect(page.getByTestId('debug')).toBeVisible()

  await tilt(page, 0, -0.3, 0, 0)
  await expect.poll(() => metric(page, 'speed')).toBeGreaterThan(1.6)
  expect(await metric(page, 'speed')).toBeLessThan(3.5)
  await tilt(page, 0, -1, 0, 0)
  await expect.poll(() => metric(page, 'speed')).toBeGreaterThan(4.5)
  await expect(page.getByTestId('potion-key')).toHaveText('□')
  // 納刀中は L3 でも R1 でも走り出せる
  await expect(page.getByTestId('action-help')).toContainText('R1 / L3全力疾走')
  // ボタンは絵で出し、R2、R1、L3 は形で見分けられる
  await expect(page.getByTestId('action-help').locator('[data-shape="trigger"]')).toHaveText('R2')
  await expect(page.getByTestId('action-help').locator('[data-shape="bumper"]')).toHaveText('R1')
  await expect(page.getByTestId('action-help').locator('[data-shape="stick"]')).toHaveText('L3')
  for (const dash of [BUTTON.l3, BUTTON.r1]) {
    await tap(page, dash)
    await expect.poll(() => metric(page, 'speed')).toBeGreaterThan(6.5)
    await tap(page, dash)
    await expect.poll(() => metric(page, 'speed')).toBeLessThan(5)
  }
  await tilt(page, 0, 0, 0, 0)
  await expect.poll(() => metric(page, 'speed')).toBe(0)

  // 右へ約90度旋回してから前へ進むと、東へ動く
  const before = await metric(page, 'x')
  await turnRight(page, 530)
  await tilt(page, 0, -1, 0, 0)
  await expect.poll(async () => await metric(page, 'x') - before).toBeGreaterThan(2)
  await tilt(page, 0, 0, 0, 0)
  await expect.poll(() => metric(page, 'speed')).toBe(0)

  // △は抜刀、もう一度で攻撃。○は強攻撃。右上の案内も、構えているかどうかで切り替わる
  const help = page.getByTestId('action-help')
  await expect(help).toContainText('△抜刀')
  await expect(help).toContainText('左スティック + △跳躍攻撃')
  await expect(help).not.toContainText('納刀')
  await tap(page, BUTTON.north)
  await expect.poll(() => text(page, 'armed')).toBe('true')
  await expect(help).toContainText('△攻撃')
  await expect(help).toContainText('R1 / □納刀')
  await expect(help).not.toContainText('跳躍攻撃')
  await expect(page.getByTestId('potion-key')).toBeHidden()
  await expect.poll(() => text(page, 'action')).toBe('move')
  for (const attack of [BUTTON.north, BUTTON.east]) {
    await tap(page, attack)
    await expect.poll(() => text(page, 'action'), { intervals: [50] }).toBe('attack')
    await expect.poll(() => text(page, 'action')).toBe('move')
  }
  await setButton(page, BUTTON.r2, 1)
  await expect.poll(() => text(page, 'action')).toBe('guard')
  await setButton(page, BUTTON.r2, 0)
  await expect.poll(() => text(page, 'action')).toBe('move')
  await tap(page, BUTTON.south)
  await expect.poll(() => text(page, 'action'), { intervals: [50] }).toBe('dodge')
  await expect.poll(() => text(page, 'action')).toBe('move')
  // □でも R1 でも納刀できる
  for (const sheathe of [BUTTON.west, BUTTON.r1]) {
    await tap(page, sheathe)
    await expect.poll(() => text(page, 'armed')).toBe('false')
    await expect.poll(() => text(page, 'action')).toBe('move')
    await tap(page, BUTTON.north)
    await expect.poll(() => text(page, 'armed')).toBe('true')
    await expect.poll(() => text(page, 'action')).toBe('move')
  }
})

test('Xbox のコントローラーだけで、ポーズ画面の設定変更、再開、タイトルへの復帰ができる', async ({ page }) => {
  await open(page)
  await connect(page, XBOX, BUTTON.start)
  // 操作一覧のボタンは、すべて絵で出す
  await expectGlyphs(page, {
    trigger: ['RT'], bumper: ['RB'], stick: ['LS', 'RS'], tilt: ['左スティック', '右スティック', '左スティック'], cross: ['十字キー上下'],
    icon: ['View', 'Menu'], face: ['Y', 'Y', 'B', 'A', 'X', 'A']
  })
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('title-screen')).toBeHidden()
  // 序文は、開始ボタンで飛ばせる
  await expect(page.getByTestId('prologue')).toBeVisible()
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('potion-key')).toHaveText('X')

  await tap(page, BUTTON.start)
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await expect(page.getByTestId('resume')).toBeFocused()

  // 再開 → 振動 → 反転 → 画質 → 効果音の音量 と上へ移る
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('vibration')).not.toBeChecked()
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.south)
  await expect(page.getByRole('checkbox', { name: '上下の視点操作を反転する' })).toBeChecked()
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.right)
  await expect(page.getByTestId('quality')).toHaveValue('low')
  await tap(page, BUTTON.left)
  await expect(page.getByTestId('quality')).toHaveValue('high')
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.left)
  await expect(page.getByTestId('effects')).toHaveValue('0.95')
  await expect(page.getByTestId('pause-menu')).toContainText('95')

  await tap(page, BUTTON.east)
  await expect(page.getByTestId('pause-menu')).toBeHidden()

  // 切断すると止まり、つなぎ直せば続けられる
  await page.evaluate(() => { (window as unknown as PadWindow).pad = null })
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await connect(page, XBOX, BUTTON.start)
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('pause-menu')).toBeHidden()

  // 別のウィンドウへ移っても止まる
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(page.getByTestId('resume')).toBeFocused()
  await tap(page, BUTTON.down)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('title-screen')).toBeVisible()
  // 始めた時点で記録ができているため、続きからが選ばれる
  await expect(page.getByTestId('continue-1')).toBeFocused()

  // 新しい旅を記録する番号も、コントローラーで選べる
  await tap(page, BUTTON.down)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('hero-name')).toBeFocused()
  await expect(page.getByTestId('slot-2')).toBeChecked()
  await tap(page, BUTTON.down)
  await expect(page.getByTestId('slot-1')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('slot-1')).toBeChecked()
  await expect(page.getByTestId('overwrite-warning')).toBeVisible()
})

test('コントローラーからマウスへ持ち替えると、案内とマウスの固定が戻る', async ({ page }) => {
  await open(page)
  await connect(page, XBOX, BUTTON.start)
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('prologue')).toBeVisible()
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('prologue')).toBeHidden()
  await page.mouse.click(640, 360)
  await expect(page.getByTestId('potion-key')).toHaveText('R')
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
})

test('コントローラーだけで、売る数を左右で選び、1つ戻りながら売れる', async ({ page }) => {
  await placeSave(page, { ...facing(ROUTINES.merchant.stops[0]!, 2.2), gold: 0, items: { ironSword: 1, kiteShield: 1, leatherArmor: 1, houndPelt: 4 }, obtainedItems: ['houndPelt'] })
  await open(page, 'continue-1')
  await connect(page, PS4, BUTTON.south)
  await expect(page.getByTestId('continue-1')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('hint')).toContainText('✕話す')
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('skip')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('option').first()).toBeFocused()
  const reach = async (target: Locator, button: number) => {
    for (let i = 0; i < 8 && !await target.evaluate((element) => element === document.activeElement); i++) await tap(page, button)
    await expect(target).toBeFocused()
  }
  await reach(page.getByTestId('option').filter({ hasText: '品物を売る' }), BUTTON.down)
  await tap(page, BUTTON.south)
  await reach(page.getByTestId('sell-houndPelt'), BUTTON.up)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('option').first()).toBeFocused()
  await tap(page, BUTTON.south)
  const amount = page.getByTestId('sale-amount')
  await expect(amount).toBeFocused()
  await tap(page, BUTTON.right)
  await tap(page, BUTTON.right)
  await tap(page, BUTTON.left)
  await expect(page.getByTestId('sale-question')).toHaveText('野犬の毛皮 2個を金貨16で売りますか？')
  // 決定を続けて押しても、数量の欄では売れない
  await tap(page, BUTTON.south)
  await expect(amount).toBeFocused()
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('sale')).toHaveAttribute('data-stage', 'way')
  await expect(page.getByTestId('option').first()).toBeFocused()
  await tap(page, BUTTON.south)
  await tap(page, BUTTON.right)
  await tap(page, BUTTON.down)
  await expect(page.getByTestId('option').first()).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('shop-gold')).toHaveText('16')
  // 残りがあれば、同じ行が選ばれている
  await expect(page.getByTestId('sell-houndPelt')).toBeFocused()
})

test('コントローラーだけで、会話、買い物、装備の変更ができる', async ({ page }) => {
  await placeSave(page, {
    ...facing(ROUTINES.merchant.stops[0]!, 2.2), gold: 200,
    items: { ironSword: 1, steelSword: 1, kiteShield: 1, leatherArmor: 1, mailArmor: 1, plateArmor: 1, potion: 2, woodenBird: 1, bronzeFinger: 1 }
  })
  await open(page, 'continue-1')
  await connect(page, PS4, BUTTON.south)
  await expect(page.getByTestId('continue-1')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('hint')).toContainText('✕話す')
  await tap(page, BUTTON.south)
  // 台詞の途中で決定すると残りがすべて出て、選択肢に移る
  await expect(page.getByTestId('skip')).toBeFocused()
  await expect(page.getByTestId('skip')).toHaveText('✕早送り')
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-finished', 'true')
  await expect(page.getByTestId('option').first()).toBeFocused()
  const shop = page.getByTestId('option').filter({ hasText: '品物を買う' })
  for (let i = 0; i < 6 && !await shop.evaluate((element) => element === document.activeElement); i++) await tap(page, BUTTON.down)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('shop')).toBeVisible()
  const shield = page.getByTestId('buy-wardenShield')
  for (let i = 0; i < 6 && !await shield.evaluate((element) => element === document.activeElement); i++) await tap(page, BUTTON.down)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('shop-gold')).toHaveText('20')
  // ○では1つ前の選択肢へ戻り、もう1度押すと会話が閉じる
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('shop')).toBeHidden()
  await expect(shop).toBeVisible()
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('dialogue')).toBeHidden()

  await tap(page, BUTTON.share)
  const item = page.getByTestId('item-wardenShield')
  await expect(item).toBeVisible()
  await expect(page.getByTestId('action-hint')).toHaveText('✕操作を選ぶ')
  // タブの両端に L1 と R1 が出る。キーボードへ持ち替えると消えるが、タブの位置は変わらない
  const glyphs = [page.getByTestId('tab-previous'), page.getByTestId('tab-next')] as const
  await expect(glyphs[0]).toHaveText('L1')
  await expect(glyphs[1]).toHaveText('R1')
  const tabs = () => Promise.all(['items', 'status', 'quests', 'map'].map((id) => page.getByTestId(`tab-${id}`).boundingBox()))
  const before = await tabs()
  expect((await glyphs[0].boundingBox())!.x).toBeLessThan(before[0]!.x)
  expect((await glyphs[1].boundingBox())!.x).toBeGreaterThan(before[3]!.x + before[3]!.width - 1)
  await page.keyboard.press('KeyZ')
  for (const glyph of glyphs) await expect(glyph).toBeHidden()
  expect(await tabs()).toEqual(before)
  await tap(page, BUTTON.l3)
  for (const glyph of glyphs) await expect(glyph).toBeVisible()
  // 1段目は 鉄の剣、鋼の長剣、使い古しの盾、門番の丸盾、革鎧、鎖と鋼の鎧。並びのとおり上下左右に移れる
  await expect(page.getByTestId('item-ironSword')).toBeFocused()
  for (const id of ['steelSword', 'kiteShield', 'wardenShield']) {
    await tap(page, BUTTON.right)
    await expect(page.getByTestId(`item-${id}`)).toBeFocused()
  }
  await expect(page.getByTestId('item-detail')).toHaveAttribute('data-item', 'wardenShield')
  // ✕で操作の一覧が開き、○で閉じて品物へ戻る。タブへは移らない
  const back = page.getByTestId('close-journal')
  const menu = page.getByTestId('item-menu')
  await expect(back).toHaveText('○閉じる')
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('equip')).toBeFocused()
  await expect(back).toHaveText('○戻る')
  // 一覧が開いている間は、その中だけを移る
  for (const button of [BUTTON.up, BUTTON.left, BUTTON.right]) {
    await tap(page, button)
    await expect(page.getByTestId('equip')).toBeFocused()
  }
  for (const id of ['discard', 'close-menu']) {
    await tap(page, BUTTON.down)
    await expect(page.getByTestId(id)).toBeFocused()
  }
  await tap(page, BUTTON.east)
  await expect(menu).toBeHidden()
  await expect(item).toBeFocused()
  await expect(back).toHaveText('○閉じる')
  // 操作を✕で決めると装備し、品物の選択へ戻る
  await tap(page, BUTTON.south)
  await tap(page, BUTTON.south)
  await expect(item).toHaveAccessibleName(/装備中/)
  await expect(menu).toBeHidden()
  await expect(item).toBeFocused()
  // 2段目は 磨き鋼の鎧、薬、小鳥、青銅の指
  await tap(page, BUTTON.down)
  await expect(page.getByTestId('item-bronzeFinger')).toBeFocused()
  // 真下が空の枠なら、近くの物へ移る
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.right)
  await expect(page.getByTestId('item-leatherArmor')).toBeFocused()
  await tap(page, BUTTON.down)
  await expect(page.getByTestId('item-bronzeFinger')).toBeFocused()
  // 捨てる前の確かめでは、やめる方が選ばれている
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('discard')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('cancel-discard')).toBeFocused()
  // ○でもやめられる
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('discard')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('cancel-discard')).toBeFocused()
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('item-bronzeFinger')).toBeHidden()
  await expect(page.getByTestId('item-woodenBird')).toBeFocused()

  // どの頁でも、十字キーと左スティックではタブへ移れない。めくれるのは L1 と R1 だけ
  const focusOnTab = () => page.evaluate(() => document.activeElement?.closest('header') !== null)
  const stayOffTabs = async () => {
    expect(await focusOnTab()).toBe(false)
    for (const button of [BUTTON.up, BUTTON.up, BUTTON.left, BUTTON.right, BUTTON.down]) {
      await tap(page, button)
      expect(await focusOnTab()).toBe(false)
    }
    await tilt(page, 0, -1, 0, 0)
    await settle(page)
    await tilt(page, 0, 0, 0, 0)
    await settle(page)
    expect(await focusOnTab()).toBe(false)
  }
  await stayOffTabs()
  await expect(page.getByTestId('bag')).toBeVisible()
  await tap(page, BUTTON.r1)
  await expect(page.getByTestId('defense')).toHaveText('14')
  await stayOffTabs()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('defense')).toBeVisible()
  await tap(page, BUTTON.l1)
  await expect(page.getByTestId('item-woodenBird')).toBeVisible()
  await tap(page, BUTTON.r1)
  await tap(page, BUTTON.r1)
  await expect(page.getByTestId('tab-quests')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('no-quests')).toHaveText('依頼はない')
  await page.screenshot({ path: 'test-results/quests-none.png' })
  await stayOffTabs()
  await tap(page, BUTTON.r1)
  await expect(page.getByTestId('map')).toBeVisible()
  await stayOffTabs()
  // 戻る先のない所では、○で閉じる
  await expect(back).toHaveText('○閉じる')
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('journal')).toBeHidden()
  await tap(page, BUTTON.share)
  await expect(page.getByTestId('item-ironSword')).toBeFocused()
  await tap(page, BUTTON.east)
  await expect(page.getByTestId('journal')).toBeHidden()
  // SHARE は、操作を選んでいる途中でも1回で閉じる
  await tap(page, BUTTON.share)
  await expect(page.getByTestId('item-ironSword')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(back).toHaveText('○戻る')
  await tap(page, BUTTON.share)
  await expect(page.getByTestId('journal')).toBeHidden()
})
