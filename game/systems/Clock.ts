import { CLOCK, PERIODS } from '../../data/daylight'

/** 時刻を 0 以上 24 未満に収める */
export const wrapHour = (hour: number): number => ((hour % 24) + 24) % 24

/** from から to までの間か。日付をまたぐ範囲も受け付ける */
export function isWithin (hour: number, from: number, to: number): boolean {
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to
}

export function periodOf (hour: number): string {
  return PERIODS.findLast(({ from }) => hour >= from)!.name
}

/** 画面に出す時刻。呼び名に、何時台かを添える */
export const describeHour = (hour: number): string => `${periodOf(hour)} ${Math.floor(hour)}時`

/** 世界の時刻。昼と夜で進む速さが違う */
export class Clock {
  /** 0 以上 24 未満 */
  hour: number = CLOCK.start

  advance (dt: number): void {
    const { night, dayHour, nightHour } = CLOCK
    this.hour = wrapHour(this.hour + dt / (isWithin(this.hour, night.from, night.to) ? nightHour : dayHour))
  }

  /** 次に hour になる時まで一度に進め、その間に過ぎた時間 (秒) を返す。今がちょうど hour なら、丸1日進める */
  skipTo (hour: number): number {
    const { night, dayHour, nightHour } = CLOCK
    let seconds = 0
    let left = wrapHour(hour - this.hour) || 24
    for (;;) {
      const dark = isWithin(this.hour, night.from, night.to)
      const pace = dark ? nightHour : dayHour
      // 進む速さの変わる境目ごとに区切る
      const edge = dark ? night.to : night.from
      const span = wrapHour(edge - this.hour)
      if (span >= left) {
        this.reset(hour)
        return seconds + left * pace
      }
      seconds += span * pace
      left -= span
      this.hour = edge
    }
  }

  reset (hour: number = CLOCK.start): void {
    this.hour = wrapHour(hour)
  }
}
