import type { GameSettings } from '../types'

const KEY = 'chronicles-of-the-black-blade/settings'

export const DEFAULT_SETTINGS: GameSettings = { sensitivity: 1, invertY: false, volume: 0.7, music: 0.7, effects: 1, vibration: true, quality: 'high' }

/** 設定できる範囲。画面のつまみも同じ値を使う */
export const SETTING_RANGES = {
  sensitivity: { min: 0.3, max: 2.5, step: 0.1 },
  volume: { min: 0, max: 1, step: 0.05 },
  music: { min: 0, max: 1, step: 0.05 },
  effects: { min: 0, max: 1, step: 0.05 }
} as const

/** 保存された設定を、項目ごとに確かめて読む。壊れた項目や、後から増えた項目は既定の値にする */
export function parseSettings (value: unknown): GameSettings {
  const settings = { ...DEFAULT_SETTINGS }
  if (typeof value !== 'object' || value === null) return settings
  const stored = value as Record<string, unknown>
  for (const [key, { min, max }] of Object.entries(SETTING_RANGES) as [keyof typeof SETTING_RANGES, { min: number, max: number }][]) {
    const number = stored[key]
    if (typeof number === 'number' && number >= min && number <= max) settings[key] = number
  }
  for (const key of ['invertY', 'vibration'] as const) {
    const flag = stored[key]
    if (typeof flag === 'boolean') settings[key] = flag
  }
  if (stored.quality === 'high' || stored.quality === 'low') settings.quality = stored.quality
  return settings
}

/** 設定はブラウザに残し、次に開いたときも使う。保存できない環境では、その回の間だけ有効になる */
export function loadSettings (): GameSettings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings (settings: GameSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // 保存を禁じたブラウザでも、今の設定のまま遊び続けられる
  }
}
