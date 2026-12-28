/** 台詞の1文字。order は、台詞の先頭から数えた番号 */
export interface Letter {
  char: string
  order: number
}

const SENTENCE = /[^。?!？！\n]*[。?!？！]+[」』）)]*|[^。?!？！\n]+|\n/g
const CLAUSE = /[^、。?!？！]*[、。?!？！]+[」』）)]*|[^、。?!？！]+/g

/** 台詞を文に、文を読点までのまとまりに分ける。画面で、まとまりの途中に折り返しを入れないために使う。改行は1つの文として返す */
export function toSentences (text: string): Letter[][][] {
  let order = 0
  return (text.match(SENTENCE) ?? []).map((sentence) =>
    (sentence.match(CLAUSE) ?? []).map((clause) => [...clause].map((char) => ({ char, order: order++ }))))
}
