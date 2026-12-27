import type { BridgeData, County, Land } from '../../county'
import { SITES } from './sites'

export const LAND: Land = {
  size: 500,
  undulation: [
    { scale: 0.0105, height: 12, offset: 50 },
    { scale: 0.034, height: 3.2, offset: 9 },
    { scale: 0.075, height: 1.5, offset: 50 }
  ],
  uplands: [
    { x: 150, z: -70, height: 24, spread: 40 },
    { x: 205, z: 12, height: 19, spread: 34 },
    { x: 92, z: -118, height: 11, spread: 26 },
    { x: 168, z: -168, height: 8, spread: 36 },
    { x: -58, z: -62, height: 7, spread: 24 },
    { x: 62, z: 152, height: 9, spread: 26 },
    { x: 135, z: 145, height: 15, spread: 32 },
    { x: -215, z: 125, height: 14, spread: 36 },
    { x: -165, z: -70, height: -8, spread: 26 }
  ],
  flats: [
    { x: 0, z: 0, radius: 25, blend: 24, height: 0 },
    { ...SITES.village, radius: 41, blend: 26, height: 1.5 },
    { ...SITES.windHill, radius: 9, blend: 20, height: 25 },
    { ...SITES.hollow, radius: 9, blend: 15, height: -7.5 },
    { ...SITES.camp, radius: 15, blend: 14, height: 3 },
    { ...SITES.fort, radius: 19, blend: 18, height: 9 },
    { ...SITES.lair, radius: 29, blend: 12, height: 1 },
    { ...SITES.axeRest, radius: 14, blend: 17, height: -1.9 },
    { ...SITES.wheelRuts, radius: 16, blend: 17, height: 2.3 }
  ],
  hills: [
    { x: 32, z: -30, height: 6, spread: 9 },
    // 登坂限界を超える急斜面。登れないことの確認にも使う
    { x: -34, z: 32, height: 15, spread: 6 }
  ],
  // 獣のねぐらを囲む岩壁
  basins: [{ ...SITES.lair, inner: 29, crest: 37, outer: 54, height: 13, opening: 0.2, openingBlend: 0.17 }],
  ridges: [{ scale: 0.13, height: 7 }, { scale: 0.052, height: 13 }],
  // 遺跡の中
  roadFree: { x: 0, z: 0, radius: 26, blend: 8 },
  // 東の谷を渡った先。隣の郡へ続く道が、岩壁の間を北へ折れる
  cuttings: [{ line: [[206, 75.6], [224, 73], [237, 71.4], [242.5, 66], [244.5, 57], [244.5, 40]], width: 4, bank: 4.4, height: 5.6 }],
  // 東の谷
  gorges: [{ line: [[256, 10], [240, 25], [229, 44], [225, 60], [224, 74], [225, 90], [229, 106], [239, 121], [256, 131]], width: 9, bank: 3, floor: -13, fatal: -5 }]
}

/** 嵐で落ちた、東の谷の吊り橋。すべての依頼を終えるころには、橋板があと少しで向こう岸に届く */
export const BRIDGE: BridgeData = {
  x: 224, y: 5.6, z: 73, yaw: 0.14 - Math.PI / 2,
  stages: [{ after: 0, model: 'bridge_fallen' }, { after: 2, model: 'bridge_roped' }, { after: 4, model: 'bridge_half' }, { after: 6, model: 'bridge_planked' }]
}

export const ROADS: County['roads'] = [
  // 村から遺跡へ
  [[-18, 146], [-15.5, 130], [-14, 116], [-11, 102], [-6, 84], [2, 58], [3, 36], [0, 20], [0, -8]],
  // 東西を貫く街道
  [[-240, 98], [-190, 94], [-130, 88], [-70, 78], [-6, 84], [45, 87], [92, 78], [150, 82], [240, 70]],
  // 遺跡から風哭き丘へ
  [[3, 34], [30, 22], [52, 2], [78, -20], [104, -34], [133, -56]],
  // 西の森の奥へ
  [[-70, 78], [-98, 52], [-128, 20], [-146, -18], [-150, -46], [-159, -62]],
  // 遺跡の西を回って獣のねぐらへ
  [[1, 28], [-26, 20], [-46, -8], [-44, -46], [-24, -84], [4, -118], [20, -148], [20, -176]],
  // 風哭き丘から古い砦を経てねぐらの手前へ
  [[140, -66], [146, -100], [146, -140], [130, -152], [84, -146], [44, -140], [18, -136]],
  // 村の中と東の街道への近道
  [[-18, 146], [-6, 151], [6, 152], [20, 150], [33, 139], [43, 122], [52, 104], [58, 87]],
  // 古戦場への踏み跡
  [[-24, -84], [-50, -108], [-68, -128]]
]

