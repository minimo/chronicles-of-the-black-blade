import { AUDIO } from '../../data/audio'
import { BALANCE } from '../../data/balance'
import { CAMERA } from '../../data/camera'
import { PLAYER_COMBAT } from '../../data/combat'
import { ROOM } from '../../data/dwellings'
import { CLOCK } from '../../data/daylight'
import { EFFECTS } from '../../data/effects'
import { ITEMS, USABLE_KINDS, type ItemId } from '../../data/items'
import { DROPS } from '../../data/loot'
import { INTERACTION } from '../../data/places'
import type { QuestId } from '../../data/quests'
import { RENDERING } from '../../data/rendering'
import { REST, type RestChoice } from '../../data/rest'
import { SIMULATION } from '../../data/simulation'
import { AdventurerView } from '../entities/AdventurerView'
import type { CharacterView } from '../entities/CharacterView'
import type { Enemy } from '../entities/Enemy'
import type { Footing } from '../entities/Footing'
import { EnemyViews } from '../entities/EnemyViews'
import { LivestockViews } from '../entities/LivestockViews'
import { VillagerViews } from '../entities/VillagerViews'
import { CombinedInput } from '../input/CombinedInput'
import { GamepadInput } from '../input/GamepadInput'
import type { InputSource } from '../input/InputSource'
import { KeyboardMouseInput } from '../input/KeyboardMouseInput'
import { assetRoot, disposeAssets, loadAssets, type GameAssets } from '../rendering/AssetLibrary'
import { CombatEffects } from '../rendering/CombatEffects'
import { SceneRenderer } from '../rendering/SceneRenderer'
import type { CombatEvent } from '../systems/combatEvents'
import { Campfire, Conversation, Epilogue, type Dialogue } from '../systems/conversation'
import type { Leaning } from '../systems/CosmicBalance'
import { FollowCamera } from '../systems/FollowCamera'
import type { Piece } from '../systems/gear'
import type { Inventory } from '../systems/Inventory'
import { rumbleFor } from '../systems/rumble'
import { DEFAULT_NAME, toHeroName, withEquipment, type SaveSlot } from '../systems/saveData'
import { SoundSystem, type Footfall } from '../systems/SoundSystem'
import type { GameAction, GameEvents, GameSettings, GameState, InputDevice, JournalPage, MenuCommand, Reward, Vec3 } from '../types'
import { DropsView } from '../world/DropsView'
import { paintMap } from '../world/mapImage'
import { roomAt } from '../world/worldLayout'
import { WorldView } from '../world/WorldView'
import { EventEmitter } from './EventEmitter'
import { FixedStepLoop } from './FixedStepLoop'
import { damp, wrapAngle } from './math'
import { SaveStore } from './SaveStore'
import { Simulation } from './Simulation'
import { dayNotices, describeJournal, describePlay, describeSaves, LEANING_NOTICES, noticesFor, progressNotice, questCounts, rewardFor } from './snapshots'

/** 読み込みの進み具合のうち、ファイルの取得が占める割合。残りは描画の準備 */
const DOWNLOAD_SHARE = 0.5
/** 手帳の頁の並び */
const JOURNAL_PAGES: readonly JournalPage[] = ['items', 'status', 'quests', 'map']
/** 敵が主人公に気付かず、時刻も進まない画面 */
const HIDDEN_STATES: readonly GameState[] = ['title', 'prologue', 'talking', 'resting']
/** 進行をすべて止める画面 */
const STOPPED_STATES: readonly GameState[] = ['paused', 'journal', 'examining']
/** 操作中はポーズに使うキーで、閉じる画面。手帳は、手帳の中のキーの扱いに任せる */
const ESCAPABLE_STATES: readonly GameState[] = ['talking', 'prologue', 'examining']

export interface EngineOptions {
  /** 素材を置いた公開フォルダの URL */
  baseUrl: string
  /** 読み込みの進み具合 (0 から 1) */
  onProgress: (ratio: number) => void
}

/** 音を鳴らせない状態がこれだけ続いたら知らせる (秒) */
const SILENCE_NOTICE_AFTER = 1

/** 進行、描画、入力、音をつなぎ、更新順序とゲーム状態を管理する */
export class GameEngine {
  readonly events = new EventEmitter<GameEvents>()

