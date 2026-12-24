import { expect, test, type Page } from '@playwright/test'
import { skipPrologue } from './prologue'

const metric = async (page: Page, name: string) =>
  Number(await page.locator(`[data-metric="${name}"]`).textContent())

const position = async (page: Page) => ({ x: await metric(page, 'x'), z: await metric(page, 'z') })

/** 開始ボタンを押した位置 */
const START = { x: 0, y: 0 }

// 初めての起動は描画プログラムの用意に時間がかかり、並べて走らせるとさらに延びる
test.setTimeout(150_000)

test.beforeEach(async ({ page }) => {
  const problems: string[] = []
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  Object.assign(page, { problems })
  // パソコンにつながっている本物のコントローラーの操作が、テストに混ざらないようにする
  await page.addInitScript(() => { navigator.getGamepads = () => [] })
  await page.goto('/')
  await expect(page.getByTestId('start')).toBeEnabled({ timeout: 90_000 })
  // 以後のマウスの移動は、押した位置からの差として旋回に使われる
  const box = (await page.getByTestId('start').boundingBox())!
  START.x = Math.round(box.x + box.width / 2)
  START.y = Math.round(box.y + box.height / 2)
  await page.mouse.click(START.x, START.y)
  await expect(page.getByTestId('title-screen')).toBeHidden()
  await skipPrologue(page)
  await page.keyboard.press('KeyL')
  await expect(page.getByTestId('debug')).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect((page as Page & { problems: string[] }).problems).toEqual([])
})

test('走行と全力疾走で移動し、キーを離すと止まる', async ({ page }) => {
  const start = await position(page)
  await page.keyboard.down('KeyW')
  await expect.poll(() => metric(page, 'speed')).toBeGreaterThan(4.5)
  await page.keyboard.down('ControlLeft')
  await expect.poll(() => metric(page, 'speed')).toBeGreaterThan(6.5)
  await page.keyboard.up('ControlLeft')
  await page.keyboard.up('KeyW')
  await expect.poll(() => metric(page, 'speed')).toBe(0)
  const end = await position(page)
  expect(end.z).toBeLessThan(start.z - 1)
})

test('マウスで旋回した方向へ進み、ホイールで距離が変わる', async ({ page }) => {
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
  const start = await position(page)
  await page.mouse.move(640, 360)
  // 右へ約90度
  for (let i = 1; i <= 7; i++) await page.mouse.move(640 + i * 100, 360)
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(900)
  await page.keyboard.up('KeyW')
  const end = await position(page)
  expect(end.x - start.x).toBeGreaterThan(2)

  const before = await metric(page, 'camera')
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100)
  await expect.poll(() => metric(page, 'camera')).toBeGreaterThan(before + 1)
})

const text = (page: Page, name: string) => page.locator(`[data-metric="${name}"]`).textContent()
const waitForLock = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')

test('抜刀、攻撃、ガード、回避、納刀が入力どおりに動く', async ({ page }) => {
  await waitForLock(page)
  await page.mouse.move(640, 360)
  const help = page.getByTestId('action-help')
  await expect(help).toContainText('X抜刀')
  await expect(help).toContainText('Ctrl / C全力疾走')
  await page.keyboard.press('KeyX')
  await expect.poll(() => text(page, 'armed')).toBe('true')
  await expect.poll(() => text(page, 'action')).toBe('move')
  await expect(help).toContainText('X納刀')
  await expect(help).toContainText('左クリック攻撃')
  await expect(help).not.toContainText('抜刀')

  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(() => text(page, 'action'), { intervals: [50] }).toBe('attack')
  await expect.poll(() => text(page, 'action')).toBe('move')

  await page.mouse.down({ button: 'right' })
  await expect.poll(() => text(page, 'action')).toBe('guard')
  const guarded = await position(page)
  await page.keyboard.down('KeyA')
  await expect.poll(async () => guarded.x - (await position(page)).x).toBeGreaterThan(0.5)
  expect(await text(page, 'action')).toBe('guard')
  await page.keyboard.up('KeyA')
  await expect.poll(() => metric(page, 'speed')).toBe(0)
  await page.mouse.up({ button: 'right' })
  await expect.poll(() => text(page, 'action')).toBe('move')

  const start = await position(page)
  await page.keyboard.press('ShiftLeft')
  await expect.poll(() => metric(page, 'stamina'), { intervals: [50] }).toBeLessThan(80)
  await expect.poll(() => text(page, 'action')).toBe('move')
  const end = await position(page)
  expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThan(3)

  await page.keyboard.press('KeyX')
  await expect.poll(() => text(page, 'armed')).toBe('false')
})

