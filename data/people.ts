import { SITES } from './world'

export type PersonId = 'merchant' | 'smith' | 'keeper' | 'herbalist'
/** 立ち止まっている間の過ごし方。work と wait は、その動きを持つ人物だけが使う */
export type Pastime = 'idle' | 'work' | 'wait'

export interface Stop {
  x: number
  z: number
  yaw: number
  pastime: Pastime
  /** とどまる時間の範囲 (秒) */
  stay: readonly [number, number]
}

export interface Topic {
  label: string
  text: string
}

export interface PersonData {
  name: string
  role: string
  /** 順に巡る場所。1つだけなら、そこから動かない */
  stops: readonly Stop[]
  /** 土地の様子と、青銅喰いを倒したかで変わる挨拶。目に見える異変は話すが、均衡のためだとは誰も知らない */
  greeting: { even: string, law: string, chaos: string, peace: string }
  topics: readonly Topic[]
  /** 依頼を断ったときの返事 */
  refused?: string
  farewell: string
  shop?: 'merchant' | 'smith'
}

const { village } = SITES
/** 建物から見た位置を、世界の座標に直す */
const within = (x: number, z: number, yaw: number, side: number, front: number) => ({
  x: x + Math.cos(yaw) * side + Math.sin(yaw) * front, z: z - Math.sin(yaw) * side + Math.cos(yaw) * front, yaw
})
const STALL = { x: village.x + 9, z: village.z - 8, yaw: Math.atan2(-9, 8) + 0.2 }
const SMITHY = { x: village.x - 21, z: village.z + 12, yaw: Math.atan2(21, -12) + 0.15 }

