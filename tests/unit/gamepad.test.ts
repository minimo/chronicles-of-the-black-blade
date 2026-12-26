import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GAMEPAD, GAMEPAD_BINDINGS, GAMEPAD_LABELS, GAMEPAD_SHEATHED_BINDINGS } from '../../data/input'
import { RUMBLE } from '../../data/rumble'
import { CombinedInput } from '../../game/input/CombinedInput'
import { detectGamepadKind, GamepadInput } from '../../game/input/GamepadInput'
import type { InputSource } from '../../game/input/InputSource'
import { rumbleFor } from '../../game/systems/rumble'
import type { GameAction, MenuCommand } from '../../game/types'

const DT = 1 / 60
const BUTTON = { cross: 0, circle: 1, triangle: 3, r1: 5, r2: 7, l3: 10 }
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'
const PS4 = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'

class FakePad {
  readonly axes = [0, 0, 0, 0]
  readonly buttons = Array.from({ length: 17 }, () => ({ value: 0 }))
  connected = true
  mapping = 'standard'

  constructor (readonly id = XBOX, readonly index = 0) {}

  set (index: number, value = 1): void {
    this.buttons[index]!.value = value
  }
}

let pads: FakePad[]
let pad: FakePad
let input: GamepadInput
let pressed: GameAction[]
let commands: MenuCommand[]
let readied: boolean
const onUsed = vi.fn()
const onLost = vi.fn()

function poll (seconds = DT): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) input.poll(DT)
}

function tap (index: number): void {
  pad.set(index)
  poll()
  pad.set(index, 0)
  poll()
}

beforeEach(() => {
  vi.clearAllMocks()
  pad = new FakePad()
  pads = [pad]
  pressed = []
  commands = []
  readied = false
  input = new GamepadInput(
    { onUsed, onLost, onMenu: (command) => commands.push(command), isReadied: () => readied },
    () => pads as unknown as Gamepad[]
  )
  input.onPressed((action) => pressed.push(action))
  input.setEnabled(true)
  poll()
})

