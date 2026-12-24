import { expect, test, type Page } from '@playwright/test'

// 実機の代わりに、ブラウザが返すコントローラーの状態を差し替えて確認する
const PS4 = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'
const BUTTON = { south: 0, east: 1, west: 2, north: 3, r1: 5, r2: 7, start: 9, l3: 10, up: 12, down: 13, left: 14, right: 15 }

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
  await page.goto('/')
  await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90_000 })
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { problems: string[] }).problems).toEqual([])
})

const setButton = (page: Page, index: number, value: number) => page.evaluate(([index, value]) => {
  (window as unknown as PadWindow).pad!.buttons[index!] = value!
}, [index, value])

const tilt = (page: Page, ...axes: number[]) => page.evaluate((axes) => {
  (window as unknown as PadWindow).pad!.axes = axes
}, axes)

/** 描画が2回進むのを待ち、押下と解放を確実に読み取らせる */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
}))

async function tap (page: Page, index: number): Promise<void> {
  await setButton(page, index, 1)
  await settle(page)
  await setButton(page, index, 0)
  await settle(page)
}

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

test('PS4 のコントローラーだけで、開始、移動、戦闘ができる', async ({ page }) => {
  await connect(page, PS4, BUTTON.south)
  // 最初のボタンは持ち替えの合図。案内が切り替わり、開始ボタンが選ばれる
  await expect(page.getByTestId('control-guide')).toContainText('OPTIONS')
  await expect(page.getByTestId('start')).toBeFocused()
  await tap(page, BUTTON.south)
  await expect(page.getByTestId('title-screen')).toBeHidden()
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
  await tilt(page, 0, 0, 1, 0)
  await page.waitForTimeout(530)
  await tilt(page, 0, -1, 0, 0)
  await expect.poll(async () => await metric(page, 'x') - before).toBeGreaterThan(2)
  await tilt(page, 0, 0, 0, 0)
  await expect.poll(() => metric(page, 'speed')).toBe(0)

  // △は抜刀、もう一度で攻撃。○は強攻撃。右上の案内も、構えているかどうかで切り替わる
  const help = page.getByTestId('action-help')
  await expect(help).toContainText('△抜刀')
  await expect(help).toContainText('移動 + △跳躍攻撃')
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
  await connect(page, XBOX, BUTTON.start)
  await expect(page.getByTestId('control-guide')).toContainText('RT')
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('title-screen')).toBeHidden()
  await expect(page.getByTestId('potion-key')).toHaveText('X')

  await tap(page, BUTTON.start)
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await expect(page.getByTestId('resume')).toBeFocused()

  // 再開 → 反転 → 画質 → 音量 と上へ移る
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.south)
  await expect(page.getByRole('checkbox')).toBeChecked()
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.right)
  await expect(page.getByTestId('quality')).toHaveValue('low')
  await tap(page, BUTTON.left)
  await expect(page.getByTestId('quality')).toHaveValue('high')
  await tap(page, BUTTON.up)
  await tap(page, BUTTON.left)
  await expect(page.getByRole('slider').nth(1)).toHaveValue('0.65')
  await expect(page.getByTestId('pause-menu')).toContainText('65')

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
  await expect(page.getByTestId('start')).toBeFocused()
})

test('コントローラーからマウスへ持ち替えると、案内とマウスの固定が戻る', async ({ page }) => {
  await connect(page, XBOX, BUTTON.start)
  await tap(page, BUTTON.start)
  await expect(page.getByTestId('title-screen')).toBeHidden()
  await page.mouse.click(640, 360)
  await expect(page.getByTestId('potion-key')).toHaveText('R')
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
})
