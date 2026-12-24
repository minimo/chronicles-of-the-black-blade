import { KEY_BINDINGS, MOUSE_BINDINGS } from '../../data/input'
import type { GameAction } from '../types'
import type { InputSource } from './InputSource'

const ACTION_BY_CODE = new Map(
  (Object.keys(KEY_BINDINGS) as GameAction[]).flatMap(
    (action) => KEY_BINDINGS[action].map((code) => [code, action] as const)
  )
)

export class KeyboardMouseInput implements InputSource {
  private readonly heldCodes = new Set<string>()
  private readonly heldMouseActions = new Set<GameAction>()
  private readonly pressedHandlers = new Set<(action: GameAction) => void>()
  private readonly abort = new AbortController()
  private lookX = 0
  private lookY = 0
  private zoomSteps = 0
  private enabled = false

  constructor (
    private readonly canvas: HTMLCanvasElement,
    private readonly onLockChanged: (locked: boolean) => void,
    /** キーボードかマウスのボタンが使われるたびに、割り当ての有無によらず呼ぶ */
    onUsed: () => void
  ) {
    const { signal } = this.abort
    // メニューのボタンが反応するより先に知らせる
    window.addEventListener('keydown', onUsed, { signal, capture: true })
    window.addEventListener('pointerdown', onUsed, { signal, capture: true })
    window.addEventListener('keydown', this.handleKeyDown, { signal })
    window.addEventListener('keyup', (event) => this.heldCodes.delete(event.code), { signal })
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

  /** Esc の直後などブラウザが拒否した場合は false を返す。画面のクリックで再試行できる */
  async requestLock (): Promise<boolean> {
    try {
      await this.canvas.requestPointerLock()
      return true
    } catch {
      return false
    }
  }

  releaseLock (): void {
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
    this.heldMouseActions.clear()
    this.lookX = 0
    this.lookY = 0
    this.zoomSteps = 0
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const action = ACTION_BY_CODE.get(event.code)
    // 名前の入力中は、文字として打たれたキーを操作にしない
    if (event.target instanceof HTMLInputElement && event.target.type === 'text') return
    // macOS では Command 併用時に keyup が届かないため、ショートカットとして無視する
    if (!action || event.metaKey) return
    if (this.enabled) {
      event.preventDefault()
      this.heldCodes.add(event.code)
    }
    if (!event.repeat) this.pressedHandlers.forEach((handler) => handler(action))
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
