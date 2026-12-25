import { RENDERING } from './rendering'

/** 1日の進み方。昼はゆっくり、夜は早く過ぎる */
export const CLOCK = {
  /** 旅を始める時刻。日差しはこの時刻に data/rendering.ts の値と一致する */
  start: 15.5,
  sunrise: 5.5,
  sunset: 18.5,
  /** 暗いとみなす時刻の範囲。この間は nightHour の速さで進む */
  night: { from: 19, to: 5 },
  /** 1時間が過ぎるのにかかる時間 (秒) */
  dayHour: 110,
  nightHour: 50
} as const

/** 時刻の呼び名。from は始まりの時刻 */
export const PERIODS = [
  { from: 0, name: '夜更け' }, { from: 4.5, name: '夜明け前' }, { from: 5.5, name: '朝' }, { from: 10.5, name: '昼' }, { from: 14.5, name: '昼下がり' },
  { from: 17, name: '夕暮れ' }, { from: 19, name: '宵' }, { from: 22, name: '夜更け' }
] as const

/** 日暮れと夜明けの知らせ */
export const DAY_NOTICES = [
  { hour: 17.8, text: '日が傾いてきた', detail: '人々が家路につく' },
  { hour: 5.5, text: '夜が明けた', detail: '人々が起き出してくる' }
] as const

/** 時刻ごとの光。間の時刻は前後をなめらかにつなぐ */
export interface DaylightKey {
  hour: number
  /** 太陽か月の色と強さ */
  light: number
  intensity: number
  /** 空の写真に掛ける色と明るさ、星の濃さ */
  skyTint: number
  sky: number
  stars: number
  /** 空からの環境光の強さと、青みを足す光の強さ */
  ambient: number
  moonlit: number
  fog: number
  /** 光の来る方角の霧の色 */
  fogGlow: number
  /** 窓から漏れる灯り、暗い所の色の寄せ具合 */
  windows: number
  dim: number
}

const { sun, sky, fog } = RENDERING
const NIGHT = {
  light: 0xa9bfee, intensity: 5, skyTint: 0x6f8fd0, sky: 0.13, stars: 1, ambient: 0.5, moonlit: 1, fog: 0x1c2636, fogGlow: 0x34445f, windows: 0.45, dim: 1
} as const
/** 月と太陽が入れ替わる間は、霧の色に向きを付けない */
const TURNING = { ...NIGHT, fogGlow: NIGHT.fog, windows: 1.9 } as const

export const DAYLIGHT: readonly DaylightKey[] = [
  { hour: 3.4, ...NIGHT },
  { hour: 4.4, ...TURNING, windows: 0.6 },
  { hour: 5.5, light: 0xff9a66, intensity: 0, skyTint: 0xd8c4d8, sky: 0.42, stars: 0.1, ambient: 1.15, moonlit: 0.9, fog: 0x4c5464, fogGlow: 0x93705f, windows: 1.6, dim: 0.5 },
  { hour: 7, light: 0xffc49a, intensity: 10, skyTint: 0xf2ecf4, sky: 0.72, stars: 0, ambient: 1.18, moonlit: 0, fog: 0x68707e, fogGlow: 0xb89c88, windows: 0.9, dim: 0 },
  { hour: 10, light: 0xffeeda, intensity: 12.5, skyTint: 0xdfe8f6, sky: 0.92, stars: 0, ambient: 1.3, moonlit: 0, fog: 0x7a8592, fogGlow: 0xa8abad, windows: 0.5, dim: 0 },
  { hour: 13, light: 0xffeeda, intensity: 13, skyTint: 0xe2eaf6, sky: 0.94, stars: 0, ambient: 1.3, moonlit: 0, fog: 0x7a8592, fogGlow: 0xaaaaa8, windows: 0.5, dim: 0 },
  { hour: CLOCK.start, light: sun.color, intensity: sun.intensity, skyTint: 0xffffff, sky: sky.brightness, stars: 0, ambient: sky.lightIntensity, moonlit: 0, fog: fog.color, fogGlow: fog.sunColor, windows: 1, dim: 0 },
  { hour: 17.4, light: 0xff9f62, intensity: 9, skyTint: 0xffdccb, sky: 0.64, stars: 0, ambient: 1.15, moonlit: 0.2, fog: 0x5d6070, fogGlow: 0xc48f6c, windows: 1.4, dim: 0.1 },
  { hour: 18.5, light: 0xff7d47, intensity: 0, skyTint: 0xe8b8b0, sky: 0.42, stars: 0.1, ambient: 1.15, moonlit: 0.9, fog: 0x4b5062, fogGlow: 0x95614e, windows: 1.8, dim: 0.5 },
  { hour: 20, ...TURNING },
  { hour: 21.4, ...NIGHT, windows: 1.8 },
  { hour: 23.4, ...NIGHT }
]

export const SKY_PATH = {
  /** 太陽と月の通り道が、天頂から北へ傾く角度 (rad)。始まりの時刻に data/rendering.ts の太陽の向きを通る */
  tilt: Math.atan2(-sun.direction.z, sun.direction.y),
  /** 影が伸び過ぎないよう、日差しの向きだけは、これより低くしない (上向きの成分) */
  lowest: 0.17,
  /** 霧と空の光の向きが、太陽から月へ、月から太陽へ移る時刻 */
  handover: { dusk: 20, dawn: 4.4 },
  /** 月が見え始めてから、くっきり見えるまでの時間 */
  moonRise: 0.8,
  /** 空に描く月の明るさ */
  moon: 0.9,
  /** 月明かりの夜に足す、方向のない光 */
  moonlight: { color: 0x5570ab, intensity: 1.8 },
  /** 夜の暗い所の色と彩度の倍率、光の筋と、均衡の色の霧を弱める倍率 */
  nightTint: 0x9fb4e0,
  nightSaturation: 0.82,
  nightShafts: 0.25,
  nightHaze: 0.2
} as const