test('納刀中に移動しながら攻撃すると、押した方向へ跳びかかる', async ({ page }) => {
  // マウスを動かすとカメラが回るため、開始ボタンを押した位置のまま操作する
  await waitForLock(page)
  const start = await position(page)
  await page.keyboard.down('KeyD')
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(() => text(page, 'action'), { intervals: [50] }).toBe('attack')
  await page.keyboard.up('KeyD')
  await expect.poll(() => text(page, 'action')).toBe('move')
  expect(await text(page, 'armed')).toBe('true')
  const end = await position(page)
  expect(end.x - start.x).toBeGreaterThan(3.5)
  expect(Math.abs(end.z - start.z)).toBeLessThan(0.8)
})

test('開始地点から村の門をくぐり、広場まで歩いて行ける', async ({ page }) => {
  await waitForLock(page)
  const start = await position(page)
  // 門は背後にある。カメラを北へ向けたまま左へ寄り、手前へ下がってくぐる
  // 負荷が高いとキーを離すのが遅れ、寄り過ぎて門の柱に当たる。通れる幅に収まるまで少しずつ直す
  const side = async () => (await position(page)).x - start.x
  for (let i = 0; i < 20 && Math.abs(await side() + 1.6) > 0.7; i++) {
    await page.keyboard.press(await side() > -1.6 ? 'KeyA' : 'KeyD', { delay: 120 })
    await expect.poll(() => metric(page, 'speed')).toBe(0)
  }
  expect(Math.abs(await side() + 1.6)).toBeLessThanOrEqual(0.7)
  await page.keyboard.down('KeyS')
  await expect.poll(async () => (await position(page)).z, { timeout: 20_000 }).toBeGreaterThan(start.z + 26)
  await page.keyboard.up('KeyS')
  await expect.poll(() => metric(page, 'speed')).toBe(0)
  expect(await metric(page, 'health')).toBe(100)
})

test('野犬に倒されると結果画面が出て、最後の記録から再開できる', async ({ page }) => {
  await waitForLock(page)
  // ポーションの案内は、傷ついて飲めるようになるまで出ない
  const help = page.getByTestId('action-help')
  await expect(help).toContainText('回避')
  await expect(help).not.toContainText('ポーション')
  // 北東の草原にいる野犬の縄張りへ向かい、何もせずに襲われる
  await page.mouse.move(START.x + 460, START.y, { steps: 6 })
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(6200)
  await page.keyboard.up('KeyW')
  await expect(help).toContainText('Rポーション', { timeout: 40_000 })
  await expect(page.getByTestId('defeat-screen')).toBeVisible({ timeout: 50_000 })
  await page.getByTestId('retry').click()
  await expect(page.getByTestId('defeat-screen')).toBeHidden()
  await expect.poll(() => metric(page, 'health')).toBe(100)
})

test('マウス固定の解除でポーズし、画質の変更、再開、タイトルへの復帰ができる', async ({ page }) => {
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS')
  await page.evaluate(() => document.exitPointerLock())
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  const canvas = page.locator('canvas')
  const width = () => canvas.evaluate((element: HTMLCanvasElement) => element.width / element.clientWidth)
  for (const quality of ['low', 'high']) {
    await page.getByTestId('quality').selectOption(quality)
    await expect.poll(width).toBeGreaterThan(0)
    await page.waitForTimeout(400)
  }
  await page.getByTestId('resume').click()
  await expect(page.getByTestId('pause-menu')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await page.getByTestId('to-title').click()
  await expect(page.getByTestId('title-screen')).toBeVisible()
})
