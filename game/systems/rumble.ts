import { RUMBLE, type Pulse } from '../../data/rumble'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'

/** 出来事に合うコントローラーの震え。手に伝わらない出来事なら null */
export function rumbleFor (event: CombatEvent, listener: Vec3): Pulse | null {
  switch (event.type) {
    case 'hit': return event.heavy ? RUMBLE.heavyHit : RUMBLE.hit
    case 'guard':
    case 'deflect':
    case 'guardBreak':
    case 'hurt':
    case 'death':
    case 'absorb':
      return RUMBLE[event.type]
    case 'roar': return fade(RUMBLE.roar, event.position, listener)
    case 'stomp': return fade(event.heavy ? RUMBLE.heavyStomp : RUMBLE.stomp, event.position, listener)
    default: return null
  }
}

/** 地面を伝わる揺れは、離れるほど弱くなる */
function fade ({ strong, weak, seconds }: Pulse, from: Vec3, to: Vec3): Pulse | null {
  const near = 1 - Math.hypot(from.x - to.x, from.z - to.z) / RUMBLE.range
  return near > RUMBLE.faint ? { strong: strong * near, weak: weak * near, seconds } : null
}
