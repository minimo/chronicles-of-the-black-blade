import type { Conversation } from '../../game/systems/conversation'
import type { Piece } from '../../game/systems/gear'

/** 会話の項目を、文字で選ぶ */
export function pick (talk: Conversation, label: string): boolean {
  const index = talk.view.options.findIndex((option) => option.includes(label))
  if (index < 0) throw new Error(`項目がありません: ${label} / ${talk.view.options.join('、')}`)
  return talk.choose(index)
}

/** 売る画面で、身に着けていない分をすべて売る。確認にも答える */
export function sellAll (talk: Conversation, piece: Piece): void {
  if (!talk.offerSale(piece)) throw new Error(`売れません: ${piece}`)
  if (talk.view.sale!.stage === 'way') pick(talk, '全て売る')
  pick(talk, '売る')
}

/** 鍛える画面で、row 番目の武具を選び、確認にも答えて鍛える。鍛えた物を返し、選べなければ null */
export function commission (talk: Conversation, row: number): Piece | null {
  if (!talk.offerForge(row)) return null
  pick(talk, '鍛える')
  return talk.view.forge![row]!.piece
}
