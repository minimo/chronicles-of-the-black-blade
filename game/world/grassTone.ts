import { Color } from 'three'
import { smoothstep, valueNoise } from '../core/math'

const GREEN = new Color(0x7f8a58)
const DRY = new Color(0x9f8c60)

/** 場所による草の色。草と、草の届かない遠くの地面の両方に使う */
export function grassToneAt (x: number, z: number, out: Color): Color {
  return out.copy(GREEN).lerp(DRY, smoothstep(0.35, 0.85, valueNoise(x * 0.11 + 20, z * 0.11 + 20)))
}
