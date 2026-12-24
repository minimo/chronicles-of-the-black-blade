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
  | 'potion'
  | 'target'
  | 'pause'
  | 'toggleDebug'

/** 最後に操作した入力機器。画面に出すボタン名を切り替えるために使う */
export type InputDevice = 'keyboardMouse' | GamepadKind

export type GamepadKind = 'xbox' | 'playstation'

/** コントローラーによるメニューの操作 */
export type MenuCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'start'

export type GameState = 'title' | 'playing' | 'paused' | 'defeated'

export type GraphicsQuality = 'high' | 'low'

export interface GameSettings {
  sensitivity: number
  invertY: boolean
  /** 0 から 1 */
  volume: number
  quality: GraphicsQuality
}

/** エンジンからUIへ一定間隔で渡す、読み取り専用の状態 */
export interface GameSnapshot {
  fps: number
  position: Vec3
  speed: number
  grounded: boolean
  cameraDistance: number
  pointerLocked: boolean
  health: number
  maxHealth: number
  stamina: number
  maxStamina: number
  exhausted: boolean
  potions: number
  armed: boolean
  action: string
  targetLocked: boolean
  /** カメラを向けられる敵が視界にいるか */
  targetAvailable: boolean
  kills: number
  /** 追跡中や攻撃中の敵がいるか */
  threatened: boolean
}

export type GameEvents = {
  stateChanged: GameState
  snapshot: GameSnapshot
  debugToggled: undefined
  deviceChanged: InputDevice
  menuCommand: MenuCommand
}
