import { computed, onBeforeUnmount, ref } from 'vue'

/** 書き始めるまでの間と、1文字ごとの間 (ミリ秒) */
export interface WritingPace {
  start: number
  letter: number
  /** 読点と三点リーダーの後 */
  comma: number
  /** 文の終わりの後 */
  period: number
}

/** 文章を1文字ずつ書き出す。画面には全文を置いておき、written より後の文字を隠す */
export function useTypewriter (pace: WritingPace) {
  const letters = ref<readonly string[]>([])
  /** 書き終えた文字の数 */
  const written = ref(0)
  const finished = computed(() => written.value >= letters.value.length)
  let timer = 0

  function pauseAfter (letter: string): number {
    if ('。?!'.includes(letter)) return pace.period
    return '、…'.includes(letter) ? pace.comma : pace.letter
  }

  function writeNext (): void {
    const letter = letters.value[written.value]
    if (letter === undefined) return
    written.value++
    timer = window.setTimeout(writeNext, pauseAfter(letter))
  }

  /** 前の文章をやめ、新しい文章を最初から書き出す */
  function write (text: readonly string[]): void {
    window.clearTimeout(timer)
    letters.value = text
    written.value = 0
    timer = window.setTimeout(writeNext, pace.start)
  }

  /** 残りをすべて出す */
  function revealAll (): void {
    window.clearTimeout(timer)
    written.value = letters.value.length
  }

  onBeforeUnmount(() => window.clearTimeout(timer))

  return { letters, written, finished, write, revealAll }
}
