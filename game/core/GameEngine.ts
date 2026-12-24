import { CAMERA } from '../../data/camera'
import { PLAYER_COMBAT } from '../../data/combat'
import { EFFECTS } from '../../data/effects'
import { RENDERING } from '../../data/rendering'
import { SIMULATION } from '../../data/simulation'
import { TEST_FIELD } from '../../data/testField'
import { AdventurerView } from '../entities/AdventurerView'
import type { CharacterView } from '../entities/CharacterView'
import type { Hound } from '../entities/Hound'
import { HoundView } from '../entities/HoundView'
import { CombinedInput } from '../input/CombinedInput'
import { GamepadInput } from '../input/GamepadInput'
import type { InputSource } from '../input/InputSource'
import { KeyboardMouseInput } from '../input/KeyboardMouseInput'
import { disposeAssets, loadAssets, type GameAssets } from '../rendering/AssetLibrary'
import { CombatEffects } from '../rendering/CombatEffects'
import { SceneRenderer } from '../rendering/SceneRenderer'
import type { CombatEvent } from '../systems/combatEvents'
import { FollowCamera } from '../systems/FollowCamera'
import { SoundSystem } from '../systems/SoundSystem'
import type { GameAction, GameEvents, GameSettings, GameState, InputDevice, MenuCommand } from '../types'
import { FieldView } from '../world/FieldView'
import { EventEmitter } from './EventEmitter'
import { FixedStepLoop } from './FixedStepLoop'
import { wrapAngle } from './math'
import { Simulation } from './Simulation'

export interface EngineOptions {
  /** 素材を置いた公開フォルダの URL */
  baseUrl: string
  /** 読み込みの進み具合 (0 から 1) */
  onProgress: (ratio: number) => void
}

/** 進行、描画、入力、音をつなぎ、更新順序とゲーム状態を管理する */
export class GameEngine {
  readonly events = new EventEmitter<GameEvents>()

  private readonly keyboard: KeyboardMouseInput
  private readonly gamepad: GamepadInput
  private readonly input: InputSource
  private readonly abort = new AbortController()
  private readonly renderer: SceneRenderer
  private readonly field: FieldView
  private readonly playerView: CharacterView
  private readonly houndViews: HoundView[]
  private readonly effects = new CombatEffects()
  private readonly sound = new SoundSystem()
  private readonly camera: FollowCamera
  private readonly loop = new FixedStepLoop(SIMULATION.fixedStep, SIMULATION.maxFrameTime)

  private state: GameState = 'title'
  private device: InputDevice = 'keyboardMouse'
  private settings: GameSettings
  private target: Hound | null = null
  private shake = 0
  private defeatedFor = 0
  private frameRequest = 0
  private lastTime = 0
  private worldTime = 0
  private alpha = 0
  private frames = 0
  private sinceSnapshot = 0
  private fps = 0

  static async create (canvas: HTMLCanvasElement, settings: GameSettings, options: EngineOptions): Promise<GameEngine> {
    // 進行の生成は非同期のため、演出の受け口は後から差し込む
    let receive: (event: CombatEvent) => void = () => {}
    const [simulation, assets] = await Promise.all([
      Simulation.create((event) => receive(event)), loadAssets(options.baseUrl, options.onProgress)
    ])
    const engine = new GameEngine(canvas, simulation, assets, settings)
    receive = engine.handleCombatEvent
    await engine.renderer.prepare()
    engine.start()
    return engine
  }

  private constructor (
    canvas: HTMLCanvasElement, private readonly simulation: Simulation, private readonly assets: GameAssets, settings: GameSettings
  ) {
    this.settings = { ...settings }
    this.sound.setVolume(settings.volume)
    const { terrain, layout, physics, hounds, player } = simulation

    this.renderer = new SceneRenderer(canvas, assets, settings.quality)
    this.field = new FieldView(terrain, layout, assets)
    this.field.setPlantDensity(RENDERING.quality[settings.quality].plants)
    this.playerView = new AdventurerView(assets.heroMotions, assets)
    this.houndViews = hounds.map(() => new HoundView(assets.wolfMotions, assets.wolf))
    this.renderer.scene.add(
      this.field.object, this.playerView.object, ...this.houndViews.map((view) => view.object), this.effects.object
    )

    this.camera = new FollowCamera(physics, (x, z) => terrain.heightAt(x, z))
    this.camera.snapTo(player.body.position, TEST_FIELD.spawn.yaw)

    this.keyboard = new KeyboardMouseInput(canvas, (locked) => {
      // Esc によるマウス固定の解除は keydown が届かないため、ここで停止する
      if (!locked) this.pause()
    }, () => {
      this.setDevice('keyboardMouse')
      // コントローラーの操作では音の再生を許可しないブラウザがあるため、ここでも試みる
      if (this.state === 'playing') this.sound.unlock()
    })
    this.gamepad = new GamepadInput({
      onUsed: (kind) => this.setDevice(kind),
      onMenu: (command) => this.handleMenu(command),
      onLost: () => this.pauseGamepadPlay(),
      isReadied: () => this.simulation.player.readied
    })
    // コントローラーではマウスを固定しないため、別の画面へ移ったことを固定の解除では検知できない
    window.addEventListener('blur', () => this.pauseGamepadPlay(), { signal: this.abort.signal })
    this.input = new CombinedInput([this.keyboard, this.gamepad])
    this.input.onPressed((action) => this.handleAction(action))

    this.present(0)
  }

