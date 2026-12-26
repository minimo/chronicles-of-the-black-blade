import type { County } from '../../county'
import { SITES } from './sites'

export const ENEMIES: County['enemies'] = [
  // 草原
  { kind: 'hound', x: 22, z: 92 }, { kind: 'hound', x: 26, z: 97 },
  { kind: 'hound', x: -72, z: 108, balance: { to: 60 } }, { kind: 'hound', x: -77, z: 104, balance: { to: 44 } },
  // 遺跡のまわり
  { kind: 'hound', x: 23, z: -16 }, { kind: 'hound', x: 26, z: -12 }, { kind: 'hound', x: -20, z: -14 },
  { kind: 'wraith', x: 0, z: -14.5 }, { kind: 'wraith', x: -13.2, z: -1.6, balance: { from: -40 } }, { kind: 'wraith', x: 5, z: -31, balance: { from: -24 } },
  // 森と古戦場
  { kind: 'hound', x: -112, z: 38 }, { kind: 'hound', x: -118, z: 34, balance: { to: 52 } }, { kind: 'hound', x: -148, z: -8, balance: { to: 36 } },
  { kind: 'hound', x: -78, z: -134 }, { kind: 'hound', x: -66, z: -143 }, { kind: 'hound', x: -82, z: -144 },
  // 街道の待ち伏せと野営地
  { kind: 'marauder', x: 44, z: 84, yaw: -1.4 }, { kind: 'marauder', x: 51, z: 85.5, yaw: -1.2 },
  { kind: 'marauder', x: 88, z: 72, yaw: -1.2 }, { kind: 'marauder', x: 98.6, z: 60, yaw: -0.7 }, { kind: 'marauder', x: 101, z: 66, yaw: 1.8 },
  // 砦の跡
  { kind: 'marauder', x: 147, z: -156, yaw: 0.2 }, { kind: 'marauder', x: 153.5, z: -159, yaw: -0.8 },
  // 枯れ木の窪地
  { kind: 'wraith', x: -160, z: -79 }, { kind: 'wraith', x: -173, z: -64 },
  // 混沌へ傾くほど、街道や森にも亡霊が迷い出る
  { kind: 'wraith', x: 13, z: 71, balance: { from: 22 } }, { kind: 'wraith', x: -94, z: 68, balance: { from: 30 } },
  { kind: 'wraith', x: -36, z: -66, balance: { from: 38 } }, { kind: 'wraith', x: 112, z: -88, balance: { from: 46 } },
  { kind: 'wraith', x: -182, z: 96, balance: { from: 54 } }, { kind: 'wraith', x: 70, z: 94, balance: { from: 62 } },
  // 法へ傾くほど、街道に兵くずれの見張りが立つ
  { kind: 'marauder', x: 10, z: 54, yaw: 0.3, balance: { to: -26 } }, { kind: 'marauder', x: 54, z: -4, yaw: -1, balance: { to: -38 } },
  { kind: 'marauder', x: -52, z: 80, yaw: 1.3, balance: { to: -50 } }, { kind: 'marauder', x: 116, z: 76, yaw: -1.5, balance: { to: -62 } },
  { kind: 'beast', x: SITES.lair.x + 1, z: SITES.lair.z - 4, yaw: 0 }
]
