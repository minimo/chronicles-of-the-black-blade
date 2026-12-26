import type { GameAction, GamepadKind, MenuCommand } from '../game/types'

/** KeyboardEvent.code とアクションの対応 */
export const KEY_BINDINGS: Record<GameAction, readonly string[]> = {
  moveForward: ['KeyW'],
  moveBack: ['KeyS'],
  moveLeft: ['KeyA'],
  moveRight: ['KeyD'],
  // Windows / Linux では Ctrl+W がタブを閉じるため、C を代替キーとして用意する
  sprint: ['ControlLeft', 'ControlRight', 'KeyC'],
  attack: [],
  heavy: ['KeyQ'],
  guard: [],
  dodge: ['ShiftLeft', 'ShiftRight'],
  toggleWeapon: ['KeyX'],
  // 状況で働きが変わる操作は、ボタンの少ないコントローラーだけで使う
  drawOrAttack: [],
  sheathe: [],
  sheatheOrPotion: [],
  interactOrDodge: [],
  potion: ['KeyR'],
  cast: ['KeyF'],
  spell1: ['Digit1'],
  spell2: ['Digit2'],
  spell3: ['Digit3'],
  nextSpell: [],
  previousSpell: [],
  interact: ['KeyE'],
  inventory: ['KeyI'],
  map: ['KeyM'],
  target: [],
  pause: ['Escape'],
  toggleDebug: ['KeyL']
}

/** 手帳を開いている間の、KeyboardEvent.code とメニューの操作の対応 */
export const KEY_MENU_BINDINGS: Readonly<Partial<Record<string, MenuCommand>>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'confirm',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Escape: 'back'
}

/** MouseEvent.button とアクションの対応 */
export const MOUSE_BINDINGS: Readonly<Record<number, GameAction>> = {
  0: 'attack',
  1: 'target',
  2: 'guard'
}

/**
 * Gamepad API の標準配置 (mapping が standard) のボタン番号とアクションの対応。
 * Xbox と PlayStation で同じ位置のボタンは同じ番号になる
 */
export const GAMEPAD_BINDINGS: Readonly<Record<number, GameAction>> = {
  0: 'interactOrDodge',
  1: 'heavy',
  2: 'sheatheOrPotion',
  3: 'drawOrAttack',
  4: 'cast',
  5: 'sheathe',
  7: 'guard',
  8: 'inventory',
  9: 'pause',
  10: 'sprint',
  11: 'target',
  14: 'previousSpell',
  15: 'nextSpell'
}

/** 納刀中だけの対応。GAMEPAD_BINDINGS より優先する */
export const GAMEPAD_SHEATHED_BINDINGS: Readonly<Record<number, GameAction>> = {
  5: 'sprint'
}

export const GAMEPAD_MENU_BINDINGS: Readonly<Record<number, MenuCommand>> = {
  0: 'confirm',
  1: 'back',
  4: 'previousTab',
  5: 'nextTab',
  8: 'close',
  9: 'start'
}

/** 十字キー。メニューでは項目の移動、操作中は上下でカメラの距離を変え、左右で魔術を切り替える */
export const GAMEPAD_DIRECTIONS = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' } as const

/** 画面に表示するボタン名。並びはボタン番号の順 */
export const GAMEPAD_LABELS: Readonly<Record<GamepadKind, readonly string[]>> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS 押し込み', 'RS 押し込み', '十字キー上', '十字キー下', '十字キー左', '十字キー右'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'SHARE', 'OPTIONS', 'L3', 'R3', '方向キー上', '方向キー下', '方向キー左', '方向キー右']
}

export const GAMEPAD = {
  stick: {
    /** 中央の遊びと、最大とみなす倒し具合。経年で中央がずれた機器でも勝手に動かないようにする */
    deadzone: 0.16,
    saturation: 0.94,
    /** コントローラーに持ち替えたとみなす倒し具合 */
    wake: 0.5
  },
  /** 押したとみなす値と、離したとみなす値。引き金の途中で押下が細かく繰り返されるのを防ぐ */
  button: { press: 0.4, release: 0.25 },
  /**
   * スティックをわずかに倒したときの移動量。1 で走る。
   * 歩きの演技より遅いと立ち姿が混ざって足が滑るため、その速さを下回らない値にする
   */
  minMove: 0.36,
  look: {
    /** 倒し切ったときに1秒で進む量。マウスの移動量に換算した値で、1000 が 2.2rad にあたる */
    speed: { x: 1350, y: 850 },
    /** 大きいほど、浅く倒したときに細かく狙える */
    exponent: 1.8
  },
  /** 全力疾走は押すたびに切り替わる */
  sprint: {
    /** 構えたまま走ると納刀するため、武器を使う操作で走りをやめる */
    canceledBy: ['drawOrAttack', 'heavy', 'guard'] as readonly GameAction[],
    /** スティックを戻してから切れるまでの時間 (秒)。向きを変えるときに中央を通っても切れないようにする */
    releaseDelay: 0.2
  },
  /** 十字キーで1秒に進むカメラ距離の段階 */
  zoomSpeed: 6,
  menu: {
    /** スティックで項目を移すときに、倒した、戻したとみなす値 */
    press: 0.55,
    release: 0.35,
    /** 押し続けたときの、繰り返しが始まるまでの時間と間隔 (秒) */
    repeatDelay: 0.4,
    repeatInterval: 0.09
  }
} as const
