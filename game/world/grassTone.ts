import { Color } from 'three'
import type { County } from '../../data/county'
import { smoothstep, valueNoise } from '../core/math'

const GREEN = new Color(0x7f8a58)
const DRY = new Color(0x9f8c60)
const PALE = new Color(0xd6cfae)
const VIOLET = new Color(0x5a3f66)

/** 場所による草の色。祭壇のそばでは、その力に染まる。草と、草の届かない遠くの地面の両方に使う */
export function grassToneAt ({ law, chaos }: County['altars'], x: number, z: number, out: Color): Color {
  out.copy(GREEN).lerp(DRY, smoothstep(0.35, 0.85, valueNoise(x * 0.11 + 20, z * 0.11 + 20)))
  const pale = law ? smoothstep(law.influence.outer, law.influence.inner, Math.hypot(x - law.x, z - law.z)) : 0
  const violet = chaos ? smoothstep(chaos.influence.outer, chaos.influence.inner, Math.hypot(x - chaos.x, z - chaos.z)) : 0
  if (pale > 0) out.lerp(PALE, pale * 0.8)
  if (violet > 0) out.lerp(VIOLET, violet * 0.85)
  return out
}
