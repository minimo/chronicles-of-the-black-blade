export const CAMERA = {
  fov: 55,
  near: 0.1,
  far: 900,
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
  /**
   * 主人公の向きや敵へ、自動で回り込む動き。動き出しも止まり際も滑らかにする。
   * rate は大きいほど早く着く (90度なら約 4.7 / rate 秒)。maxSpeed は速さの上限 (rad/s)、
   * release は途中でやめたときに勢いが抜ける早さ
   */
  turn: { rate: 6, maxSpeed: 4.5, release: 18 },
  target: {
    /** 選択できる距離と、画面中央からの角度 */
    maxDistance: 20,
    halfAngle: 1.1,
    releaseDistance: 26,
    /** 見下ろす角度と、その角度へ寄る速さ */
    pitch: 0.38,
    pitchDamping: 2.2,
    /** 主人公の背に敵が隠れないよう、敵を画面の中央から横へずらす角度 */
    offset: 0.24,
    /** 近すぎると向きが激しく変わるため、旋回を弱める距離 */
    nearDistance: 1.6
  },
  /** 会話の間は、ズームで最も寄った距離 (distance.min) まで詰める。寄るときと戻るときにかける時間 (秒) */
  talk: { enter: 0.8, leave: 0.7 },
  /** カメラがこれより近づいたら主人公を非表示にする */
  hideCharacterDistance: 0.8
} as const
