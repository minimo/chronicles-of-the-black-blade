/** カメラからの距離 (m) と三角形数の目安。形が崩れる場合は誤差の上限を優先する */
export const DETAIL = {
  buildings: [38, 82],
  villagers: [16, 38],
  ratios: [1, 0.4, 0.15],
  errors: [0, 0.006, 0.014],
  minimum: 120,
  /** 残す頂点を決めるときの、模様、面の向き、焼き込んだ陰の重み */
  weights: { uv: 0.15, normal: 0.06, color: 0.35 },
  /** 面がほとんど減らない段階は、形を複製せず手前の段階を使い回す */
  minimumSaving: 0.1,
  /** 草の株、シダ、低木の切替距離 (m)。岩は半径に対する距離で決める */
  foliage: { from: 18, ratio: 0.34, error: 0.0015 },
  rocks: { radii: 24, ratio: 0.38, error: 0.004 },
  hysteresis: 0.12
} as const

export const RENDERING = {
  exposure: 1.18,
  /** 画質ごとの負荷。samples は等倍の画面での輪郭の補正で、高精細な画面では半分にする */
  quality: {
    high: { maxPixelRatio: 1.5, samples: 4, shadowMapSize: 3072, ambientOcclusion: true, lightShafts: true, plants: 1 },
    low: { maxPixelRatio: 1, samples: 2, shadowMapSize: 2048, ambientOcclusion: false, lightShafts: false, plants: 0.45 }
  },
  /** 描画が遅いときに下げる解像度の割合と、判断に使う時間 (秒) */
  adaptive: {
    scales: [1, 0.87, 0.75, 0.62],
    window: 1.5,
    /** 60Hz の画面で、およそ1割のフレームが遅れた状態に当たる */
    slowFrame: 1 / 54,
    smoothFrame: 1 / 58,
    recoverAfter: 14,
    /** 下限まで下げても時間がこの割合より縮まなければ、原因は解像度ではないとみなす */
    worthwhile: 0.9,
    hiccup: 0.25
  },
  sky: {
    /** 空の画像の中で太陽がある横位置 (0〜1) */
    sunU: 0.645,
    brightness: 0.8,
    /** 環境光の強さと、地面からの照り返しの色 */
    lightIntensity: 1.15,
    /** 夕焼けの写真の色を環境光で弱める割合 */
    lightDesaturation: 0.55,
    ground: 0x3b352b
  },
  sun: {
    color: 0xffc58f,
    intensity: 12.5,
    /** 主人公から見た太陽の方向。低い位置から長い影を落とす */
    direction: { x: -0.82, y: 0.56, z: -0.45 },
    distance: 90
  },
  /** layer は影専用の配置を描くレイヤー。margin は影のぼかしを含める余白 (m) */
  shadow: { halfExtent: 42, depth: 220, bias: -0.0005, normalBias: 0.045, radius: 2, margin: 0.2, layer: 1 },
  fog: {
    color: 0x6a717d,
    sunColor: 0xb09882,
    /** 地表の濃さと、高さによる薄まり方 */
    density: 0.0044,
    falloff: 0.055,
    base: 0
  },
  ambientOcclusion: { radius: 0.55, strength: 1, bias: 0.03 },
  bloom: { threshold: 1.1, strength: 0.16 },
  lightShafts: { strength: 0.34, decay: 0.965 },
  /** 注視している敵の縁取り。width は画面の高さに対する太さ、margin は奥行きの差を同じ物とみなす幅 (m) */
  focusOutline: { color: 0xff9a92, opacity: 0.92, width: 0.0042, margin: 0.3 },
  grade: { contrast: 1.05, saturation: 0.9, vignette: 0.34, grain: 0.018, shadowTint: 0xb2bccd, lightTint: 0xfff0dd },
  /** 同時に使う点光源の数と、届かせる距離 (m) */
  lights: { count: 5, range: 62 },
  torch: { color: 0xffab66, intensity: 24, distance: 13, decay: 2, flicker: 0.3 },
  /** 祠の火。height は地面からの高さ、front は中心から手前への距離 (m) */
  votiveFlame: { height: 0.37, front: 0.42, size: 0.17, color: 0xffb070, intensity: 5, distance: 6, flicker: 0.3, reach: { front: 0.3, up: 0.3 } },
  /** 女神像の色に掛ける値。元の画像は、すり減った角が灯りで白く飛ぶほど明るい */
  statueTint: 0xb4afa3
} as const

export const PALETTE = {
  iron: 0x34332f,
  leather: 0x2b1c12,
  brass: 0x5e4a2a,
  banner: 0x43150f,
  cape: 0x431712,
  potion: 0x9c3b2e,
  moss: 0x3b4420
} as const
