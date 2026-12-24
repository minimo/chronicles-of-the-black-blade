import { RENDERING } from '../../data/rendering'

/** 描画が追いつかないときに解像度を段階的に下げ、滑らかな状態が続けば1段ずつ戻す */
export class AdaptiveResolution {
  private level = 0
  private frames = 0
  private elapsed = 0
  private calm = 0
  /** 戻した直後かどうか。すぐまた遅くなったら、その段階へは二度と戻さない */
  private isTrial = false
  private floor = 0
  /** 下げ始める前のフレーム時間 */
  private before = 0
  private isSettled = false

  get scale (): number {
    return RENDERING.adaptive.scales[this.level]!
  }

  reset (): void {
    this.level = this.frames = this.elapsed = this.calm = this.floor = 0
    this.isTrial = this.isSettled = false
  }

  /** 前のフレームからの時間 (秒) を渡す。解像度が変わったときに true を返す */
  update (dt: number): boolean {
    const { scales, window, slowFrame, smoothFrame, recoverAfter, hiccup, worthwhile } = RENDERING.adaptive
    // 画面の切り替えや読み込みによる長い停止は、描画の遅さとして数えない
    if (this.isSettled || dt <= 0 || dt > hiccup) return false
    this.frames++
    this.elapsed += dt
    if (this.elapsed < window) return false
    const mean = this.elapsed / this.frames
    this.frames = this.elapsed = 0

    if (mean > slowFrame) {
      this.calm = 0
      if (this.level === scales.length - 1) {
        if (mean < this.before * worthwhile) return false
        // 画面側の制限など、解像度と関係のない遅さ。画質を落とす意味がないため元へ戻す
        this.level = 0
        this.isSettled = true
        return true
      }
      if (this.level === 0) this.before = mean
      this.level++
      if (this.isTrial) this.floor = this.level
      this.isTrial = false
      return true
    }
    this.calm = mean < smoothFrame ? this.calm + 1 : 0
    if (this.calm < recoverAfter) return false
    this.calm = 0
    this.isTrial = this.level > this.floor
    if (!this.isTrial) return false
    this.level--
    return true
  }
}
