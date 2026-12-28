import { GAMEPAD_LABELS } from '~~/data/input'

type GlyphShape = 'face' | 'bumper' | 'trigger' | 'system' | 'icon' | 'stick' | 'tilt' | 'cross'

/** 標準配置のボタン番号と、絵の形。View と Menu は、文字ではなく本体と同じ印で示す */
const PLAYSTATION: Readonly<Record<number, GlyphShape>> = {
  0: 'face', 1: 'face', 2: 'face', 3: 'face', 4: 'bumper', 5: 'bumper', 6: 'trigger', 7: 'trigger', 8: 'system', 9: 'system', 10: 'stick', 11: 'stick'
}
const XBOX: typeof PLAYSTATION = { ...PLAYSTATION, 8: 'icon', 9: 'icon' }

/** 「LS 押し込み」は、絵にするのは LS だけで、残りは文字のまま出す */
const shapesOf = (labels: readonly string[], shapes: typeof PLAYSTATION) =>
  Object.entries(shapes).map(([index, shape]) => [labels[Number(index)]!.split(' ')[0]!, shape] as const)

const GLYPHS = new Map<string, GlyphShape>([
  ['左スティック', 'tilt'], ['右スティック', 'tilt'], ['十字キー上下', 'cross'], ['十字キー左右', 'cross'],
  ...shapesOf(GAMEPAD_LABELS.playstation, PLAYSTATION), ...shapesOf(GAMEPAD_LABELS.xbox, XBOX)
])
/** SHARE の A や LB の B を取り出さないよう、長い名前から探す */
const PATTERN = new RegExp(`(${[...GLYPHS.keys()].sort((a, b) => b.length - a.length).join('|')})`)

export const glyphShape = (label: string): GlyphShape | undefined => GLYPHS.get(label)

/** 「R1 / L3」のような案内を、絵で示すボタンと、文字のまま出す部分に分ける */
export function splitGlyphs (text: string): { text: string, glyph: boolean }[] {
  return text.split(PATTERN).filter(Boolean).map((part) => ({ text: part, glyph: GLYPHS.has(part) }))
}

/** 名前の文字の代わりに描く形。24 四方の中に置く。base は台座、line は線、solid は塗り */
interface Drawing { base?: string, line?: string, solid?: string }

const STICK = 'M12 4.6a7.4 7.4 0 1 1 0 14.8a7.4 7.4 0 1 1 0-14.8z'
const TILTS = 'M12 0l2.6 3.2H9.4zM12 24l2.6-3.2H9.4zM0 12l3.2-2.6v5.2zM24 12l-3.2-2.6v5.2z'
const CROSS = 'M8.5 1.5h7v7h7v7h-7v7h-7v-7h-7v-7h7z'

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
  十字キー左右: { base: CROSS, solid: 'M3 12l3.6-2.4v4.8zM21 12l-3.6-2.4v4.8z' }
}
