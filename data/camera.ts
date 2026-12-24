export const CAMERA = {
  fov: 55,
  near: 0.1,
  far: 400,
  /** 主人公の足元から注視点までの高さ */
  focusHeight: 1.5,
  distance: { initial: 5.2, min: 3, max: 9, zoomStep: 0.6, damping: 10 },
  pitch: { initial: 0.3, min: -0.45, max: 1.25 },
  /** マウス1カウントあたりの回転量 (rad)。設定の感度を掛ける */
  sensitivity: 0.0022,
  /** 1イベントで受け付ける最大移動量。ブラウザ由来の異常値を除く */
  maxLookDelta: 250,
  /** 注視点の追従速度 */
  followDamping: { horizontal: 16, vertical: 10 },
  collision: {
    radius: 0.22,
    /** 地表から保つ高さと、視線上で地表を調べる点の数 */
    groundClearance: 0.3,
    groundSamples: 24,
    /** 障害物が消えた後にカメラが元の距離へ戻る速さ */
    recovery: 5
  },
  target: {
    /** 選択できる距離と、画面中央からの角度 */
    maxDistance: 20,
    halfAngle: 1.1,
    releaseDistance: 26,
    /** 敵へ向く速さ */
    damping: 5.5,
    pitch: 0.38,
    /** 主人公の背に敵が隠れないよう、敵を画面の中央から横へずらす角度 */
    offset: 0.24,
    /** 近すぎると向きが激しく変わるため、旋回を弱める距離 */
    nearDistance: 1.6
  },
  /** カメラがこれより近づいたら主人公を非表示にする */
  hideCharacterDistance: 0.8
} as const