describe('機種の判別', () => {
  it('ブラウザごとの書式から Xbox と PlayStation を見分ける', () => {
    const playstation = [
      PS4,
      // macOS の Chromium に Bluetooth でつないだ実機の値
      'DUALSHOCK 4 Wireless Controller (STANDARD GAMEPAD)',
      '054c-05c4-Wireless Controller',
      'DUALSHOCK 4 Wireless Controller Extended Gamepad'
    ]
    for (const id of playstation) {
      expect(detectGamepadKind(id)).toBe('playstation')
    }
    for (const id of [XBOX, '045e-02fd-Xbox Wireless Controller', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xinput']) {
      expect(detectGamepadKind(id)).toBe('xbox')
    }
  })

  it('割り当てたすべてのボタンに、両機種の表示名がある', () => {
    for (const index of [...Object.keys(GAMEPAD_BINDINGS), ...Object.keys(GAMEPAD_SHEATHED_BINDINGS)]) {
      expect(GAMEPAD_LABELS.xbox[Number(index)]).toBeTruthy()
      expect(GAMEPAD_LABELS.playstation[Number(index)]).toBeTruthy()
    }
  })
})

describe('スティック', () => {
  it('中央のずれでは動かず、上へ倒すと前へ進む', () => {
    pad.axes[0] = 0.1
    pad.axes[1] = -0.1
    poll()
    expect(Math.hypot(input.getMove().x, input.getMove().y)).toBe(0)
    pad.axes[0] = 0
    pad.axes[1] = -1
    poll()
    expect(input.getMove().x).toBeCloseTo(0)
    expect(input.getMove().y).toBeCloseTo(1)
  })

  it('倒し具合に応じて移動量が増え、斜めでも最大を超えない', () => {
    let previous = 0
    for (const tilt of [0.2, 0.4, 0.6, 0.8]) {
      pad.axes[0] = tilt
      poll()
      expect(input.getMove().x).toBeGreaterThan(previous)
      previous = input.getMove().x
    }
    pad.axes[0] = 1
    pad.axes[1] = 1
    poll()
    expect(Math.hypot(input.getMove().x, input.getMove().y)).toBeCloseTo(1)
  })

  it('視点の移動量は描画フレームレートによらず、読み出すと空になる', () => {
    pad.axes[2] = 1
    const turnFor = (fps: number) => {
      for (let i = 0; i < fps; i++) input.poll(1 / fps)
      return input.consumeLook().x
    }
    expect(turnFor(30)).toBeCloseTo(GAMEPAD.look.speed.x)
    expect(turnFor(144)).toBeCloseTo(GAMEPAD.look.speed.x)
    expect(input.consumeLook()).toEqual({ x: 0, y: 0 })
  })
})

describe('ボタン', () => {
  it('押した瞬間に1回だけ伝え、押している間は保持とみなす', () => {
    pad.set(BUTTON.circle)
    poll(0.5)
    expect(pressed).toEqual(['heavy'])
    pad.set(BUTTON.r2)
    poll()
    expect(input.isHeld('guard')).toBe(true)
    pad.set(BUTTON.r2, 0)
    poll()
    expect(input.isHeld('guard')).toBe(false)
  })

  it('引き金がしきい値の近くで揺れても、繰り返し発動しない', () => {
    for (const value of [0.2, 0.45, 0.35, 0.45, 0.3, 0.5]) {
      pad.set(BUTTON.r2, value)
      poll()
    }
    expect(pressed).toEqual(['guard'])
  })

  it('十字キーの上下でカメラの距離を変える', () => {
    pad.set(13)
    poll(0.5)
    expect(input.consumeZoom()).toBeCloseTo(GAMEPAD.zoomSpeed / 2)
    expect(input.consumeZoom()).toBe(0)
  })
})

describe('全力疾走の切り替え', () => {
  beforeEach(() => {
    pad.axes[1] = -1
    poll()
    tap(BUTTON.l3)
  })

  it('一度押すと走り続け、もう一度押すと戻る', () => {
    poll(2)
    expect(input.isHeld('sprint')).toBe(true)
    tap(BUTTON.l3)
    expect(input.isHeld('sprint')).toBe(false)
  })

  it('R1 は、納刀中なら L3 と同じ切り替え、構えていれば納刀になる', () => {
    tap(BUTTON.r1)
    expect(input.isHeld('sprint')).toBe(false)
    tap(BUTTON.r1)
    expect(input.isHeld('sprint')).toBe(true)
    tap(BUTTON.l3)
    pressed = []
    readied = true
    tap(BUTTON.r1)
    expect(pressed).toEqual(['sheathe'])
    expect(input.isHeld('sprint')).toBe(false)
  })

  it('向きを変えるときに中央を通っても切れず、立ち止まると切れる', () => {
    pad.axes[1] = 0
    poll(0.1)
    pad.axes[1] = 1
    poll()
    expect(input.isHeld('sprint')).toBe(true)
    pad.axes[1] = 0
    poll(GAMEPAD.sprint.releaseDelay + 0.05)
    pad.axes[1] = 1
    poll()
    expect(input.isHeld('sprint')).toBe(false)
  })

  it('回避では切れず、武器を使う操作で切れる', () => {
    tap(BUTTON.cross)
    expect(input.isHeld('sprint')).toBe(true)
    for (const button of [BUTTON.circle, BUTTON.triangle, BUTTON.r2]) {
      tap(button)
      expect(input.isHeld('sprint')).toBe(false)
      tap(BUTTON.l3)
      expect(input.isHeld('sprint')).toBe(true)
    }
  })
})

describe('メニューと操作の切り替え', () => {
  it('停止中はアクションの代わりにメニューの操作を伝える', () => {
    input.setEnabled(false)
    poll()
    for (const index of [0, 1, 8, 9, 12, 13, 14, 15]) tap(index)
    expect(commands).toEqual(['confirm', 'back', 'close', 'start', 'up', 'down', 'left', 'right'])
    expect(pressed).toEqual([])
    expect(input.getMove()).toEqual({ x: 0, y: 0 })
  })

  it('メニューを閉じたボタンは、離して押し直すまで行動にならない', () => {
    input.setEnabled(false)
    poll()
    pad.set(BUTTON.r2)
    pad.set(BUTTON.circle)
    poll()
    input.setEnabled(true)
    poll()
    expect(input.isHeld('guard')).toBe(false)
    expect(pressed).toEqual([])
    pad.set(BUTTON.r2, 0)
    pad.set(BUTTON.circle, 0)
    poll()
    tap(BUTTON.circle)
    pad.set(BUTTON.r2)
    poll()
    expect(pressed).toEqual(['heavy', 'guard'])
    expect(input.isHeld('guard')).toBe(true)
  })

  it('移動しながらメニューを開いても、スティックを戻すまで項目は動かない', () => {
    pad.axes[1] = -1
    poll()
    input.setEnabled(false)
    poll(1)
    expect(commands).toEqual([])
    pad.axes[1] = 0
    poll()
    pad.axes[1] = 1
    poll()
    expect(commands).toEqual(['down'])
  })

  it('メニューが開いた直後に押した十字キーを取りこぼさない', () => {
    input.setEnabled(false)
    tap(13)
    expect(commands).toEqual(['down'])
  })

  it('方向を入れ続けると、少し待ってから繰り返す', () => {
    input.setEnabled(false)
    poll()
    pad.set(15)
    poll(GAMEPAD.menu.repeatDelay - 0.05)
    expect(commands).toHaveLength(1)
    poll(0.5)
    expect(commands.length).toBeGreaterThan(4)
    expect(new Set(commands)).toEqual(new Set(['right']))
  })

  it('スティックを下に入れたまま斜めへずれても、値の変更にならない', () => {
    input.setEnabled(false)
    poll()
    pad.axes[1] = 0.8
    poll()
    pad.axes[0] = 0.9
    poll()
    expect(commands).toEqual(['down'])
  })
})

describe('接続', () => {
  it('接続を知らせる最初のボタンは持ち替えの合図だけに使う', () => {
    pads = []
    poll()
    onUsed.mockClear()
    pad = new FakePad(PS4)
    pads = [pad]
    pad.set(BUTTON.circle)
    poll(0.2)
    expect(onUsed).toHaveBeenCalledWith('playstation')
    expect(pressed).toEqual([])
    pad.set(BUTTON.circle, 0)
    poll()
    tap(BUTTON.circle)
    expect(pressed).toEqual(['heavy'])
  })

  it('切断すると一度だけ知らせ、入力を残さない', () => {
    pad.axes[1] = -1
    pad.set(BUTTON.r2)
    poll()
    pads = []
    poll(0.2)
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(input.getMove()).toEqual({ x: 0, y: 0 })
    expect(input.isHeld('guard')).toBe(false)
  })

  it('触れていない機器では持ち替えず、2台目に触れると切り替わる', () => {
    expect(onUsed).not.toHaveBeenCalled()
    const second = new FakePad(PS4, 1)
    pads = [pad, second]
    poll()
    expect(onUsed).not.toHaveBeenCalled()
    second.set(0)
    poll()
    expect(onUsed).toHaveBeenLastCalledWith('playstation')
    expect(onLost).not.toHaveBeenCalled()
  })

  it('配置を判別できない機器は使わない', () => {
    pad.mapping = ''
    poll()
    tap(BUTTON.circle)
    expect(pressed).toEqual([])
  })
})

describe('CombinedInput', () => {
  const source = (values: Partial<InputSource>): InputSource => ({
    getMove: () => ({ x: 0, y: 0 }),
    isHeld: () => false,
    consumeLook: () => ({ x: 0, y: 0 }),
    consumeZoom: () => 0,
    onPressed: () => () => {},
    setEnabled: () => {},
    dispose: () => {},
    ...values
  })

  it('移動は大きい方を使い、視点と距離は足し合わせる', () => {
    const combined = new CombinedInput([
      source({ getMove: () => ({ x: 0, y: 1 }), consumeLook: () => ({ x: 3, y: 1 }), consumeZoom: () => 1 }),
      source({ getMove: () => ({ x: 0.4, y: 0 }), consumeLook: () => ({ x: 2, y: -4 }), isHeld: (action) => action === 'guard' })
    ])
    expect(combined.getMove()).toEqual({ x: 0, y: 1 })
    expect(combined.consumeLook()).toEqual({ x: 5, y: -3 })
    expect(combined.consumeZoom()).toBe(1)
    expect(combined.isHeld('guard')).toBe(true)
    expect(combined.isHeld('sprint')).toBe(false)
  })
})

describe('振動', () => {
  it('強い震えの途中では弱い震えで上書きせず、仕組みのない機器では何もしない', () => {
    expect(() => input.vibrate(RUMBLE.hurt, 0)).not.toThrow()
    const playEffect = vi.fn(() => Promise.resolve('complete'))
    Object.assign(pad, { vibrationActuator: { playEffect } })
    input.vibrate(RUMBLE.hurt, 0)
    input.vibrate(RUMBLE.hit, 50)
    expect(playEffect).toHaveBeenCalledTimes(1)
    input.vibrate(RUMBLE.hit, RUMBLE.hurt.seconds * 1000 + 1)
    expect(playEffect).toHaveBeenCalledTimes(2)
  })

  it('地響きは離れるほど弱く、遠ければ震えない', () => {
    const here = { x: 0, y: 0, z: 0 }
    const stomp = (x: number) => rumbleFor({ type: 'stomp', position: { x, y: 0, z: 0 }, heavy: true }, here)
    expect(stomp(4)!.strong).toBeGreaterThan(stomp(18)!.strong)
    expect(stomp(RUMBLE.range)).toBeNull()
  })
})
