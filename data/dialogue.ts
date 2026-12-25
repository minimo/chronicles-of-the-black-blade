/** 会話、刻文、結びの文章の出し方 */
export const DIALOGUE = {
  /** 書き始めるまでの間と、1文字ごとの間 (ミリ秒)。comma は読点と三点リーダー、period は文の終わりの後 */
  pace: { start: 450, letter: 38, comma: 150, period: 300 },
  /** 眠っている住人に話しかけたとき */
  asleep: '寝ているようだ'
} as const
