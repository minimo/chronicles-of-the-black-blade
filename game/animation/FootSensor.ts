import type { Skeleton } from './Skeleton'

/** 足が離れた、着いたとみなす高さ (m)。片足に骨を複数渡したときは、その高さの合計で比べる */
export interface FootHeights {
  lift: number
  land: number
}

/**
 * 足が地面に着いた瞬間を、できあがった姿勢の足の高さから読み取る。
 * 演技ごとに時刻を書き出さずに済み、混ぜた歩きや切り替わりの途中でも見た目とずれない。
 */
export class FootSensor {
  private readonly rests: number[]
  /** 地面を離れてから、まだ着いていない足 */
  private readonly lifted: boolean[]

  /** feet は、足ごとの骨の番号。人の足は、足首とつま先の両方を渡すと、踵を上げただけでは反応しない */
  constructor (private readonly skeleton: Skeleton, private readonly feet: readonly (readonly number[])[], private readonly heights: FootHeights) {
    this.rests = feet.map((bones) => this.sum(bones, skeleton.restPositions))
    this.lifted = feet.map(() => false)
  }

  /** この更新で着いた足の番号を返す。skeleton は今の姿勢に更新しておく */
  read (): number[] {
    const landed: number[] = []
    this.feet.forEach((bones, i) => {
      const height = this.sum(bones, this.skeleton.positions) - this.rests[i]!
      if (height > this.heights.lift) this.lifted[i] = true
      else if (this.lifted[i] && height < this.heights.land) {
        this.lifted[i] = false
        landed.push(i)
      }
    })
    return landed
  }

  /** 画面から外れていた間の足の動きを忘れる */
  reset (): void {
    this.lifted.fill(false)
  }

  private sum (bones: readonly number[], positions: readonly { y: number }[]): number {
    return bones.reduce((total, bone) => total + positions[bone]!.y, 0)
  }
}
