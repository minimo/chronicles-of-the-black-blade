import { GAMEPAD, GAMEPAD_BINDINGS, GAMEPAD_DIRECTIONS, GAMEPAD_MENU_BINDINGS, GAMEPAD_SHEATHED_BINDINGS } from '../../data/input'
import type { Pulse } from '../../data/rumble'
import { clamp, lerp } from '../core/math'
import type { GameAction, GamepadKind, MenuCommand } from '../types'
import type { InputSource } from './InputSource'

export interface GamepadHandlers {
  /** 使われている間、更新のたびに呼ぶ */
  onUsed: (kind: GamepadKind) => void
  /** setEnabled(false) の間の操作を、メニューの操作として渡す */
  onMenu: (command: MenuCommand) => void
  /** 使っていた機器が読み取れなくなった */
  onLost: () => void
  /** 武器を構えているか。納刀中だけの割り当てを選ぶために使う */
  isReadied: () => boolean
}

type ReadGamepads = () => readonly (Gamepad | null)[]
type Direction = (typeof GAMEPAD_DIRECTIONS)[keyof typeof GAMEPAD_DIRECTIONS]

const DIRECTION_BUTTONS = Object.entries(GAMEPAD_DIRECTIONS).map(([index, direction]) => [Number(index), direction] as const)

function readGamepads (): readonly (Gamepad | null)[] {
  // 裏に回った画面が操作を受け付けないようにする
  if (!document.hasFocus()) return []
  try {
    return navigator.getGamepads()
  } catch {
    // 暗号化されていない接続や埋め込み先の制限で使えないときは、未接続として扱う
    return []
  }
}

/**
 * id の書式はブラウザごとに違うため、ベンダー番号と製品名の両方で見分ける。
 * PS4 用の製品名は "Wireless Controller" だけで、Xbox 用は先頭に "Xbox" が付く。
 */
export function detectGamepadKind (id: string): GamepadKind {
  return /054c|dualshock|dualsense|playstation|^wireless controller/i.test(id) ? 'playstation' : 'xbox'
}

/** 遊びを除いた倒し具合 (0 から 1) と、倒した向き */
function readStick (pad: Gamepad, axis: number): { x: number, y: number, strength: number } {
  const x = pad.axes[axis] ?? 0
  const y = pad.axes[axis + 1] ?? 0
  const length = Math.hypot(x, y)
  const { deadzone, saturation } = GAMEPAD.stick
  if (length <= deadzone) return { x: 0, y: 0, strength: 0 }
  return { x: x / length, y: y / length, strength: clamp((length - deadzone) / (saturation - deadzone), 0, 1) }
}

function isTouched (pad: Gamepad): boolean {
  return pad.buttons.some((button) => button.value > GAMEPAD.button.press) ||
    [0, 2].some((axis) => readStick(pad, axis).strength > GAMEPAD.stick.wake)
}

/**
 * Xbox と PlayStation のコントローラー。ボタンのイベントがないため、描画フレームごとに poll で読み取る。
 * 配置を判別できない機器 (mapping が standard でない物) は、誤った操作になるため使わない。
 */
export class GamepadInput implements InputSource {
  private readonly pressedHandlers = new Set<(action: GameAction) => void>()
  private readonly down = new Set<number>()
  /** 画面が切り替わる前から押しているボタン。離すまで無視し、決定に使った指で行動が出るのを防ぐ */
  private readonly stale = new Set<number>()
  private activeIndex: number | null = null
  private enabled = false
  private move = { x: 0, y: 0 }
  private lookX = 0
  private lookY = 0
  private zoomSteps = 0
  private sprinting = false
  /** 移動のスティックを戻してからの時間 */
  private centeredFor = 0
  private menuDirection: Direction | null = null
  /** 画面が切り替わる前から倒しているスティックを、中央へ戻すまで無視する */
  private stickBlocked = true
  private menuRepeatIn = 0
  /** 震えの終わる時刻 (ms) と、その強さ */
  private rumbling = { until: 0, strength: 0 }

  constructor (private readonly handlers: GamepadHandlers, private readonly read: ReadGamepads = readGamepads) {}

  /** 描画フレームごとに、ほかの読み取りより先に呼ぶ */
  poll (dt: number): void {
    const pad = this.selectPad()
    if (!pad) return
    if (isTouched(pad)) this.handlers.onUsed(detectGamepadKind(pad.id))

    const pressed = this.updateButtons(pad)
    for (const index of pressed) {
      // 同時に押した別のボタンで画面が切り替わったときは、残りを捨てる
      if (!this.stale.has(index)) this.dispatch(index)
    }
    if (this.enabled) this.updatePlay(pad, dt)
    else this.updateMenu(pad, dt)
  }

  getMove (): { x: number, y: number } {
    return this.move
  }

  isHeld (action: GameAction): boolean {
    if (!this.enabled) return false
    if (action === 'sprint') return this.sprinting
    for (const index of this.down) {
      if (GAMEPAD_BINDINGS[index] === action && !this.stale.has(index)) return true
    }
    return false
  }

  consumeLook (): { x: number, y: number } {
    const look = { x: this.lookX, y: this.lookY }
    this.lookX = 0
    this.lookY = 0
    return look
  }

  consumeZoom (): number {
    const steps = this.zoomSteps
    this.zoomSteps = 0
    return steps
  }

  onPressed (handler: (action: GameAction) => void): () => void {
    this.pressedHandlers.add(handler)
    return () => this.pressedHandlers.delete(handler)
  }

