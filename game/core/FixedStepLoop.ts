/** 可変の描画時間を固定タイムステップの更新へ変換する */
export class FixedStepLoop {
  private accumulator = 0

  constructor (
    private readonly step: number,
    private readonly maxFrameTime: number
  ) {}

  /** 必要な回数だけ update を呼び、描画補間に使う端数 [0, 1) を返す */
  advance (frameTime: number, update: (dt: number) => void): number {
    this.accumulator += Math.min(Math.max(frameTime, 0), this.maxFrameTime)
    while (this.accumulator >= this.step) {
      update(this.step)
      this.accumulator -= this.step
    }
    return this.accumulator / this.step
  }

  reset (): void {
    this.accumulator = 0
  }
}
