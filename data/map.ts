/** 手帳の地図 */
export const MAP = {
  /** 地図から外す、郡の縁の幅 (m)。外周の岩壁までは入る */
  margin: 18,
  /** 画像の1辺 (px) */
  size: 960,
  colors: {
    paper: [214, 196, 156], shadow: [92, 74, 50], light: [240, 226, 190],
    road: 'rgba(112, 66, 34, 0.75)', tree: 'rgba(62, 66, 38, 0.62)', wall: 'rgba(54, 40, 28, 0.85)', rock: 'rgba(80, 66, 50, 0.6)'
  },
  /** 陰影の強さと、等高線の間隔 (m) */
  shading: 1.5,
  contour: 4,
  /** これより太い円柱の当たり判定を、塔として丸く描く (m) */
  towerRadius: 3
} as const
