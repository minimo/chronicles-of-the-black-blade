import { describe, expect, it } from 'vitest'
import { toSentences } from '../../app/utils/sentences'
import { EPILOGUE } from '../../data/epilogue'
import { PEOPLE } from '../../data/people'
import { QUESTS } from '../../data/quests'

const split = (text: string) => toSentences(text).map((sentence) => sentence.map((clause) => clause.map(({ char }) => char).join('')))

describe('台詞の折り返し', () => {
  it('文と、読点までのまとまりに分ける', () => {
    expect(split('先日の嵐で、橋が落ちてね。荷が、止まっちまったよ')).toEqual([['先日の嵐で、', '橋が落ちてね。'], ['荷が、', '止まっちまったよ']])
    expect(split('昨夜とは違う。……今夜は、灯を増やそう。')).toEqual([['昨夜とは違う。'], ['……今夜は、', '灯を増やそう。']])
    // 閉じ括弧を行の頭に残さない
    expect(split('「人の手に余る。」と彫ってある。')).toEqual([['「人の手に余る。」'], ['と彫ってある。']])
    expect(split('本当か?!\n行こう。')).toEqual([['本当か?!'], ['\n'], ['行こう。']])
    expect(split('')).toEqual([])
  })

  it('どの台詞も1文字も落とさず、番号が先頭から続く', () => {
    const texts = [
      ...Object.values(PEOPLE).flatMap(({ greeting, topics, farewell, refused = '' }) => [...Object.values(greeting), ...topics.map(({ text }) => text), farewell, refused]),
      ...Object.values(QUESTS).flatMap(({ offer, waiting, thanks }) => [offer, waiting, thanks]),
      ...Object.values(EPILOGUE.land), EPILOGUE.opening, EPILOGUE.closing('𠮷野。A、')
    ].filter((text) => typeof text === 'string')
    expect(texts.length).toBeGreaterThan(100)
    for (const text of texts) {
      const letters = toSentences(text).flat(2)
      expect(letters.map(({ char }) => char)).toEqual([...text])
      expect(letters.map(({ order }) => order)).toEqual([...text].map((_, i) => i))
    }
  })
})
