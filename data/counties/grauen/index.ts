import type { County } from '../../county'
import { CAMPFIRES, FURNISHINGS, MASONRY, OFFERINGS, RUINS, STRUCTURES, TORCHES } from './buildings'
import { ENEMIES } from './enemies'
import { HOMESTEADS } from './homesteads'
import { CLEARED, CLEARINGS, FORESTS, LAND, LANDMARKS, ROADS, ROCKS } from './land'
import { HERDS } from './livestock'
import { ALTARS, CHESTS, HALLS, INSCRIPTIONS, PLACE_NAMES, SHRINES } from './places'
import { ROUTINES } from './routines'
import { SETTLEMENTS } from './sites'

/** グラウエン郡。灰嶺地方の最初の郡で、灰色の峰に囲まれた盆地 */
export const GRAUEN: County = {
  id: 'grauen',
  name: 'グラウエン郡',
  seed: 7319,
  // 村の門を出た所。北の遺跡を望む
  spawn: { x: -11.5, z: 107, yaw: Math.PI - 0.12 },
  land: LAND, roads: ROADS, clearings: CLEARINGS, forests: FORESTS, rocks: ROCKS, cleared: CLEARED, landmarks: LANDMARKS,
  ruins: RUINS, sites: STRUCTURES, furnishings: FURNISHINGS, masonry: MASONRY, torches: TORCHES, campfires: CAMPFIRES, offerings: OFFERINGS,
  settlements: SETTLEMENTS, homesteads: HOMESTEADS, herds: HERDS, residents: ROUTINES,
  chests: CHESTS, inscriptions: INSCRIPTIONS, shrines: SHRINES, altars: ALTARS, placeNames: PLACE_NAMES, halls: HALLS,
  enemies: ENEMIES
}
