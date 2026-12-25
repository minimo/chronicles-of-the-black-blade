import { SITES } from './world'

/** 人物のモデルと、その動き */
export type PersonModel = 'merchant' | 'smith' | 'keeper' | 'herbalist'
export type PersonId = PersonModel | 'woodcutter' | 'charcoalBurner' | 'wheelwright' | 'innkeeper'
/** 立ち止まっている間の過ごし方。work と wait は、その動きを持つ人物だけが使う */
export type Pastime = 'idle' | 'work' | 'wait'

export interface Stop {
  x: number
  z: number
  yaw: number
  pastime: Pastime
  /** とどまる時間の範囲 (秒) */
  stay: readonly [number, number]
  /** 立ち止まらずに通り抜ける、曲がり角や戸口 */
  through?: boolean
}

export interface Topic {
  label: string
  text: string
}

export interface PersonData {
  name: string
  role: string
  model: PersonModel
  /** 同じモデルの別人にするための、布と、革や髪の色。渡さなければ、モデルの色のまま */
  dye?: { cloth: number, leather: number }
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

const { village, axeRest, wheelRuts } = SITES
/** 建物から見た位置を、世界の座標に直す */
const within = (x: number, z: number, yaw: number, side: number, front: number) => ({
  x: x + Math.cos(yaw) * side + Math.sin(yaw) * front, z: z - Math.sin(yaw) * side + Math.cos(yaw) * front, yaw
})
/** 立ち止まらずに通る所 */
const via = (x: number, z: number): Stop => ({ x, z, yaw: 0, pastime: 'idle', stay: [0, 0], through: true })
const KILN = { x: axeRest.x + 15, z: axeRest.z - 9.4, yaw: -1 }
/** 荷宿の戸口と炉端。戸の位置は data/structureParts.json の house_b と合わせる */
const INN = { x: wheelRuts.x + 0.5, z: wheelRuts.z + 13, yaw: Math.PI + 0.06 }
const inInn = (side: number, front: number) => within(INN.x, INN.z, INN.yaw, side, front)
const innDoor = [4.4, 1.9].map((front) => inInn(0.78, front)).map(({ x, z }) => via(x, z))
const innAisle = via(inInn(0, -0.95).x, inInn(0, -0.95).z)
const STALL = { x: village.x + 9, z: village.z - 8, yaw: Math.atan2(-9, 8) + 0.2 }
const SMITHY = { x: village.x - 21, z: village.z + 12, yaw: Math.atan2(21, -12) + 0.15 }

export const PEOPLE: Record<PersonId, PersonData> = {
  merchant: {
    name: 'オルベ', role: '商人', model: 'merchant', shop: 'merchant',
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
    name: 'ドゥラン', role: '鍛冶屋', model: 'smith', shop: 'smith',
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
    name: 'セナ', role: '灯守', model: 'keeper',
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
    name: 'リウ', role: '薬草摘み', model: 'herbalist',
    stops: [
      { x: village.x - 5.6, z: village.z + 4.2, yaw: -1.2, pastime: 'idle', stay: [10, 18] },
      { x: village.x - 1.9, z: village.z + 9.4, yaw: -0.3, pastime: 'idle', stay: [9, 15] },
      { x: village.x + 2.8, z: village.z + 4.2, yaw: 0.9, pastime: 'idle', stay: [8, 13] },
      // 街道に沿って、薬草の畑を見に行く
      via(village.x + 4.4, village.z - 5), via(village.x + 4.6, village.z - 15.6),
      { x: village.x + 5.4, z: village.z - 21.4, yaw: 1.5, pastime: 'idle', stay: [12, 20] },
      via(village.x + 4.6, village.z - 15.6), via(village.x + 4, village.z - 5)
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
  },

  // ---- 斧置きの集落 ----

  woodcutter: {
    name: 'ボルク', role: '木こり', model: 'merchant', dye: { cloth: 0x7a3b26, leather: 0x4b4236 },
    stops: [
      { x: axeRest.x - 3.4, z: axeRest.z - 4.4, yaw: Math.PI + 0.35, pastime: 'wait', stay: [14, 24] },
      { x: axeRest.x - 1.7, z: axeRest.z - 2.1, yaw: 0.68, pastime: 'idle', stay: [9, 15] }
    ],
    greeting: {
      even: '斧の音が止んだら、客か獣だ。……客のほうか。火に当たっていけ。',
      law: '木目がどれも真っすぐになっちまった。割りやすいが、気味が悪い。森が息を止めてるみたいだ。',
      chaos: '切り株から、指みたいな枝が生えてきた。数えたら、昨日より一本多い。',
      peace: '窪の唸りが止んだな。おかげで鹿が戻ってきた。しばらくは肉に困らん。'
    },
    topics: [
      { label: '集落の名前について', text: '森へ入った者は、帰りにここへ斧を置いていく。夜まで持ち歩くと、刃が勝手に木を選ぶようになるんだと。爺さまの受け売りだがな。' },
      { label: '黒枝の森について', text: '奥へ行くほど、葉の無い木が増える。あの辺りの木は伐らん。燃やしても、ちっとも温まらんからな。' },
      { label: '狩人の小屋について', text: '森へ少し入った所に、狩人の小屋がある。腕のいい男だったが、冬から姿を見ない。灯守の村で、妹が待ってるってのにな。' }
    ],
    farewell: '日が傾いたら、森には入るな。'
  },
  charcoalBurner: {
    name: 'ケーラ', role: '炭焼き', model: 'keeper', dye: { cloth: 0x4a5464, leather: 0x3a3432 },
    stops: [
      { x: axeRest.x + 3.3, z: axeRest.z + 3, yaw: -2.3, pastime: 'idle', stay: [12, 20] },
      { x: axeRest.x - 3.7, z: axeRest.z + 10.4, yaw: -0.92, pastime: 'idle', stay: [7, 12] },
      via(axeRest.x + 3.4, axeRest.z + 4), via(axeRest.x + 7.6, axeRest.z - 1.4),
      { ...within(KILN.x, KILN.z, KILN.yaw, -0.3, 3.4), yaw: KILN.yaw + Math.PI, pastime: 'idle', stay: [12, 20] },
      { x: axeRest.x + 6.8, z: axeRest.z - 2.2, yaw: -2.4, pastime: 'idle', stay: [6, 10] }
    ],
    greeting: {
      even: '足元に気を付けて。灰はまだ熱い。……炭なら、村の鍛冶屋がみんな持っていったよ。',
      law: '煙がまっすぐ上がって、そのまま空で止まってる。三日前の煙が、まだあそこにあるんだよ。',
      chaos: '窯を開けたら、炭に花が咲いてた。黒い花だよ。触ったら、まだ温かかった。',
      peace: '北が静かになって、窯の火がよく眠る。地面が揺れると、炭はみんな割れちまうからね。'
    },
    topics: [
      { label: '炭焼きの仕事について', text: '木を積んで、土をかぶせて、あとは五日、火を眠らせる。起こせば灰、眠らせ過ぎれば生木。番をしてるだけの仕事さ。' },
      { label: '灯守の村について', text: '街道を東へ行って、南へ折れた所だ。ここの薪も炭も、あの村の灯になる。だから灯守は、こっちへ足を向けて寝ないそうだよ。' }
    ],
    farewell: '火の気のあるうちに、またおいで。'
  },

  // ---- 轍の集落 ----

  wheelwright: {
    name: 'ラーデ', role: '車輪直し', model: 'smith', dye: { cloth: 0x4a4f45, leather: 0x5b3a24 },
    stops: [
      { x: wheelRuts.x + 3.64, z: wheelRuts.z - 3.27, yaw: Math.PI + 0.18, pastime: 'work', stay: [14, 24] },
      { x: wheelRuts.x + 3.64, z: wheelRuts.z - 3.27, yaw: Math.PI + 0.18, pastime: 'idle', stay: [6, 11] }
    ],
    greeting: {
      even: 'ちょいと待ってくれ、輪が冷めちまう。……よし。で、直すのは車輪か、足か?',
      law: 'どの車輪も、測ったみたいに真ん丸でな。直す所がない。ありがたいが、こっちは干上がっちまう。',
      chaos: 'さっき直した輪が、もう歪んでる。俺の目が歪んだのかと思ったよ。',
      peace: '北へ向かう荷車が、ぽつぽつ通り始めた。窪の獣がいなくなったおかげだ。'
    },
    topics: [
      { label: '集落の名前について', text: '王国が石を運んだ頃の轍が、街道に残ってるのさ。深い所は手首まで入る。よく車輪が嵌まるもんで、俺はその溝に食わせてもらってるようなもんだ。' },
      { label: '街道の略奪者について', text: '西へ行った先で野営してる連中だ。盾を構えてる奴は、元は兵だった。舐めてかかるなよ。荷車は直せるが、人は直せん。' }
    ],
    farewell: '車輪が鳴いたら、早めに来な。'
  },
  innkeeper: {
    name: 'イルゼ', role: '荷宿の主', model: 'herbalist', dye: { cloth: 0x6f3f48, leather: 0x6d5a45 },
    stops: [
      { x: wheelRuts.x + 1, z: wheelRuts.z + 8.2, yaw: Math.PI, pastime: 'idle', stay: [12, 20] },
      { x: wheelRuts.x - 1.1, z: wheelRuts.z + 5.2, yaw: -0.55, pastime: 'idle', stay: [8, 14] },
      { x: wheelRuts.x - 7.4, z: wheelRuts.z + 5.8, yaw: 0.4, pastime: 'idle', stay: [8, 13] },
      // 荷宿に入って、炉の火を見る
      ...innDoor, innAisle,
      { ...inInn(-2.2, -1.05), yaw: INN.yaw + Math.PI, pastime: 'idle', stay: [14, 24] },
      innAisle, ...[...innDoor].reverse()
    ],
    greeting: {
      even: 'いらっしゃい、と言いたいけど、今夜は荷運びで一杯なんだ。水なら、井戸のを好きに飲んでいきな。',
      law: '粥が冷めないんだよ。朝よそった椀が、夕方まで湯気を立ててる。誰も、先に口を付けたがらなくてね。',
      chaos: '夜中に、空の荷車がひとりで庭を回ってた。朝になったら、ちゃんと元の所に停まってたけどね。',
      peace: '北で獣を仕留めた人がいるんだってね。……あんたかい? 道理で、いい顔をしてるよ。'
    },
    topics: [
      { label: '荷運びの人々について', text: '東からは鉄、西からは炭と薪。みんなここで一晩休んで、朝になったら発つんだ。荷が三日遅れたら、誰も口には出さずに、街道の先を見てるよ。' },
      { label: '夜の街道について', text: '日が落ちたら、街道の火を数えな。松明が一つ足りない晩は、その前に誰か立ってる。そういう晩は、戸を開けないことにしてる。' }
    ],
    farewell: '轍に足を取られないようにね。'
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
  /** 通り抜ける点を過ぎたとみなす距離 (m) */
  passDistance: 0.45,
  avoidance: { probe: 1.4, angles: [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7] },
  /** たどり着けないまま、次の場所へ向かうまでの時間 (秒) */
  patience: 24,
  activeDistance: 95,
  impulseDamping: 8
} as const