  private start (): void {
    this.lastTime = performance.now()
    this.frameRequest = requestAnimationFrame(this.frame)
  }

  /** タイトルまたはポーズから操作可能な状態へ移る。ユーザー操作の中で呼ぶ */
  play (): void {
    if (this.state === 'playing') return
    if (this.state === 'defeated') this.reset()
    this.sound.unlock()
    this.setState('playing')
    if (this.device === 'keyboardMouse') void this.keyboard.requestLock()
  }

  pause (): void {
    if (this.state !== 'playing' || !this.simulation.player.alive) return
    this.setState('paused')
    this.keyboard.releaseLock()
  }

  returnToTitle (): void {
    this.setState('title')
    this.keyboard.releaseLock()
    this.reset()
  }

  updateSettings (settings: GameSettings): void {
    this.settings = { ...settings }
    this.sound.setVolume(settings.volume)
    this.renderer.setQuality(settings.quality)
    this.field.setPlantDensity(RENDERING.quality[settings.quality].plants)
  }

  dispose (): void {
    cancelAnimationFrame(this.frameRequest)
    this.abort.abort()
    this.events.clear()
    this.input.dispose()
    this.sound.dispose()
    this.effects.dispose()
    this.field.dispose()
    this.playerView.dispose()
    this.houndViews.forEach((view) => view.dispose())
    disposeAssets(this.assets)
    this.renderer.dispose()
    this.simulation.dispose()
  }

  private reset (): void {
    this.simulation.reset()
    this.target = null
    this.defeatedFor = 0
    this.loop.reset()
    this.camera.snapTo(this.simulation.player.body.position, TEST_FIELD.spawn.yaw)
  }

  private setState (state: GameState): void {
    this.state = state
    this.input.setEnabled(state === 'playing')
    this.events.emit('stateChanged', state)
  }

  private setDevice (device: InputDevice): void {
    if (device === this.device) return
    this.device = device
    this.events.emit('deviceChanged', device)
  }

  /** 電池切れや切断、別の画面への移動で操作できなくなったときに止める */
  private pauseGamepadPlay (): void {
    if (this.device !== 'keyboardMouse') this.pause()
  }

  /** 開始ボタンはどのメニューでも、開始、再開、やり直しとして働く。項目の選択は UI に任せる */
  private handleMenu (command: MenuCommand): void {
    if (command === 'start' || (command === 'back' && this.state === 'paused')) this.play()
    else this.events.emit('menuCommand', command)
  }

  private handleAction (action: GameAction): void {
    if (action === 'toggleDebug') this.events.emit('debugToggled', undefined)
    else if (action === 'pause') this.pause()
    else if (this.state !== 'playing') return
    else if (action === 'target') this.toggleTarget()
    else this.simulation.press(action)
  }

  private readonly handleCombatEvent = (event: CombatEvent): void => {
    this.effects.handle(event)
    this.sound.handle(event)
    const { hit, heavyHit, guard, hurt } = EFFECTS.shake
    if (event.type === 'hit') this.shake = Math.max(this.shake, event.heavy ? heavyHit : hit)
    if (event.type === 'guard') this.shake = Math.max(this.shake, guard)
    if (event.type === 'hurt' || event.type === 'guardBreak') this.shake = hurt
  }

  // ---- 敵の選択 ----

  private toggleTarget (): void {
    this.target = this.target ? null : this.findVisibleTarget()
  }

  private findVisibleTarget (): Hound | null {
    return this.findTarget(CAMERA.target.maxDistance, CAMERA.target.halfAngle)
  }

