import * as grauen from './counties/grauen/quests'
import type { Circle, Point } from './county'
import type { ItemId } from './items'
import type { PersonId } from './people'
import type { EnemyKind } from './world'

/** 依頼の名前。記録に残すため、郡をまたいで重ならないようにする */
export type QuestId = 'hounds' | 'marauders' | 'ruins' | 'woodenBird' | 'charcoal' | 'bronzeEater'

export type QuestGoal =
  /** at を書くと、そこに居着いた敵だけを数える。おびき出して、離れた所で倒してもよい */
  | { type: 'slay', kind: EnemyKind, count: number, at?: Circle }
  /** 遺跡の刻文をすべて読む */
  | { type: 'inspect', count: number }
  | { type: 'bring', item: ItemId }
  | Delivery

/** 受けたときに item を預かり、to に渡す。back があれば、代わりに受け取って依頼人へ持ち帰る。なければ、渡した相手から礼をもらって終える */
export interface Delivery {
  type: 'deliver'
  item: ItemId
  to: PersonId
  /** words は、受け取るときの相手の言葉 */
  back?: { item: ItemId, words: string }
}

export interface QuestData {
  title: string
  giver: PersonId
  /** 頼まれるときの言葉、進めている間の言葉、果たしたときの言葉。渡して終わる届け物では、果たしたときの言葉は渡した相手が言う */
  offer: string
  waiting: string
  thanks: string
  summary: string
  goal: QuestGoal
  /** 地図で示す場所。届け物では、渡す相手のいる所を示すので書かない */
  place?: Point
  reward: { gold: number, items?: Partial<Record<ItemId, number>> }
  /** 先に果たしておく依頼の数 */
  after?: number
  /** 果たすと物語が結ばれる */
  final?: boolean
}

/** すべての郡の依頼 */
export const QUESTS: Record<QuestId, QuestData> = { ...grauen.QUESTS }
export const QUEST_ORDER = Object.keys(QUESTS) as QuestId[]
