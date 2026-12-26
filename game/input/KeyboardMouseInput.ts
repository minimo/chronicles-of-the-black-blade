import { KEY_BINDINGS, KEY_MENU_BINDINGS, MOUSE_BINDINGS } from '../../data/input'
import type { GameAction, MenuCommand } from '../types'
import type { InputSource } from './InputSource'

const ACTION_BY_CODE = new Map(
  (Object.keys(KEY_BINDINGS) as GameAction[]).flatMap(
    (action) => KEY_BINDINGS[action].map((code) => [code, action] as const)
  )
)

export class KeyboardMouseInput implements InputSource {
  private readonly heldCodes = new Set<string>()
  /** メニューの操作に使い、まだ離していないキー */
  private readonly menuCodes = new Set<string>()
  private readonly heldMouseActions = new Set<GameAction>()
  private readonly pressedHandlers = new Set<(action: GameAction) => void>()
  private readonly abort = new AbortController()
  private lookX = 0
  private lookY = 0
  private zoomSteps = 0
  private enabled = false
  /** Esc を押している。離したことを受け取れなくても、次のキーかクリックで解ける */
  private escapeHeld = false
  /** Esc を離したら、マウスを固定する */
  private lockWaiting = false

  constructor (
    private readonly canvas: HTMLCanvasElement,
    private readonly onLockChanged: (locked: boolean) => void,
    /** キーボードかマウスのボタンが使われるたびに、割り当ての有無によらず呼ぶ */
    onUsed: () => void,
    /** メニューの操作に当たるキーが押されるたびに呼ぶ。使わない画面では false を返す */
    private readonly onMenu: (command: MenuCommand) => boolean
  ) {
    const { signal } = this.abort
    // メニューのボタンが反応するより先に知らせる
    window.addEventListener('keydown', (event) => {
      this.escapeHeld = event.code === 'Escape'
      onUsed()
    }, { signal, capture: true })
    window.addEventListener('pointerdown', () => {
      this.escapeHeld = false
      onUsed()
    }, { signal, capture: true })
    window.addEventListener('keydown', this.handleKeyDown, { signal })
    window.addEventListener('keyup', this.handleKeyUp, { signal })
    window.addEventListener('blur', () => this.clear(), { signal })
    document.addEventListener('mousemove', this.handleMouseMove, { signal })
    document.addEventListener('pointerlockchange', () => this.onLockChanged(this.locked), { signal })
    canvas.addEventListener('wheel', this.handleWheel, { signal, passive: false })
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal })
    canvas.addEventListener('mousedown', this.handleMouseDown, { signal })
    window.addEventListener('mouseup', (event) => {
      const action = MOUSE_BINDINGS[event.button]
      if (action) this.heldMouseActions.delete(action)
    }, { signal })
  }

  get locked (): boolean {
    return document.pointerLockElement === this.canvas
  }

  /**
   * まだ固定できないか、ブラウザが拒否した場合は false を返す。画面のクリックで再試行できる。
   * ブラウザは、固定中の Esc の押し続けや離したことでも固定を解く。画面を閉じた Esc でそうならないよう、離すまで待つ
   */
  async requestLock (): Promise<boolean> {
    this.lockWaiting = this.escapeHeld
    if (this.lockWaiting) return false
    try {
      await this.canvas.requestPointerLock()
      return true
    } catch {
      return false
    }
  }

  releaseLock (): void {
    this.lockWaiting = false
    if (this.locked) document.exitPointerLock()
  }

  getMove (): { x: number, y: number } {
    const x = Number(this.isHeld('moveRight')) - Number(this.isHeld('moveLeft'))
    const y = Number(this.isHeld('moveForward')) - Number(this.isHeld('moveBack'))
    const length = Math.max(1, Math.hypot(x, y))
    return { x: x / length, y: y / length }
  }

  isHeld (action: GameAction): boolean {
    return this.heldMouseActions.has(action) || KEY_BINDINGS[action].some((code) => this.heldCodes.has(code))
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

  dispose (): void {
    this.releaseLock()
    this.abort.abort()
    this.pressedHandlers.clear()
  }

  private clear (): void {
    this.heldCodes.clear()
    this.menuCodes.clear()
    this.heldMouseActions.clear()
    this.lookX = 0
    this.lookY = 0
    this.zoomSteps = 0
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const action = ACTION_BY_CODE.get(event.code)
    // 名前の入力中は、文字として打たれたキーを操作にしない
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return
    if (this.handleMenuKey(event)) return
    // macOS では Command 併用時に keyup が届かないため、ショートカットとして無視する
    if (!action || event.metaKey) return
    if (this.enabled) {
      event.preventDefault()
      this.heldCodes.add(event.code)
    }
    if (!event.repeat) this.pressedHandlers.forEach((handler) => handler(action))
  }

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.heldCodes.delete(event.code)
    // Space は離したときにもボタンを押す。開いたばかりの一覧で、続けて決定されるのを防ぐ
    if (this.menuCodes.delete(event.code)) event.preventDefault()
    if (event.code !== 'Escape') return
    this.escapeHeld = false
    if (this.lockWaiting && this.enabled) void this.requestLock()
    this.lockWaiting = false
  }

  /** メニューの操作として使ったら true を返す。押し続けたときは、移動だけを繰り返す */
  private handleMenuKey (event: KeyboardEvent): boolean {
    const command = KEY_MENU_BINDINGS[event.code]
    if (this.enabled || !command || event.metaKey || event.ctrlKey || event.altKey) return false
    const ignored = event.repeat && (command === 'confirm' || command === 'back')
    if (ignored ? !this.menuCodes.has(event.code) : !this.onMenu(command)) return false
    event.preventDefault()
    this.menuCodes.add(event.code)
    return true
  }

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (!this.enabled) return
    // 中ボタンの自動スクロールを防ぐ
    event.preventDefault()
    // 固定されていないときのクリックは視点操作の再開に使い、攻撃にはしない
    if (!this.locked) {
      void this.requestLock()
      return
    }
    const action = MOUSE_BINDINGS[event.button]
    if (!action) return
    this.heldMouseActions.add(action)
    this.pressedHandlers.forEach((handler) => handler(action))
  }

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (!this.enabled || !this.locked) return
    this.lookX += event.movementX
    this.lookY += event.movementY
  }

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!this.enabled) return
    event.preventDefault()
    // ホイールの1目盛り (約100) を1段階とし、トラックパッドの細かい値も連続的に扱う
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 100
    this.zoomSteps += Math.max(-1, Math.min(1, event.deltaY / unit))
  }
}
