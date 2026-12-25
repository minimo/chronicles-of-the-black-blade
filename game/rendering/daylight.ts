import { Color, Vector3 } from 'three'
import { CLOCK, DAYLIGHT, SKY_PATH, type DaylightKey } from '../../data/daylight'
import { lerp, smoothstep } from '../core/math'
import { isWithin, wrapHour } from '../systems/Clock'

type Tone = 'light' | 'skyTint' | 'fog' | 'fogGlow'
type Level = Exclude<keyof DaylightKey, Tone | 'hour'>

/** ある時刻の光。色は線形の値で持つ */
export type Daylight = Record<Tone, Color> & Record<Level, number>

const TONES: readonly Tone[] = ['light', 'skyTint', 'fog', 'fogGlow']
const LEVELS: readonly Level[] = ['intensity', 'sky', 'stars', 'ambient', 'moonlit', 'windows', 'dim']
const scratch = new Color()

export const createDaylight = (): Daylight => ({
  light: new Color(), skyTint: new Color(), fog: new Color(), fogGlow: new Color(),
  intensity: 0, sky: 0, stars: 0, ambient: 0, moonlit: 0, windows: 0, dim: 0
})

/** 時刻の前後の値を混ぜて、out に書き込む */
export function daylightAt (hour: number, out: Daylight): Daylight {
  const next = DAYLIGHT.findIndex((key) => key.hour > hour)
  const to = DAYLIGHT[Math.max(0, next)]!
  const from = DAYLIGHT[(next <= 0 ? DAYLIGHT.length : next) - 1]!
  const t = wrapHour(hour - from.hour) / wrapHour(to.hour - from.hour)
  for (const tone of TONES) out[tone].set(from[tone]).lerp(scratch.set(to[tone]), t)
  for (const level of LEVELS) out[level] = lerp(from[level], to[level], t)
  return out
}

/** 東から昇り、北へ傾いた空を通って西へ沈む円の上の点。angle は昇ってからの角度 */
function onPath (angle: number, out: Vector3): Vector3 {
  const { tilt } = SKY_PATH
  return out.set(Math.cos(angle), Math.sin(angle) * Math.cos(tilt), -Math.sin(angle) * Math.sin(tilt))
}

const isDay = (hour: number) => isWithin(hour, CLOCK.sunrise, CLOCK.sunset)
/** 昼と夜の長さが違うため、それぞれの間に半周ずつ進める */
const swept = (hour: number, rise: number, set: number) => (wrapHour(hour - rise) / wrapHour(set - rise)) * Math.PI

/** 太陽の方向。夜の間は地平線の下を回る */
export function sunAt (hour: number, out: Vector3): Vector3 {
  const { sunrise, sunset } = CLOCK
  return onPath(isDay(hour) ? swept(hour, sunrise, sunset) : Math.PI + swept(hour, sunset, sunrise), out)
}

/** 影を落とす光の方向。昼は太陽、夜は月。影が伸び過ぎない高さに保つ */
export function lightAt (hour: number, out: Vector3): Vector3 {
  const { sunrise, sunset } = CLOCK
  onPath(isDay(hour) ? swept(hour, sunrise, sunset) : swept(hour, sunset, sunrise), out)
  const flat = Math.hypot(out.x, out.z)
  if (out.y >= SKY_PATH.lowest) return out
  const scale = Math.sqrt(1 - SKY_PATH.lowest ** 2) / flat
  return out.set(out.x * scale, SKY_PATH.lowest, out.z * scale)
}

/** 霧と空が明るむ方向と、月が見えている割合。日が沈んだ後もしばらくは、太陽の側が明るい */
export function glowAt (hour: number, out: Vector3): number {
  const { handover: { dusk, dawn }, moonRise } = SKY_PATH
  if (!isWithin(hour, dusk, dawn)) {
    sunAt(hour, out)
    return 0
  }
  onPath(swept(hour, CLOCK.sunset, CLOCK.sunrise), out)
  return smoothstep(0, moonRise, wrapHour(hour - dusk)) * smoothstep(0, moonRise, wrapHour(dawn - hour))
}
