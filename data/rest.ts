import type { County } from './county'

/** そばで休める焚き火。敵の来ない集落の中の物だけで、野営地と砦の跡の物は含めない */
export const restingFires = ({ campfires, settlements }: County) => campfires.filter(({ x, z }) =>
  settlements.some((place) => Math.hypot(place.x - x, place.z - z) < place.radius))

/** 焚き火のそばで過ごす先の時刻 */
export interface RestChoice {
  name: string
  hour: number
  /** hour からこの時刻までは、もうその朝や夜の中にいるとみなし、次の日のことだと断る */
  ends: number
}

export const REST = {
  name: '焚き火',
  text: 'よく燃えている。火のそばでなら、安心して時を過ごせそうだ。',
  // 朝は全員が起きて仕事に出た後、夜は全員が家に帰り、まだ起きている頃にする
  choices: [{ name: '朝', hour: 7, ends: 10.5 }, { name: '夜', hour: 20, ends: 5.5 }] satisfies RestChoice[] as readonly RestChoice[],
  /** 画面が暗くなるまでと、明るくなるまでの時間 (秒) */
  fade: 0.9,
  /** 暗いままにしておく時間 (秒) */
  dark: 0.8
} as const