  private readonly keyboard: KeyboardMouseInput
  private readonly gamepad: GamepadInput
  private readonly input: InputSource
  private readonly abort = new AbortController()
  private readonly renderer: SceneRenderer
  private readonly world: WorldView
  private readonly playerView: CharacterView
  private readonly enemyViews: EnemyViews
  private readonly villagerViews: VillagerViews
  private readonly livestockViews: LivestockViews
  private readonly dropsView: DropsView
  private readonly effects = new CombatEffects()
  private readonly sound: SoundSystem
  private readonly camera: FollowCamera
  private readonly loop = new FixedStepLoop(SIMULATION.fixedStep, SIMULATION.maxFrameTime)
  private readonly store = new SaveStore()

  private state: GameState = 'title'
  private device: InputDevice = 'keyboardMouse'
  private settings: GameSettings
  private name = DEFAULT_NAME
  private dialogue: Dialogue | null = null
  /** 焚き火のそばで過ごす先の時刻と、画面を暗くし始めてからの時間 (秒)。passed は、時刻を進め終えたか */
  private rest: { choice: RestChoice, time: number, passed: boolean } | null = null
  private journalPage: JournalPage = 'items'
  /** 初めて手に入れ、まだ詳細を見せていない物。at は見せる時刻で、主人公に吸い込まれ終わるか、宝箱の蓋が開くときにする */
  private finds: { id: ItemId, at: number }[] = []
  /** 詳細を閉じてから、画面の中央に出す報酬。先に出すと、詳細に隠れる */
  private heldReward: Reward | null = null
  /** 詳細を出した時刻 (ミリ秒) */
  private examinedAt = 0
  private mapImage: HTMLCanvasElement | null = null
  /** 景色に映している均衡。実際の値を少し遅れて追う */
  private shownBalance = 0
  /** 画面と音が、屋内のものに変わった割合 */
  private indoors = 0
  /** 最後に知らせた、均衡の傾きと依頼の進み具合 */
  private leaning: Leaning = 'even'
  /** 日暮れと夜明けを最後に確かめた時刻 */
  private noticedHour: number = CLOCK.start
  private questCounts = new Map<QuestId, number>()
  private target: Enemy | null = null
  private shake = 0
  private defeatedFor = 0
  private silentFor = 0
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
      Simulation.create((event) => receive(event)), loadAssets(options.baseUrl, (ratio) => options.onProgress(ratio * DOWNLOAD_SHARE))
    ])
    const engine = new GameEngine(canvas, simulation, assets, settings, assetRoot(options.baseUrl))
    receive = engine.handleCombatEvent
    await engine.renderer.prepare(engine.enemyViews.object, (ratio) => options.onProgress(DOWNLOAD_SHARE + ratio * (1 - DOWNLOAD_SHARE)))
    engine.start()
    return engine
  }

  private constructor (
    canvas: HTMLCanvasElement, private readonly simulation: Simulation, private readonly assets: GameAssets, settings: GameSettings,
    root: string
  ) {
    this.settings = { ...settings }
    this.sound = new SoundSystem(assets.sounds, root, simulation.county.halls)
    this.sound.setVolumes(settings)
    const { terrain, layout, physics, enemies, villagers, livestock, doors, player } = simulation
    simulation.host = { converse: (dialogue) => this.converse(dialogue), save: () => this.save() }

    this.renderer = new SceneRenderer(canvas, assets, settings.quality)
    this.world = new WorldView(terrain, layout, assets, doors, this.renderer.multiDraw)
    this.world.setPlantDensity(RENDERING.quality[settings.quality].plants)
    const footing: Footing = { groundHeight: (x, z, fromY) => physics.groundHeight(x, z, fromY), onStep: this.handleFootfall }
    this.playerView = new AdventurerView(assets.heroMotions, assets, footing)
    this.enemyViews = new EnemyViews(enemies, assets, footing)
    this.villagerViews = new VillagerViews(villagers, assets, this.world.materials, layout.wells, footing, (work, position) => this.sound.work(work, position))
    this.livestockViews = new LivestockViews(livestock, assets, footing)
    this.dropsView = new DropsView(assets, footing.groundHeight)
    this.renderer.scene.add(
      this.world.object, this.playerView.object, this.enemyViews.object, this.villagerViews.object, this.livestockViews.object,
      this.dropsView.object, this.effects.object
    )

    this.camera = new FollowCamera(physics, (x, z) => terrain.heightAt(x, z))
    this.camera.snapTo(player.body.position, simulation.county.spawn.yaw)

    this.keyboard = new KeyboardMouseInput(canvas, (locked) => {
      // Esc によるマウス固定の解除は keydown が届かないため、ここで停止する
      if (!locked) this.pause()
      // 会話を閉じてすぐポーズすると、操作再開時に頼んだ固定がメニュー表示後に届くことがある
      else if (this.state !== 'playing' && this.state !== 'resting') this.keyboard.releaseLock()
    }, () => {
      this.setDevice('keyboardMouse')
      // コントローラーの操作では音の再生を許可しないブラウザがあるため、ここでも試みる
      if (this.state === 'playing') this.sound.unlock()
    }, (command) => this.handleMenuKey(command))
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

  /** 続きから始められる記録を知らせる。画面をつないだ後に呼ぶ */
  announceSaves (): void {
    this.events.emit('savesChanged', describeSaves(this.store))
  }

  /** 新しい旅を始め、まず序文を見せる。同じ番号の前の記録は、始めた時点の内容に置き換わる。ユーザー操作の中で呼ぶ */
  startNew (name: string, slot: SaveSlot = this.store.current): void {
    this.store.select(slot)
    this.name = toHeroName(name)
    this.reset()
    this.save(false)
    this.sound.unlock()
    this.setState('prologue')
  }

  /** 記録から再開する。番号を省くと、最後に遊んだ旅を続ける。ユーザー操作の中で呼ぶ */
  continueSaved (slot: SaveSlot = this.store.current): void {
    this.store.select(slot)
    const data = this.store.load()
    if (!data) return this.startNew(this.name)
    this.name = data.name
    this.simulation.load(data)
    this.settle(data.yaw)
    this.enter()
  }

  /** 序文、ポーズ、会話、手帳、初めて手に入れた物の詳細から操作に戻る。ユーザー操作の中で呼ぶ */
  play (): void {
    if (this.state === 'examining' && !this.finishExamining()) return
    if (this.state !== 'title' && this.state !== 'defeated' && this.state !== 'resting') this.enter()
  }

  private enter (): void {
    if (this.state === 'playing') return
    this.sound.unlock()
    this.setState('playing')
    this.lockPointer()
  }

  private lockPointer (): void {
    if (this.device === 'keyboardMouse' && !this.keyboard.locked) void this.keyboard.requestLock()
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

  // ---- 会話 ----

  private converse (dialogue: Dialogue): void {
    this.dialogue = dialogue
    // マウスの固定を解くとポーズになるため、先に状態を移す
    this.setState('talking')
    this.keyboard.releaseLock()
    this.showDialogue()
  }

  private showDialogue (): void {
    const { dialogue, simulation } = this
    this.events.emit('dialogueChanged', dialogue && { ...dialogue.view, gold: simulation.adventure.inventory.gold })
  }

  /** 会話の項目を選ぶ */
  choose (index: number): void {
    if (!this.dialogue) return
    if (this.dialogue.choose(index)) this.showDialogue()
    else this.leaveDialogue()
  }

  buy (id: ItemId): void {
    this.deal((talk) => talk.buy(id))
  }

  /** 売る物を選ぶ。売るかどうかは、会話の項目で決める */
  offerSale (piece: Piece): void {
    this.deal((talk) => talk.offerSale(piece))
  }

  setSaleAmount (amount: number): void {
    this.deal((talk) => talk.setSaleAmount(amount))
  }

  /** 鍛える画面の、row 番目の武具を選ぶ。鍛えるかどうかは、会話の項目で決める */
  offerForge (row: number): void {
    this.deal((talk) => talk.offerForge(row))
  }

  /** 店や鍛冶の画面での操作。何かが変われば、画面へ伝える */
  private deal (act: (talk: Conversation) => boolean): void {
    if (this.dialogue instanceof Conversation && act(this.dialogue)) this.showDialogue()
  }

  setSpeaking (active: boolean): void {
    this.villagerViews.speaking = active && this.dialogue instanceof Conversation
  }

  /** 会話を終える。村での用事は、その場で記録しておく */
  leaveDialogue (): void {
    const { dialogue } = this
    if (!dialogue) return
    const talk = dialogue instanceof Conversation ? dialogue : null
    this.setSpeaking(false)
    this.dialogue = null
    this.simulation.endDialogue()
    if (talk) this.save(false)
    if (talk?.concluded) return this.converse(new Epilogue(this.name, this.simulation.adventure.balance.leaning))
    this.showDialogue()
    if (dialogue instanceof Campfire && dialogue.choice) this.startRest(dialogue.choice)
    else this.enter()
  }

  // ---- 焚き火 ----

  private startRest (choice: RestChoice): void {
    this.rest = { choice, time: 0, passed: false }
    this.setState('resting')
    // マウスの固定は操作の直後にしか許されないことがあるため、明るくなるのを待たずに求める
    this.lockPointer()
  }

  /** 画面が真っ暗な間の中ほどで時刻を進め、操作に戻る */
  private updateRest (dt: number): void {
    const { rest } = this
    if (!rest) return
    rest.time += dt
    if (!rest.passed && rest.time >= REST.fade + REST.dark / 2) {
      rest.passed = true
      this.passTime(rest.choice)
    }
    if (rest.time < REST.fade + REST.dark) return
    this.rest = null
    this.enter()
  }

  private passTime ({ name, hour }: RestChoice): void {
    this.simulation.restUntil(hour)
    this.target = null
    // 過ごしている間の日暮れと夜明けは、後からまとめて知らせない
    this.noticedHour = this.simulation.clock.hour
    this.events.emit('noticed', { tone: 'time', text: `${name}になった` })
    this.save()
  }

  // ---- 手帳 ----

  openJournal (page: JournalPage): void {
    if (this.state !== 'playing' && this.state !== 'journal') return
    if (!this.simulation.player.alive) return
    this.journalPage = page
    this.showJournal()
    if (this.state === 'journal') return
    this.setState('journal')
    this.keyboard.releaseLock()
  }

  equip (piece: Piece): void {
    this.changeGear((inventory) => inventory.equip(piece))
  }

  unequip (piece: Piece): void {
    this.changeGear((inventory) => inventory.unequip(piece))
  }

  /** 道具を使う。飲む間の隙を省けないよう、手帳を閉じ、ふだんと同じ動作で飲む。ユーザー操作の中で呼ぶ */
  use (id: ItemId): void {
    if (this.state !== 'journal' || !USABLE_KINDS.includes(ITEMS[id].kind)) return
    this.play()
    this.simulation.player.press('potion', PLAYER_COMBAT.potion.patience)
  }

  discard (piece: Piece): void {
    if (this.state === 'journal' && this.simulation.adventure.discard(piece)) this.showJournal()
  }

  private changeGear (change: (inventory: Inventory) => boolean): void {
    const { inventory } = this.simulation.adventure
    if (this.state !== 'journal' || !change(inventory)) return
    this.playerView.wear(inventory.outfit)
    this.handleCombatEvent({ type: 'equip', position: this.simulation.player.body.position })
    // 倒れて記録から再開しても、選んだ装備のままにする
    const data = this.store.load()
    if (data) this.store.save(withEquipment(data, inventory.equipment))
    this.showJournal()
  }

  /** 手帳の地図を描く。地形は変わらないため、一度描いた絵を使い回す */
  drawMap (canvas: HTMLCanvasElement): void {
    if (!this.mapImage) {
      this.mapImage = document.createElement('canvas')
      paintMap(this.mapImage, this.simulation.terrain, this.simulation.layout)
    }
    canvas.width = this.mapImage.width
    canvas.height = this.mapImage.height
    canvas.getContext('2d')?.drawImage(this.mapImage, 0, 0)
  }

  private showJournal (): void {
    this.events.emit('journalChanged', describeJournal(this.simulation, this.name, this.journalPage))
  }

  private turnPage (step: number): void {
    const { length } = JOURNAL_PAGES
    this.openJournal(JOURNAL_PAGES[(JOURNAL_PAGES.indexOf(this.journalPage) + step + length) % length]!)
  }

  // ---- 初めて手に入れた物 ----

  private noteFind ({ id, source }: Extract<CombatEvent, { type: 'discover' }>): void {
    const delay = source === 'ground' ? DROPS.pull.duration : source === 'chest' ? INTERACTION.examine.lidDelay : 0
    this.finds.push({ id, at: this.worldTime + delay })
  }

  /** 見せる時刻になったら、詳細を見せて進行を止める。会話の間は待つ */
  private checkFinds (): void {
    const [next] = this.finds
    if (next && this.worldTime >= next.at && this.state === 'playing' && this.simulation.player.alive) this.examine()
  }

  private examine (): void {
    this.events.emit('itemFound', this.finds.shift()!.id)
    this.examinedAt = performance.now()
    if (this.state === 'examining') return
    this.setState('examining')
    this.keyboard.releaseLock()
  }

  /** 詳細を閉じてよければ true を返す。ほかにも初めての物が残っていれば、操作に戻らずに次を見せる */
  private finishExamining (): boolean {
    if (performance.now() - this.examinedAt < INTERACTION.examine.hold * 1000) return false
    if (this.finds.length > 0) {
      this.examine()
      return false
    }
    if (this.heldReward) this.events.emit('rewarded', this.heldReward)
    this.heldReward = null
    return true
  }

  // ---- 記録 ----

  private save (announce = true): void {
    const saved = this.store.save(this.simulation.save(this.name))
    this.announceSaves()
    if (!saved) this.events.emit('noticed', { tone: 'warning', text: 'ブラウザに記録を残せなかった', detail: 'この画面を閉じると、旅の記録は失われる' })
    else if (announce) this.events.emit('noticed', { tone: 'record', text: '旅を記録した', detail: '体力が戻った' })
  }

  updateSettings (settings: GameSettings): void {
    this.settings = { ...settings }
    this.sound.setVolumes(settings)
    this.renderer.setQuality(settings.quality)
    this.world.setPlantDensity(RENDERING.quality[settings.quality].plants)
  }

  dispose (): void {
    cancelAnimationFrame(this.frameRequest)
    this.abort.abort()
    this.events.clear()
    this.input.dispose()
    this.sound.dispose()
    this.effects.dispose()
    this.world.dispose()
    this.playerView.dispose()
    this.enemyViews.dispose()
    this.villagerViews.dispose()
    this.livestockViews.dispose()
    this.dropsView.dispose()
    disposeAssets(this.assets)
    this.renderer.dispose()
    this.simulation.dispose()
  }

  private reset (): void {
    this.simulation.reset()
    this.settle(this.simulation.county.spawn.yaw)
  }

  /** 進行を入れ替えた後、表示の側に残っている前の旅の状態を捨てる */
  private settle (yaw: number): void {
    const { adventure, clock, player } = this.simulation
    this.dialogue = null
    this.rest = null
    this.target = null
    this.defeatedFor = 0
    this.shownBalance = adventure.balance.value
    this.leaning = adventure.balance.leaning
    this.noticedHour = clock.hour
    this.indoors = roomAt(this.simulation.layout.rooms, player.body.position) ? 1 : 0
    this.questCounts = questCounts(this.simulation)
    this.dropsView.settle()
    this.finds = []
    this.heldReward = null
    this.loop.reset()
    this.camera.snapTo(player.body.position, yaw)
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

  /** 開始ボタンはどのメニューでも、開始、再開、やり直しとして働く。項目の選択と、手帳の中で1つ戻ることは UI に任せる */
  private handleMenu (command: MenuCommand): void {
    const { state } = this
    if (command === 'start' && (state === 'title' || state === 'defeated')) this.continueSaved()
    else if (command === 'start' || command === 'close' || (command === 'back' && state !== 'journal')) {
      if (state === 'title' || state === 'defeated') this.events.emit('menuCommand', command)
      else this.closeOverlay()
    } else if (state === 'journal' && command === 'previousTab') this.turnPage(-1)
    else if (state === 'journal' && command === 'nextTab') this.turnPage(1)
    else this.events.emit('menuCommand', command)
  }

  /** 序文、ポーズ、会話、手帳、初めて手に入れた物の詳細のうち、開いている画面を閉じる。会話で選択肢の先へ進んでいれば、1つ前へ戻るだけにする */
  closeOverlay (): void {
    if (this.dialogue instanceof Conversation && this.dialogue.back()) this.showDialogue()
    else if (this.dialogue) this.leaveDialogue()
    else this.play()
  }

  private handleAction (action: GameAction): void {
    if (action === 'toggleDebug') this.events.emit('debugToggled', undefined)
    else if (this.state === 'journal') this.handleJournalKey(action)
    else if (action === 'pause') ESCAPABLE_STATES.includes(this.state) ? this.closeOverlay() : this.pause()
    else if (this.state !== 'playing') return
    else if (action === 'inventory') this.openJournal('items')
    else if (action === 'map') this.openJournal('map')
    else if (action === 'target') this.toggleTarget()
    else this.simulation.press(action)
  }

  /** 手帳の中の移動、決定、1つ戻ることは、キーボードでもコントローラーと同じに扱う。ほかの画面では、キーを元の働きのまま使う */
  private handleMenuKey (command: MenuCommand): boolean {
    if (this.state !== 'journal') return false
    this.events.emit('menuCommand', command)
    return true
  }

  /** 手帳は、開いたキーで閉じ、別の頁のキーで頁をめくる */
  private handleJournalKey (action: GameAction): void {
    const page = action === 'inventory' ? 'items' : action === 'map' ? 'map' : null
    if (page === this.journalPage) this.closeOverlay()
    else if (page) this.openJournal(page)
  }

  private readonly handleCombatEvent = (event: CombatEvent): void => {
    this.effects.handle(event)
    this.dropsView.handle(event)
    this.sound.handle(event)
    this.rumble(event)
    noticesFor(event).forEach((notice) => this.events.emit('noticed', notice))
    if (event.type === 'discover') this.noteFind(event)
    const reward = rewardFor(event)
    if (reward && this.finds.length > 0) this.heldReward = reward
    else if (reward) this.events.emit('rewarded', reward)
    const { hit, heavyHit, guard, deflect, hurt, roar, stomp, range } = EFFECTS.shake
    if (event.type === 'hit') this.shake = Math.max(this.shake, event.heavy ? heavyHit : hit)
    if (event.type === 'guard') this.shake = Math.max(this.shake, guard)
    if (event.type === 'deflect') this.shake = Math.max(this.shake, deflect)
    if (event.type === 'hurt' || event.type === 'guardBreak') this.shake = hurt
    if (event.type === 'roar' || event.type === 'stomp') {
      // 地響きは、離れるほど弱く伝わる
      const { x, z } = this.simulation.player.body.position
      const near = Math.max(0, 1 - Math.hypot(event.position.x - x, event.position.z - z) / range)
      this.shake = Math.max(this.shake, near * (event.type === 'roar' ? roar : event.heavy ? stomp * 1.8 : stomp))
    }
  }

  private rumble (event: CombatEvent): void {
    if (this.device === 'keyboardMouse' || !this.settings.vibration || this.state === 'title') return
    const pulse = rumbleFor(event, this.simulation.player.body.position)
    if (pulse) this.gamepad.vibrate(pulse)
  }

  /** 足が地面に着いたら、足元の地面に合わせて音と土煙を出す */
  private readonly handleFootfall = (footfall: Footfall): void => {
    const ground = this.world.groundAt(footfall.position)
    const { armor } = this.simulation.adventure.inventory.outfit
    this.sound.step(footfall, ground, armor === null || armor === 'leatherArmor' ? 'leather' : 'mail')
    this.effects.step(footfall, ground)
    if (footfall.walker !== 'beast') return
    const { x, z } = this.simulation.player.body.position
    const near = Math.max(0, 1 - Math.hypot(footfall.position.x - x, footfall.position.z - z) / EFFECTS.shake.range)
    this.shake = Math.max(this.shake, near * EFFECTS.shake.beastStep * (0.4 + footfall.force * 0.6))
  }

  /** コントローラーの操作では音を許可しないブラウザがある。鳴らないまま遊び続けないよう、一度だけ知らせる */
  private noticeSilence (dt: number): void {
    if (this.silentFor > SILENCE_NOTICE_AFTER) return
    this.silentFor = this.state === 'playing' && this.sound.blocked ? this.silentFor + dt : 0
    if (this.silentFor > SILENCE_NOTICE_AFTER) {
      this.events.emit('noticed', { tone: 'warning', text: 'まだ音を鳴らせない', detail: '画面をクリックするかキーを押すと、鳴り始める' })
    }
  }

  /** 周りの様子を音に伝える */
  private updateSound (dt: number): void {
    const { player, enemies } = this.simulation
    const { position } = player.body
    const hunters = enemies.filter(({ alive, present, threatening, body }) => alive && present && threatening &&
      Math.hypot(body.position.x - position.x, body.position.z - position.z) < AUDIO.music.threat)
    this.sound.update(dt, {
      listener: position,
      yaw: this.camera.yaw,
      scene: this.state === 'title' ? 'title' : player.alive ? 'journey' : null,
      foes: hunters.length,
      boss: hunters.some(({ kind }) => kind === 'beast'),
      paused: STOPPED_STATES.includes(this.state),
      height: position.y,
      woods: this.world.woodsAt(position.x, position.z),
      indoors: this.indoors,
      roomEcho: roomAt(this.simulation.layout.rooms, position)?.echo ?? 0,
      fires: this.world.fireSounds
    })
  }

  // ---- 敵の選択 ----

  private toggleTarget (): void {
    this.target = this.target ? null : this.findVisibleTarget()
  }

  private findVisibleTarget (): Enemy | null {
    return this.findTarget(CAMERA.target.maxDistance, CAMERA.target.halfAngle)
  }

  /** 画面中央に近く、主人公にも近い敵を優先して選ぶ */
  private findTarget (maxDistance: number, halfAngle: number): Enemy | null {
    const { x, z } = this.simulation.player.body.position
    let best: Enemy | null = null
    let bestScore = Infinity
    for (const enemy of this.simulation.enemies) {
      if (!enemy.alive) continue
      const dx = enemy.body.position.x - x
      const dz = enemy.body.position.z - z
      const distance = Math.hypot(dx, dz)
      const angle = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.camera.yaw))
      if (distance > maxDistance || angle > halfAngle) continue
      const score = distance / maxDistance + angle / Math.PI
      if (score >= bestScore) continue
      best = enemy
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

    if (!STOPPED_STATES.includes(this.state)) {
      const look = this.input.consumeLook()
      // 敵を選択か注視している間は水平の旋回を自動に任せ、上下の操作だけを受け付ける
      this.camera.look(this.target || this.simulation.focus ? 0 : look.x, look.y, this.settings)
      this.camera.zoom(this.input.consumeZoom())
      this.updateRest(dt)
      this.alpha = this.loop.advance(elapsed, this.step)
      this.present(dt)
      this.checkDefeat(dt)
      this.checkFinds()
    }
    this.updateSound(dt)
    this.noticeSilence(dt)
    this.renderer.render(this.worldTime, elapsed, this.enemyViews.objectOf(this.simulation.focus))
    this.report(elapsed)
  }

  private readonly step = (dt: number): void => {
    this.simulation.step(dt, {
      ...this.input.getMove(),
      sprint: this.input.isHeld('sprint'),
      guard: this.input.isHeld('guard'),
      cameraYaw: this.camera.yaw
    }, HIDDEN_STATES.includes(this.state), this.state === 'talking')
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
    const { player, projectiles, bolts, drops, adventure } = this.simulation
    const pose = player.getPose(this.alpha)
    this.updateTarget()
    const targetPosition = this.target?.body.positionAt(this.alpha) ?? null
    if (this.simulation.focus) {
      // 回避では転がる方へ体が向くため、その間は追わない
      if (pose.action !== 'dodge') this.camera.follow(dt, pose.yaw, true)
    } else if (targetPosition) this.camera.track(dt, pose.position, targetPosition)
    else if (pose.climb) this.camera.follow(dt, pose.climb.ladder.yaw, false)
    else if (pose.action === 'guard' || pose.action === 'guardHit' || pose.action === 'deflect') this.camera.follow(dt, pose.yaw, false)
    const room = roomAt(this.simulation.layout.rooms, pose.position)
    const target = room ? 1 : 0
    this.indoors = Math.abs(target - this.indoors) < 0.01 ? target : damp(this.indoors, target, ROOM.easing, dt)
    this.renderer.setIndoors(this.indoors)
    // 刻文や結びを読んでいる間は寄らない
    this.camera.update(dt, pose.position, room !== null, this.dialogue instanceof Conversation)

    this.playerView.wear(adventure.inventory.outfit)
    this.playerView.update(dt, pose)
    this.playerView.object.visible = this.camera.distanceTo(pose.position) > CAMERA.hideCharacterDistance
    const talking = this.state === 'talking'
    this.enemyViews.update(dt, this.alpha, this.renderer.camera, pose.position, talking)
    this.villagerViews.update(dt, this.alpha, this.renderer.camera, pose.position, talking)
    this.livestockViews.update(talking ? 0 : dt, this.alpha, this.renderer.camera, pose.position)
    this.dropsView.update(this.worldTime, this.alpha, drops.active, pose.position)
    this.world.clearPlants(this.dropsView.clearings(drops.active, pose.position))

    this.shake *= Math.exp(-EFFECTS.shake.damping * dt)
    const { frequency } = EFFECTS.shake
    this.renderer.setCamera(
      this.camera.position,
      this.camera.yaw + Math.sin(this.worldTime * frequency) * this.shake,
      this.camera.pitch + Math.cos(this.worldTime * frequency * 1.3) * this.shake
    )
    const flying = {
      orbs: projectiles.active.map((orb) => orb.positionAt(this.alpha)), bolts: bolts.active.map((bolt) => bolt.positionAt(this.alpha))
    }
    this.renderer.setHour(this.simulation.clock.hour)
    this.showBalance(dt)
    const shadow = this.renderer.focusSun(pose.position)
    this.world.setDaylight(this.renderer.daylight)
    this.effects.update(dt, {
      player: pose,
      foes: this.simulation.enemies,
      ...flying,
      palm: this.playerView.palm,
      barrier: player.barrierTime,
      marker: this.target && targetPosition ? { ...targetPosition, y: targetPosition.y + this.target.markerHeight } : null,
      camera: this.renderer.camera,
      time: this.worldTime
    })
    const { camera } = this.renderer
    this.world.updateProgress(dt, camera.position, adventure, this.shownBalance)
    const hearth = this.world.updateDwellings(this.alpha, camera.position, room, this.indoors)
    this.world.update(this.worldTime, camera, pose.position, shadow, [...hearth, ...this.effects.lights(flying), ...this.villagerViews.lights()])
  }

  /** 均衡が傾いても景色を急に変えず、ゆっくり染める */
  private showBalance (dt: number): void {
    const { value } = this.simulation.adventure.balance
    this.shownBalance = Math.abs(value - this.shownBalance) < 0.05 ? value : damp(this.shownBalance, value, BALANCE.easing, dt)
    this.renderer.setBalance(this.shownBalance)
  }

  /** 均衡の傾き、時刻、依頼の進み具合が変わったら知らせる */
  private noticeProgress (): void {
    const { adventure: { balance: { leaning } }, clock: { hour } } = this.simulation
    dayNotices(this.noticedHour, hour).forEach((notice) => this.events.emit('noticed', notice))
    this.noticedHour = hour
    if (leaning !== this.leaning) this.events.emit('noticed', { tone: 'balance', text: LEANING_NOTICES[leaning] })
    this.leaning = leaning
    const counts = questCounts(this.simulation)
    for (const [id, count] of counts) {
      if (count > (this.questCounts.get(id) ?? count)) this.events.emit('noticed', progressNotice(id, count))
    }
    this.questCounts = counts
  }

  private report (elapsed: number): void {
    this.frames++
    this.sinceSnapshot += elapsed
    if (this.sinceSnapshot < SIMULATION.snapshotInterval) return
    this.fps = this.frames / this.sinceSnapshot
    this.frames = 0
    this.sinceSnapshot = 0
    this.noticeProgress()
    this.events.emit('snapshot', {
      ...describePlay(this.simulation),
      fps: this.fps,
      cameraDistance: this.camera.distanceTo(this.simulation.player.body.position),
      pointerLocked: this.keyboard.locked,
      targetLocked: this.target !== null,
      targetAvailable: this.findVisibleTarget() !== null
    })
  }
}
