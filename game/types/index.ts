import type { ItemId } from '../../data/items'
import type { SpellId } from '../../data/magic'
import type { PlaceName } from '../../data/places'
import type { QuestId } from '../../data/quests'
import type { DialogueView } from '../systems/conversation'
import type { Piece } from '../systems/gear'
import type { Equipment } from '../systems/Inventory'
import type { SaveSlot } from '../systems/saveData'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type Vec3Tuple = readonly [number, number, number]

export type GameAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'attack'
  | 'heavy'
  | 'guard'
  | 'dodge'
  | 'toggleWeapon'
  /** 納刀中は抜くだけで止め、構えていれば攻撃する */
  | 'drawOrAttack'
  /** 納めるだけで、納刀中は何もしない */
  | 'sheathe'
  /** 構えていれば納め、納刀中ならポーションを飲む */
  | 'sheatheOrPotion'
  /** 話せる相手や触れられる物があれば調べ、なければ回避する */
  | 'interactOrDodge'
  | 'potion'
  | 'cast'
  /** 魔術を番号で選ぶ。next と previous は順に切り替える */
  | 'spell1'
  | 'spell2'
  | 'spell3'
  | 'nextSpell'
  | 'previousSpell'
  | 'interact'
  /** 手帳を開く。所持品、依頼、地図の頁がある */
  | 'inventory'
  | 'map'
  | 'target'
  | 'pause'
  | 'toggleDebug'

/** 最後に操作した入力機器。画面に出すボタン名を切り替えるために使う */
export type InputDevice = 'keyboardMouse' | GamepadKind

export type GamepadKind = 'xbox' | 'playstation'

/** コントローラーによるメニューの操作 */
export type MenuCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'close' | 'start' | 'previousTab' | 'nextTab'

/** prologue は新しい旅の序文、talking は会話や刻文、resting は焚き火で過ごす間の暗転、journal は手帳を開いている間、examining は初めて手に入れた物の詳細を見ている間 */
export type GameState = 'title' | 'prologue' | 'playing' | 'talking' | 'resting' | 'journal' | 'examining' | 'paused' | 'defeated'

/** 手帳の頁 */
export type JournalPage = 'items' | 'status' | 'quests' | 'map'

export type GraphicsQuality = 'high' | 'low'

export interface GameSettings {
  sensitivity: number
  invertY: boolean
  /** 音量。0 から 1。volume は全体、残りは種類ごと */
  volume: number
  music: number
  effects: number
  /** コントローラーを震わせるか */
  vibration: boolean
  quality: GraphicsQuality
}

/** 魔力と、選べる魔術 */
export interface MagicSnapshot {
  mana: number
  maxMana: number
  spell: SpellId
  /** cooldown は、また唱えられるまでの残りの割合 */
  spells: { id: SpellId, cooldown: number, affordable: boolean }[]
  /** 障壁の残りの割合 */
  barrier: number
}

/** 操作中の画面に出す、進行の状態 */
export interface PlaySnapshot {
  /** 世界の時刻。0 以上 24 未満 */
  hour: number
  /** 画面に出す時刻 */
  time: string
  position: Vec3
  speed: number
  grounded: boolean
  health: number
  maxHealth: number
  stamina: number
  maxStamina: number
  exhausted: boolean
  /** 魔術を使えるようになるまでは null で、画面に出さない */
  magic: MagicSnapshot | null
  potions: number
  gold: number
  /** -100 (法) から 100 (混沌)。黒の剣を手に入れるまでは null で、画面に出さない */
  balance: number | null
  /** 手の届く物に対してできること。出ている間、interactOrDodge は回避にならない。荷物に入らない落とし物で、敵が迫っていて dodgeFirst なら、回避のまま */
  hint: { label: string, name: string, dodgeFirst: boolean } | null
  armed: boolean
  /** 剣と盾を身に着けているか */
  hasSword: boolean
  hasShield: boolean
  action: string
  kills: number
  /** 追跡中や攻撃中の敵がいるか */
  threatened: boolean
}

/** エンジンからUIへ一定間隔で渡す、読み取り専用の状態 */
export interface GameSnapshot extends PlaySnapshot {
  fps: number
  cameraDistance: number
  pointerLocked: boolean
  targetLocked: boolean
  /** カメラを向けられる敵が視界にいるか */
  targetAvailable: boolean
}

export interface JournalQuest {
  id: QuestId
  stage: 'active' | 'ready' | 'done'
  /** [今の数, 必要な数] */
  progress: [number, number]
}

/** 地図に付ける、依頼の印。ready は報告を待つ相手のいる所 */
export interface MapMark {
  x: number
  z: number
  label: string
  ready: boolean
}

/** 手帳の内容 */
export interface JournalView {
  page: JournalPage
  name: string
  /** 画面に出す時刻 */
  time: string
  health: number
  maxHealth: number
  stamina: number
  maxStamina: number
  /** 魔術を使えるようになるまでは null */
  mana: number | null
  maxMana: number
  attack: number
  defense: number
  gold: number
  /** 黒の剣を手に入れるまでは null */
  balance: number | null
  /** 荷物の枠を1つずつ。同じ武具も別の枠になるので、key で見分ける。piece は、鍛えた段階まで含めた見分け */
  items: { key: string, id: ItemId, piece: Piece, count: number, equipped: boolean }[]
  equipment: Equipment
  quests: JournalQuest[]
  /** 今いる郡の地図。extent は収める範囲の半分 (m) */
  chart: { county: string, extent: number, places: readonly PlaceName[] }
  position: { x: number, z: number }
  yaw: number
  marks: MapMark[]
}

/** 画面の端に短く出す知らせ */
export interface Notice {
  tone: 'quest' | 'balance' | 'record' | 'time' | 'warning'
  text: string
  detail?: string
}

/** 宝箱か依頼の礼で受け取った物。画面の中央に出す */
export interface Reward {
  title: string
  gold: number
  items: { id: ItemId, count: number }[]
}

/** 記録の概要 */
export interface SaveSummary {
  name: string
  gold: number
  /** 最も近い地名 */
  place: string
}

export interface SaveList {
  /** 遊んでいる旅の記録の番号。タイトルでは、最後に遊んだ物 */
  current: SaveSlot
  /** まだ記録のない番号は null */
  records: Record<SaveSlot, SaveSummary | null>
}

export type GameEvents = {
  stateChanged: GameState
  snapshot: GameSnapshot
  debugToggled: undefined
  deviceChanged: InputDevice
  menuCommand: MenuCommand
  dialogueChanged: DialogueView & { gold: number } | null
  journalChanged: JournalView
  /** 初めて手に入れた物の詳細を見せる */
  itemFound: ItemId
  noticed: Notice
  rewarded: Reward
  savesChanged: SaveList
}
