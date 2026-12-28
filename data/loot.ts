import type { ItemId } from './items'
import type { EnemyKind } from './world'

export interface Loot {
  /** 金貨の範囲。人でない敵は金貨を持たない */
  gold: { min: number, max: number } | null
  /** 落とす品物と、落とす割合 (0 から 1)。それぞれを別々に決める */
  items: readonly { id: ItemId, chance: number, count?: number }[]
  /** 倒れた所から、品物が落ちる所までの距離の範囲 (m)。亡骸の下に隠れないようにする */
  scatter: { from: number, to: number }
}

/** 地面に落ちている1つ。品物は1つずつ、金貨はまとめて1つに数える */
export interface LootPiece {
  id: ItemId | 'gold'
  count: number
}

/** 倒した敵が落とす物。獣と亡霊は体の一部や残した物を必ず落とし、商人に売って金貨に換える */
export const LOOT: Record<EnemyKind, Loot> = {
  hound: { gold: null, items: [{ id: 'houndPelt', chance: 1 }, { id: 'houndTail', chance: 0.4 }], scatter: { from: 0.8, to: 1.2 } },
  marauder: {
    gold: { min: 12, max: 20 },
    items: [{ id: 'potion', chance: 0.2 }, { id: 'silverClasp', chance: 0.35 }, { id: 'steelSword', chance: 0.04 }, { id: 'wardenShield', chance: 0.06 }, { id: 'ironScrap', chance: 0.5 }],
    scatter: { from: 0.8, to: 1.3 }
  },
  wraith: { gold: null, items: [{ id: 'wraithAsh', chance: 1 }, { id: 'shimmerDrop', chance: 0.25 }], scatter: { from: 0.3, to: 0.8 } },
  // 亡骸が消えずに残り、人を通さない
  beast: { gold: null, items: [{ id: 'beastHorn', chance: 1 }, { id: 'beastFang', chance: 1, count: 2 }], scatter: { from: 3, to: 3.7 } }
}

/** 地面に落ちた物の扱い */
export const DROPS = {
  /** 拾わずに残しておける数。超えると、古い物から消える */
  limit: 60,
  /** 弧を描いて落ちるまでの時間 (秒) と、飛び出す高さ、弧の膨らみ (m) */
  toss: { duration: 0.5, from: 0.6, arc: 0.6 },
  /** 一度に落ちる物どうしの、向きの開きとばらつき (rad) */
  fan: { step: 0.75, jitter: 0.3 },
  /** 落ちる所を、壁や崖の手前に収める。一歩ずつ進め、太さ radius の物が通れないか、段差が rise を超えたら止める (m) */
  path: { stride: 0.3, radius: 0.18, rise: 0.6 },
  /** 形を描く距離 (m)。これより遠くでは、きらめきだけが見える */
  viewDistance: 50,
  /**
   * 離れた所から見つけるための、きらめき。count は1つの物に出す粒の数、spread は散らばる幅 (m)、
   * size は大きさ (m) で、遠くでも画面の高さに対する割合 minimum より小さくしない。
   * 主人公から near の間で消え、far の間で見えなくなる (m)
   */
  glint: { count: 4, spread: 0.45, size: 0.3, minimum: 0.02, maximum: 0.05, near: [2.5, 6], far: [80, 110], color: 0xffdfa6, brightness: 2.6 },
  /**
   * 拾った物が、浮いてから主人公へ吸い込まれる動き。duration は時間 (秒)、chest は着く所の足元からの高さ、
   * lift と swing は途中で浮く高さと、脇へ膨らむ幅 (m)、spin は回る量 (rad)。時間に対する割合 shrink の間に縮み切る
   */
  pull: { duration: 0.22, chest: 1.15, lift: 0.3, swing: 0.35, spin: 7, shrink: [0.55, 1] }
} as const