export const CLEARINGS: County['clearings'] = [
  { ...SITES.village, radius: 13, kind: 'dirt' },
  { ...SITES.axeRest, radius: 7.5, kind: 'dirt' },
  { ...SITES.wheelRuts, radius: 9, kind: 'dirt' },
  { ...SITES.camp, radius: 9, kind: 'dirt' },
  { ...SITES.lair, radius: 25, kind: 'dirt' },
  { ...SITES.hollow, radius: 8, kind: 'dirt' },
  { ...SITES.windHill, radius: 8, kind: 'dirt' },
  { ...SITES.field, radius: 10, kind: 'dirt' },
  { ...SITES.fort, radius: 13, kind: 'paved' },
  { x: -17, z: 1, radius: 6.4, kind: 'paved' }
]

export const FORESTS: County['forests'] = {
  seed: 41,
  groves: [
    { x: -145, z: 22, radius: 74, count: 330 },
    { x: -192, z: -62, radius: 46, count: 105 },
    { x: -118, z: -78, radius: 38, count: 62 },
    { x: -30, z: -28, radius: 14, count: 16 },
    { x: -36, z: -204, radius: 34, count: 46 },
    { x: 82, z: -206, radius: 30, count: 34 },
    { x: 192, z: 134, radius: 40, count: 58 },
    { x: -104, z: 186, radius: 40, count: 50 },
    { x: 62, z: 196, radius: 34, count: 34 },
    { x: 205, z: -110, radius: 32, count: 30 },
    { x: 0, z: 0, radius: 222, count: 170, sparse: true }
  ],
  open: [
    { x: 0, z: 14, radius: 25 }, { x: -6, z: 92, radius: 22 }, { ...SITES.village, radius: 40 }, { ...SITES.windHill, radius: 24 }, { ...SITES.hollow, radius: 11 },
    { ...SITES.lair, radius: 34 }, { ...SITES.camp, radius: 16 }, { ...SITES.fort, radius: 24 }, { ...SITES.field, radius: 20 }, { x: 84, z: -112, radius: 16 }
  ]
}

export const ROCKS: County['rocks'] = {
  seed: 97,
  count: 210,
  outcrops: [
    { x: -34, z: 32, count: 4, from: 0.5, to: 2.5, sink: 0.35, scale: { min: 1.8, max: 2.8 }, opening: 0 },
    { x: -34, z: 32, count: 13, from: 9, to: 12.5, sink: 0.3, scale: { min: 1, max: 3 }, opening: 0 },
    { ...SITES.lair, count: 38, from: 30, to: 33, sink: 0.4, scale: { min: 1.6, max: 4.2 }, opening: 0.3 },
    { ...SITES.lair, count: 24, from: 35, to: 42, sink: 0.66, scale: { min: 5, max: 9 }, opening: 0.36 }
  ]
}

/** 集落を後から足した所 */
export const CLEARED: County['cleared'] = [{ ...SITES.axeRest, radius: 17 }, { ...SITES.wheelRuts, radius: 20 }]

export const LANDMARKS: County['landmarks'] = [
  { model: 'tower', x: 268, z: -276, yaw: 0.4, scale: 2, sink: 3 },
  { model: 'gate', x: -286, z: -190, yaw: 1.2, scale: 2, sink: 3 },
  { model: 'curtain', x: 238, z: -300, yaw: 1.72, scale: 2, sink: 4 }
]
