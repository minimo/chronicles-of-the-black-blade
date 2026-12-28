import { GAMEPAD_LABELS } from '~~/data/input'
import type { InputDevice } from '~~/game/types'

export type GlyphShape =
  | 'face' | 'bumper' | 'trigger' | 'system' | 'icon' | 'stick' | 'tilt' | 'cross'
  | 'key' | 'wasd' | 'mouse' | 'pointer'

/** 標準配置のボタン番号と、絵の形。View と Menu は、文字ではなく本体と同じ印で示す */
const PLAYSTATION: Readonly<Record<number, GlyphShape>> = {
  0: 'face', 1: 'face', 2: 'face', 3: 'face', 4: 'bumper', 5: 'bumper', 6: 'trigger', 7: 'trigger', 8: 'system', 9: 'system', 10: 'stick', 11: 'stick'
}
const XBOX: typeof PLAYSTATION = { ...PLAYSTATION, 8: 'icon', 9: 'icon' }

/** 「LS 押し込み」は、絵にするのは LS だけで、残りは文字のまま出す */
const shapesOf = (labels: readonly string[], shapes: typeof PLAYSTATION) =>
  Object.entries(shapes).map(([index, shape]) => [labels[Number(index)]!.split(' ')[0]!, shape] as const)

type Glyphs = ReadonlyMap<string, GlyphShape>
const GAMEPAD_GLYPHS: Glyphs = new Map([
  ['左スティック', 'tilt'], ['右スティック', 'tilt'], ['十字キー上下', 'cross'], ['十字キー左右', 'cross'],
  ...shapesOf(GAMEPAD_LABELS.playstation, PLAYSTATION), ...shapesOf(GAMEPAD_LABELS.xbox, XBOX)
])
const KEYBOARD_GLYPHS: Glyphs = new Map([
  ['W A S D', 'wasd'], ['マウス', 'pointer'], ['ホイール', 'mouse'],
  ['左クリック', 'mouse'], ['右クリック', 'mouse'], ['中クリック', 'mouse'], ['クリック', 'mouse'],
  ...['Shift', 'Ctrl', 'Esc', 'Space', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((key) => [key, 'key'] as const)
])

/** SHARE の A や Shift の S を取り出さないよう、長い名前から探す */
const patternOf = (glyphs: Glyphs) => new RegExp(`(${[...glyphs.keys()].sort((a, b) => b.length - a.length).join('|')})`)
const GAMEPAD = { glyphs: GAMEPAD_GLYPHS, pattern: patternOf(GAMEPAD_GLYPHS) }
const KEYBOARD = { glyphs: KEYBOARD_GLYPHS, pattern: patternOf(KEYBOARD_GLYPHS) }

/** 「R1 / L3」のような案内を、絵で示すボタンと、文字のまま出す部分に分ける。X のように、機器で絵の変わる名前がある */
export function splitGlyphs (text: string, device: InputDevice): { text: string, shape: GlyphShape | undefined }[] {
  const { glyphs, pattern } = device === 'keyboardMouse' ? KEYBOARD : GAMEPAD
  return text.split(pattern).filter(Boolean).map((part) => ({ text: part, shape: glyphs.get(part) }))
}

/** 名前の文字の代わりに描く形。24 四方の中に置く。base は台座、line は線、solid は塗り */
interface Drawing { base?: string, line?: string, solid?: string }

const STICK = 'M12 4.6a7.4 7.4 0 1 1 0 14.8a7.4 7.4 0 1 1 0-14.8z'
const TILTS = 'M12 0l2.6 3.2H9.4zM12 24l2.6-3.2H9.4zM0 12l3.2-2.6v5.2zM24 12l-3.2-2.6v5.2z'
const CROSS = 'M8.5 1.5h7v7h7v7h-7v7h-7v-7h-7v-7h7z'
/** 本体と、左右のボタンの境目。押す所だけを solid で塗る */
const MOUSE = 'M12 1.5a6.5 6.5 0 0 1 6.5 6.5v8a6.5 6.5 0 0 1-13 0V8A6.5 6.5 0 0 1 12 1.5zM5.5 10.5h13M12 1.5v9'
const LEFT_BUTTON = 'M11.2 2.6v7.1H6.4V8a5.6 5.6 0 0 1 4.8-5.4z'

export const GLYPH_DRAWINGS: Readonly<Record<string, Drawing>> = {
  '✕': { line: 'M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6' },
  '○': { line: 'M12 6.4a5.6 5.6 0 1 1 0 11.2a5.6 5.6 0 1 1 0-11.2z' },
  '□': { line: 'M7.2 7.2h9.6v9.6H7.2z' },
  '△': { line: 'M12 6l6 10.2H6z' },
  View: { line: 'M6.5 6.5h7.5v7.5H6.5zM10.5 14v3.5h7v-7H14' },
  Menu: { line: 'M6.5 8h11M6.5 12h11M6.5 16h11' },
  左スティック: { base: STICK, solid: TILTS, line: 'M10.2 8.6v6.8h4' },
  右スティック: { base: STICK, solid: TILTS, line: 'M10 15.4V8.6h2.3a2 2 0 0 1 0 4H10M12.2 12.6l2.2 2.8' },
  十字キー上下: { base: CROSS, solid: 'M12 3l2.4 3.6H9.6zM12 21l2.4-3.6H9.6z' },
  十字キー左右: { base: CROSS, solid: 'M3 12l3.6-2.4v4.8zM21 12l-3.6-2.4v4.8z' },
  クリック: { base: MOUSE, solid: LEFT_BUTTON },
  左クリック: { base: MOUSE, solid: LEFT_BUTTON },
  右クリック: { base: MOUSE, solid: 'M12.8 2.6v7.1h4.8V8a5.6 5.6 0 0 0-4.8-5.4z' },
  中クリック: { base: MOUSE, solid: 'M10 3.6h4v5.6h-4z' },
  ホイール: {
    base: 'M12 1.5a6.5 6.5 0 0 1 6.5 6.5v8a6.5 6.5 0 0 1-13 0V8A6.5 6.5 0 0 1 12 1.5z',
    solid: 'M12 3l2.4 3H9.6zM11 7h2v4h-2zM12 15l2.4-3H9.6z'
  },
  マウス: { base: 'M12 4.6a4.4 4.4 0 0 1 4.4 4.4v6a4.4 4.4 0 0 1-8.8 0V9A4.4 4.4 0 0 1 12 4.6zM7.6 10.6h8.8M12 4.6v6', solid: TILTS }
}