  setEnabled (enabled: boolean): void {
    this.enabled = enabled
    this.clear()
  }

  /** 使っている機器を震わせる。強い震えの途中では、弱い震えで上書きしない */
  vibrate ({ strong, weak, seconds }: Pulse, now = performance.now()): void {
    const pad = this.read().find((each) => each?.index === this.activeIndex)
    // 震える仕組みのない機器やブラウザでは、項目自体がない
    const actuator = pad?.vibrationActuator as GamepadHapticActuator | null | undefined
    const strength = Math.max(strong, weak)
    if (!actuator || (now < this.rumbling.until && strength < this.rumbling.strength)) return
    this.rumbling = { until: now + seconds * 1000, strength }
    actuator.playEffect('dual-rumble', { duration: seconds * 1000, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
  }

  dispose (): void {
    this.pressedHandlers.clear()
  }

  private clear (): void {
    this.down.forEach((index) => this.stale.add(index))
    this.move = { x: 0, y: 0 }
    this.lookX = 0
    this.lookY = 0
    this.zoomSteps = 0
    this.sprinting = false
    this.menuDirection = null
    this.stickBlocked = true
  }

  /** 複数つながっているときは、最後に触れた物を使う */
  private selectPad (): Gamepad | null {
    const pads = this.read().filter((pad): pad is Gamepad => pad !== null && pad.connected && pad.mapping === 'standard')
    const current = pads.find((pad) => pad.index === this.activeIndex)
    const touched = pads.find((pad) => pad !== current && isTouched(pad))
    if (current && (!touched || isTouched(current))) return current

    const next = touched ?? pads[0] ?? null
    const lost = !current && this.activeIndex !== null
    this.activeIndex = next?.index ?? null
    this.down.clear()
    this.stale.clear()
    // ブラウザは最初のボタンが押されるまで機器を知らせない。その1回は接続の合図とし、操作には使わない
    if (next) this.updateButtons(next)
    this.clear()
    if (lost) this.handlers.onLost()
    return next
  }

  /** 押下状態を更新し、新しく押されたボタンを返す */
  private updateButtons (pad: Gamepad): number[] {
    const pressed: number[] = []
    pad.buttons.forEach((button, index) => {
      const wasDown = this.down.has(index)
      const isDown = button.value > (wasDown ? GAMEPAD.button.release : GAMEPAD.button.press)
      if (isDown === wasDown) return
      if (isDown) {
        this.down.add(index)
        pressed.push(index)
      } else {
        this.down.delete(index)
        this.stale.delete(index)
      }
    })
    return pressed
  }

  private dispatch (index: number): void {
    if (this.enabled) {
      const sheathed = this.handlers.isReadied() ? undefined : GAMEPAD_SHEATHED_BINDINGS[index]
      const action = sheathed ?? GAMEPAD_BINDINGS[index]
      if (!action) return
      this.updateSprint(action)
      this.pressedHandlers.forEach((handler) => handler(action))
    } else {
      const command = GAMEPAD_MENU_BINDINGS[index]
      if (command) this.handlers.onMenu(command)
    }
  }

  private updateSprint (action: GameAction): void {
    if (action === 'sprint') {
      this.sprinting = !this.sprinting
      this.centeredFor = 0
    } else if (GAMEPAD.sprint.canceledBy.includes(action)) {
      this.sprinting = false
    }
  }

  private updatePlay (pad: Gamepad, dt: number): void {
    const left = readStick(pad, 0)
    this.centeredFor = left.strength > 0 ? 0 : this.centeredFor + dt
    if (this.centeredFor > GAMEPAD.sprint.releaseDelay) this.sprinting = false
    const amount = left.strength > 0 ? lerp(GAMEPAD.minMove, 1, left.strength) : 0
    // スティックは下が正
    this.move = { x: left.x * amount, y: -left.y * amount }

    const right = readStick(pad, 2)
    const { speed, exponent } = GAMEPAD.look
    const turn = right.strength ** exponent * dt
    this.lookX += right.x * speed.x * turn
    this.lookY += right.y * speed.y * turn

    const direction = this.heldDirection()
    if (direction === 'up') this.zoomSteps -= GAMEPAD.zoomSpeed * dt
    if (direction === 'down') this.zoomSteps += GAMEPAD.zoomSpeed * dt
  }

  private updateMenu (pad: Gamepad, dt: number): void {
    const direction = this.heldDirection() ?? this.stickDirection(pad)
    if (direction !== this.menuDirection) {
      this.menuDirection = direction
      this.menuRepeatIn = GAMEPAD.menu.repeatDelay
    } else {
      this.menuRepeatIn -= dt
      if (this.menuRepeatIn > 0) return
      this.menuRepeatIn = GAMEPAD.menu.repeatInterval
    }
    if (direction) this.handlers.onMenu(direction)
  }

  private heldDirection (): Direction | null {
    return DIRECTION_BUTTONS.find(([index]) => this.down.has(index) && !this.stale.has(index))?.[1] ?? null
  }

  private stickDirection (pad: Gamepad): Direction | null {
    const { x, y, strength } = readStick(pad, 0)
    if (strength < GAMEPAD.menu.release) this.stickBlocked = false
    if (this.stickBlocked) return null
    // 一度決まった向きは戻すまで保ち、斜めに倒したときに項目の移動と値の変更が混ざるのを防ぐ
    if (this.menuDirection && strength > GAMEPAD.menu.release) return this.menuDirection
    if (strength < GAMEPAD.menu.press) return null
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left'
    return y > 0 ? 'down' : 'up'
  }
}