  /** 画面中央に近く、主人公にも近い敵を優先して選ぶ */
  private findTarget (maxDistance: number, halfAngle: number): Hound | null {
    const { x, z } = this.simulation.player.body.position
    let best: Hound | null = null
    let bestScore = Infinity
    for (const hound of this.simulation.hounds) {
      if (!hound.alive) continue
      const dx = hound.body.position.x - x
      const dz = hound.body.position.z - z
      const distance = Math.hypot(dx, dz)
      const angle = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.camera.yaw))
      if (distance > maxDistance || angle > halfAngle) continue
      const score = distance / maxDistance + angle / Math.PI
      if (score >= bestScore) continue
      best = hound
      bestScore = score
    }
    return best
  }

  private updateTarget (): void {
    if (!this.target) return
    const { x, z } = this.simulation.player.body.position
    const { position } = this.target.body
    if (!this.target.alive) {
      // 倒したら、近くにいる次の敵へ移る
      this.target = this.findTarget(CAMERA.target.maxDistance / 2, Math.PI)
    } else if (Math.hypot(position.x - x, position.z - z) > CAMERA.target.releaseDistance) {
      this.target = null
    }
  }

  // ---- 毎フレームの更新 ----

  private readonly frame = (now: number): void => {
    this.frameRequest = requestAnimationFrame(this.frame)
    const elapsed = (now - this.lastTime) / 1000
    this.lastTime = now
    const dt = Math.min(Math.max(elapsed, 0), SIMULATION.maxFrameTime)
    // メニューの操作にも使うため、停止中も読み取る
    this.gamepad.poll(dt)

    if (this.state !== 'paused') {
      const look = this.input.consumeLook()
      // 選択中は水平の旋回を自動に任せ、上下の操作だけを受け付ける
      this.camera.look(this.target ? 0 : look.x, look.y, this.settings)
      this.camera.zoom(this.input.consumeZoom())
      this.alpha = this.loop.advance(elapsed, this.step)
      this.present(dt)
      this.checkDefeat(dt)
    }
    this.renderer.render(this.worldTime, elapsed)
    this.report(elapsed)
  }

  private readonly step = (dt: number): void => {
    this.simulation.step(dt, {
      ...this.input.getMove(),
      sprint: this.input.isHeld('sprint'),
      guard: this.input.isHeld('guard'),
      cameraYaw: this.camera.yaw
    }, this.state === 'title')
  }

  private checkDefeat (dt: number): void {
    if (this.state !== 'playing' || this.simulation.player.alive) return
    this.defeatedFor += dt
    if (this.defeatedFor < SIMULATION.defeatDelay) return
    this.setState('defeated')
    this.keyboard.releaseLock()
  }

  private present (dt: number): void {
    this.worldTime += dt
    const { player, hounds } = this.simulation
    const pose = player.getPose(this.alpha)
    this.updateTarget()
    const targetPosition = this.target?.body.positionAt(this.alpha) ?? null
    if (targetPosition) this.camera.track(dt, pose.position, targetPosition)
    this.camera.update(dt, pose.position)

    this.playerView.update(dt, pose)
    this.playerView.object.visible = this.camera.distanceTo(pose.position) > CAMERA.hideCharacterDistance
    hounds.forEach((hound, i) => this.houndViews[i]!.update(dt, hound.getPose(this.alpha)))
    this.field.update(this.worldTime, this.camera.position)
    this.sound.setListener(pose.position)

    this.shake *= Math.exp(-EFFECTS.shake.damping * dt)
    const { frequency } = EFFECTS.shake
    this.renderer.focusSun(pose.position)
    this.renderer.setCamera(
      this.camera.position,
      this.camera.yaw + Math.sin(this.worldTime * frequency) * this.shake,
      this.camera.pitch + Math.cos(this.worldTime * frequency * 1.3) * this.shake
    )
    this.effects.update(dt, pose, targetPosition, this.renderer.camera, this.worldTime)
  }

  private report (elapsed: number): void {
    this.frames++
    this.sinceSnapshot += elapsed
    if (this.sinceSnapshot < SIMULATION.snapshotInterval) return
    this.fps = this.frames / this.sinceSnapshot
    this.frames = 0
    this.sinceSnapshot = 0
    const { player, hounds, kills } = this.simulation
    const { position, speed, grounded } = player.body
    this.events.emit('snapshot', {
      fps: this.fps,
      position,
      speed,
      grounded,
      cameraDistance: this.camera.distanceTo(position),
      pointerLocked: this.keyboard.locked,
      health: player.health,
      maxHealth: PLAYER_COMBAT.maxHealth,
      stamina: player.stamina,
      maxStamina: PLAYER_COMBAT.maxStamina,
      exhausted: player.exhausted,
      potions: player.potions,
      armed: player.armed,
      action: player.action,
      targetLocked: this.target !== null,
      targetAvailable: this.findVisibleTarget() !== null,
      kills,
      threatened: hounds.some((hound) => hound.threatening)
    })
  }
}
