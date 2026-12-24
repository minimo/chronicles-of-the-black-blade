import { GAMEPAD_BINDINGS, GAMEPAD_LABELS, GAMEPAD_MENU_BINDINGS } from '~~/data/input'
import type { GameAction, GamepadKind, MenuCommand } from '~~/game/types'

/** 割り当ての表からボタン名を引く。割り当てを変えても、画面の案内とずれない */
export function gamepadLabel (kind: GamepadKind, action: GameAction | MenuCommand): string {
  const binding = [...Object.entries(GAMEPAD_BINDINGS), ...Object.entries(GAMEPAD_MENU_BINDINGS)]
    .find(([, name]) => name === action)
  return binding ? GAMEPAD_LABELS[kind][Number(binding[0])] ?? '' : ''
}
