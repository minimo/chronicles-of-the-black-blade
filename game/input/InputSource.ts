import type { GameAction } from '../types'

/**
 * 入力機器とゲームロジックの境界。
 * 機器ごとに実装し、CombinedInput で1つにまとめる。
 */
export interface InputSource {
  /** 右が正、前が正。長さは最大 1 */
  getMove (): { x: number, y: number }
  isHeld (action: GameAction): boolean
  /** 前回の呼び出し以降に溜まった視点移動量 */
  consumeLook (): { x: number, y: number }
  consumeZoom (): number
  onPressed (handler: (action: GameAction) => void): () => void
  /** false の間は押下状態を破棄し、移動などの入力を受け付けない */
  setEnabled (enabled: boolean): void
  dispose (): void
}