export const PEOPLE: Record<PersonId, PersonData> = {
  merchant: {
    name: 'オルベ', role: '商人', shop: 'merchant',
    stops: [
      { ...within(STALL.x, STALL.z, STALL.yaw, 0.1, -0.35), pastime: 'wait', stay: [11, 19] },
      { ...within(STALL.x, STALL.z, STALL.yaw, 0.1, -0.35), pastime: 'idle', stay: [7, 12] }
    ],
    greeting: {
      even: 'やあ、破片拾いの旦那。薬は煮詰めたばかりだ。遺跡の拾い物があるなら、いい値で引き取るよ。',
      law: '見てくれ、薬瓶の縁に霜みたいな結晶が付くんだ。きれいだが、触ると指が切れる。',
      chaos: '昨日しまった縄が、今朝は根を張ってた。商売あがったりだよ。',
      peace: '窪の獣を仕留めたって? これで北の道にも荷が出せる。あんた様々だ。'
    },
    topics: [
      { label: '遺物の買い取りについて', text: '神代の青銅だの、王国の道具だの、値の付く物は限られてる。遺跡や古戦場の櫃をのぞいてみな。盗みじゃない、忘れ物の整理さ。' },
      { label: '村の暮らしについて', text: '日が落ちると、灯守が広場の女神に灯を供えるだろう。あの灯が消えた晩は、誰も外へ出ない。理由は知らんが、俺も出ない。' }
    ],
    farewell: '生きて戻って、また金を落としていってくれ。'
  },
  smith: {
    name: 'ドゥラン', role: '鍛冶屋', shop: 'smith',
    stops: [
      { ...within(SMITHY.x, SMITHY.z, SMITHY.yaw, 0.62, -0.66), pastime: 'work', stay: [16, 26] },
      { ...within(SMITHY.x, SMITHY.z, SMITHY.yaw, 0.62, -0.66), pastime: 'idle', stay: [5, 9] }
    ],
    greeting: {
      even: '……客か。刃を見せろ。ふん、よく生きて帰ってきたもんだ。',
      law: '炉の火が妙に白い。鉄がやたらと締まる。悪くはないが、割れるときは一息だ。',
      chaos: '打っても打っても形が決まらん。鉄が、勝手に曲がりたがる。',
      peace: 'あの獣の角を折ったのがお前の剣なら、打ち手として鼻が高い。'
    },
    topics: [
      { label: '黒の剣について', text: '神々が鍛えた魔剣だ。分身が数千はあるというが、人の手の届く所にはまず無い。親父は一度だけ見たそうだ。斬ったものの魂を啜って、持ち主を生かすとな。俺には打てんし、打てたとしても打たん。' },
      { label: '防具の選び方について', text: '盾で受けるなら、軽くていい。避け損ねる癖があるなら、鎧に金を掛けろ。見栄で選ぶ奴から死ぬ。' }
    ],
    refused: 'ふん。気が変わったら来い。',
    farewell: '刃こぼれする前に来い。'
  },
  keeper: {
    name: 'セナ', role: '灯守',
    stops: [
      { x: village.x + 2.6, z: village.z - 3.4, yaw: Math.PI - 0.3, pastime: 'idle', stay: [14, 24] },
      { x: village.x + 6.6, z: village.z - 13.2, yaw: 2.2, pastime: 'idle', stay: [6, 10] },
      { x: village.x - 0.4, z: village.z - 6.4, yaw: Math.PI, pastime: 'idle', stay: [8, 14] }
    ],
    greeting: {
      even: '火は足りているか。日が落ちる前に戻るといい。門の灯は、朝まで消さない。',
      law: '風が止んだ。女神に供えた灯が、絵に描いたように動かない。長く灯守をしているが、こんな晩は初めてだ。',
      chaos: '灯の色が紫に寄る。女神の影が、昨夜とは違う向きへ伸びている。……今夜は、灯を一つ増やそう。',
      peace: '地の底の唸りが消えた。今夜は、少しだけ眠れそうだ。'
    },
    topics: [
      { label: '灯守の務めについて', text: '門に火を入れ、広場の女神に灯を供える。それだけだ。それだけのことを、やめた村から消えていった。' },
      { label: '広場の女神像について', text: '鎖の女神だ。本当の名は、もう誰も知らない。荒ぶる剣を鎖で縛り、眠らせたという。村ができる前から、あそこに立っていた。' },
      { label: '二つの祭壇について', text: '東の丘に静律、西の窪地に渦動。どちらに祈っても力は貸してくれる。だが、祀られた神の姿を見た者はいない。頼り過ぎないことだ。' },
      { label: '祠について', text: '街道の祠は、昔の灯守が置いた物だ。中にいるのは、広場と同じ女神だよ。手を合わせれば傷が癒え、お前がそこにいたことを覚えていてくれる。倒れても、祠までは帰ってこられる。' },
      { label: '昔話について', text: '空のさらに上に、法と混沌を載せた天秤が架かっている。どの村の子も、寝る前に聞かされる話だ。大人になれば、誰も気に留めない。傾いていようがいまいが、明日の薪は要るからな。' }
    ],
    refused: '構わない。急ぐ旅もあるだろう。気が変わったら声を掛けてくれ。',
    farewell: '灯のあるうちに。'
  },
  herbalist: {
    name: 'リウ', role: '薬草摘み',
    stops: [
      { x: village.x - 5.6, z: village.z + 4.2, yaw: -1.2, pastime: 'idle', stay: [10, 18] },
      { x: village.x - 1.9, z: village.z + 9.4, yaw: -0.3, pastime: 'idle', stay: [9, 15] },
      { x: village.x + 2.8, z: village.z + 4.2, yaw: 0.9, pastime: 'idle', stay: [8, 13] }
    ],
    greeting: {
      even: 'あら、旅の方。足元に気を付けて。その辺りの草は、薬になりますから。',
      law: '畑の草が、みんな同じ高さにそろってしまって。摘むのが、少し怖いんです。',
      chaos: '見たことのない芽が、一晩で膝の高さまで。煎じる気にはなれません。',
      peace: '北から風が吹くのは久しぶり。種が飛んできますよ、きっと。'
    },
    topics: [
      { label: '黒枝の森について', text: '西へ行くほど、葉の落ちた木が増えます。奥の窪地には祭壇があって、その周りだけ、草の色が違うんです。' },
      { label: '赤い薬について', text: '苦いでしょう? 根を三度煮こぼすと飲みやすくなるんですが、オルベさんは待ってくれなくて。' }
    ],
    refused: 'いえ、いいんです。無理なお願いですから。',
    farewell: 'お気を付けて。'
  }
}

export const VILLAGER = {
  radius: 0.32,
  height: 1.7,
  /** 歩く速さ (m/s)。歩きの演技の速さに近い値にする */
  walkSpeed: 1.25,
  acceleration: 4,
  turnRate: 3.2,
  /** 主人公がこの距離まで近づくと、歩みを止める (m) */
  yieldDistance: 1.9,
  /** 顔を向ける距離 (m) */
  lookDistance: 5.5,
  arriveDistance: 0.35,
  avoidance: { probe: 1.4, angles: [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7] },
  /** たどり着けないまま、次の場所へ向かうまでの時間 (秒) */
  patience: 24,
  activeDistance: 95,
  impulseDamping: 8
} as const
