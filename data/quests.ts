import type { ItemId } from './items'
import type { PersonId } from './people'
import type { EnemyKind } from './world'
import { SITES } from './world'

export type QuestId = 'hounds' | 'marauders' | 'ruins' | 'woodenBird' | 'bronzeEater'

export type QuestGoal =
  | { type: 'slay', kind: EnemyKind, count: number }
  /** 遺跡の刻文をすべて読む */
  | { type: 'inspect', count: number }
  | { type: 'bring', item: ItemId }

export interface QuestData {
  title: string
  giver: PersonId
  /** 頼まれるときの言葉、進めている間の言葉、果たしたときの言葉 */
  offer: string
  waiting: string
  thanks: string
  summary: string
  goal: QuestGoal
  /** 地図で示す場所 */
  place: { x: number, z: number }
  reward: { gold: number, items?: Partial<Record<ItemId, number>> }
  /** 果たしたときに傾く均衡 */
  balance: number
  /** 先に果たしておく依頼の数 */
  after?: number
  /** 果たすと物語が結ばれる */
  final?: boolean
}

export const QUEST_ORDER: readonly QuestId[] = ['hounds', 'marauders', 'ruins', 'woodenBird', 'bronzeEater']

export const QUESTS: Record<QuestId, QuestData> = {
  hounds: {
    title: '門の外の野犬', giver: 'keeper',
    offer: '夜ごと、門の火のすぐ外まで野犬が来る。灯を消しに来た子が一人、腕を噛まれた。五頭も減れば、群れは丘へ退くはずだ。頼めるか。',
    waiting: '遠吠えはまだ近い。街道の東の草地と、遺跡のまわりをうろついている。',
    thanks: '昨夜は静かだった。女神に供えた灯も、朝まで消えずに済んだよ。これは村の皆からだ。',
    summary: '灰街道のまわりをうろつく野犬を5頭倒す。',
    goal: { type: 'slay', kind: 'hound', count: 5 }, place: { x: 24, z: 94 }, reward: { gold: 60, items: { potion: 2 } }, balance: 0
  },
  marauders: {
    title: '街道の略奪者', giver: 'smith',
    offer: '東から来るはずの鉄が、三度続けて届かん。略奪者どもが街道に陣取っとる。四人ほど片付けてくれ。鉄が来れば、お前の鎧も打ってやれる。',
    waiting: '野営地は街道を東へ行った先だ。盾を構えたら、焦らず崩せ。',
    thanks: '荷車が着いた。約束の礼だ。棚の物も見ていけ、お前になら打った甲斐がある。',
    summary: '東の街道で待ち伏せる略奪者を4人倒す。',
    goal: { type: 'slay', kind: 'marauder', count: 4 }, place: SITES.camp, reward: { gold: 120 }, balance: -6
  },
  ruins: {
    title: '神殿跡の刻文', giver: 'keeper',
    offer: '神殿跡には、王国の石工が刻んだ石板が三枚残っている。石像の前、基壇の下、広間の奥。読んで、何が書かれているか教えてほしい。王が神々の武具で何をしようとしたのか、分かるかもしれん。',
    waiting: '石像の前、基壇の下、広間の奥だ。亡霊に気を付けろ。あれは、掘り出した物に呑まれた者たちだ。',
    thanks: '……人の手には余る、か。埋もれている物は、埋もれたままでいいのだ。礼を受け取ってくれ。',
    summary: '遺跡「神殿跡」に残る3枚の石板を読む。',
    goal: { type: 'inspect', count: 3 }, place: { x: 0, z: -6 }, reward: { gold: 90 }, balance: 0
  },
  woodenBird: {
    title: '木彫りの小鳥', giver: 'herbalist',
    offer: '兄は狩人でした。黒枝の森の小屋から、冬を越しても戻りません。せめて、私が贈った木彫りの小鳥だけでも。見つけたら、持ち帰ってもらえませんか。',
    waiting: '小屋は、西の街道から森へ入ってすぐです。どうか、無理はなさらないで。',
    thanks: '……ええ、これです。欠けた翼も、そのまま。ありがとう。兄の薬箱にあった物です。あなたが使ってください。',
    summary: '黒枝の森にある狩人の小屋から、リウが兄に贈った木彫りの小鳥を持ち帰る。',
    goal: { type: 'bring', item: 'woodenBird' }, place: { x: -110, z: 56 }, reward: { gold: 40, items: { potion: 3 } }, balance: -4
  },
  bronzeEater: {
    title: '青銅喰い', giver: 'keeper', after: 2,
    offer: '北の窪に、神々の武具の破片を喰らって姿の変わった獣がいる。あれが喰うたび、地の底が唸る。皆が逃げ出す前に、止めてほしい。……断っても、責めはしない。',
    waiting: '窪の入口には古い祠がある。支度を整えてから行け。角の突進は、盾では止まらん。',
    thanks: '地の底の唸りが止んだ。お前の名は、女神の前で長く語られるだろう。村にある金を、すべて集めた。受け取ってくれ。',
    summary: '北の「青銅喰いの窪」に棲む大きな獣、青銅喰いを倒す。',
    goal: { type: 'slay', kind: 'beast', count: 1 }, place: SITES.lair, reward: { gold: 400 }, balance: 0, final: true
  }
}

/** 倒した敵から得る金貨の範囲 */
export const BOUNTY: Record<EnemyKind, { min: number, max: number }> = {
  hound: { min: 3, max: 6 }, marauder: { min: 12, max: 20 }, wraith: { min: 14, max: 22 }, beast: { min: 200, max: 200 }
}
