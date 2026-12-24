import { GAMEPAD_BINDINGS, GAMEPAD_LABELS, GAMEPAD_MENU_BINDINGS, GAMEPAD_SHEATHED_BINDINGS } from '~~/data/input'
import type { GameAction, GamepadKind, MenuCommand } from '~~/game/types'

/** 割り当ての表からボタン名を引く。割り当てを変えても、画面の案内とずれない */
export function gamepadLabel (kind: GamepadKind, action: GameAction | MenuCommand): string {
  return findLabel(kind, GAMEPAD_BINDINGS, action) ?? findLabel(kind, GAMEPAD_MENU_BINDINGS, action) ?? ''
}

/** 納刀中に使えるボタンをすべて並べる */
export function sheathedLabel (kind: GamepadKind, action: GameAction): string {
  return [findLabel(kind, GAMEPAD_SHEATHED_BINDINGS, action), findLabel(kind, GAMEPAD_BINDINGS, action)]
    .filter(Boolean).join(' / ')
}

function findLabel (kind: GamepadKind, bindings: Readonly<Record<number, string>>, action: string): string | undefined {
  const binding = Object.entries(bindings).find(([, name]) => name === action)
  return binding && GAMEPAD_LABELS[kind][Number(binding[0])]
}
