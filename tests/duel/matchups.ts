import { ENEMIES } from '../../data/counties/grauen/enemies'
import type { EnemyKind } from '../../data/world'
import type { Piece } from '../../game/systems/gear'
import type { Habits, Matchup } from './duelist'

/** 開けた草地で、横に並んだ敵と向かい合う */
export function meadow (kind: EnemyKind, count: number, habits: Habits): Matchup {
  const gap = 3.5
  return {
    foes: Array.from({ length: count }, (_, i) => ({ kind, x: (i - (count - 1) / 2) * gap, z: 21, yaw: Math.PI })),
    start: { x: 0, z: 12 }, habits
  }
}

const den = ENEMIES.find(({ kind }) => kind === 'beast')!

/** 青銅喰いのねぐらへ、開いた側から入る */
export function lair (habits: Habits, gear?: readonly Piece[]): Matchup {
  return { foes: [{ kind: 'beast', x: den.x, z: den.z, yaw: 0 }], start: { x: den.x, z: den.z + 16, yaw: Math.PI }, habits, gear }
}

/** 青銅喰いに挑む頃の稼ぎで買いそろえられる武具 */
export const SHOP_GEAR: readonly Piece[] = ['steelSword', 'wardenShield', 'mailArmor']
/** 青銅喰いに挑む前に、鍛えられるところまで鍛えた武具 */
export const FORGED_STARTING_GEAR: readonly Piece[] = ['ironSword+2', 'kiteShield+2', 'leatherArmor+2']
export const FORGED_SHOP_GEAR: readonly Piece[] = ['steelSword+2', 'wardenShield+2', 'mailArmor+2']

export const dodging = (heed: number): Habits => ({ heed, defence: 'dodge' })
export const deflecting = (heed: number): Habits => ({ heed, defence: 'deflect' })
