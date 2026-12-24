export type SpellId = 'bolt' | 'barrier' | 'heal'

export interface SpellData {
  name: string
  description: string
  cost: number
  /** 唱え始めてから効果が出るまで、動作全体の終わり、ほかの行動へ移れる時刻 (秒)。castTime は演技に合わせてある */
  castTime: number
  duration: number
  cancelFrom: number
  /** 効果が出てから、同じ魔術をまた唱えられるまで (秒) */
  cooldown: number
}

export const SPELLS: Record<SpellId, SpellData> = {
  bolt: {
    name: '魔力の弾丸', description: '左手に集めた揺らぎの塊を撃ち出す。',
    cost: 16, castTime: 0.42, duration: 0.95, cancelFrom: 0.6, cooldown: 1.2
  },
  barrier: {
    name: '防御の障壁', description: 'しばらくの間、受ける傷を半分にする。',
    cost: 28, castTime: 0.6, duration: 1.3, cancelFrom: 0.9, cooldown: 18
  },
  heal: {
    name: '精霊の癒やし', description: '剣を掲げ、土地の精霊に傷をふさいでもらう。',
    cost: 36, castTime: 1.15, duration: 1.6, cancelFrom: 1.3, cooldown: 10
  }
}
export const SPELL_ORDER: readonly SpellId[] = ['bolt', 'barrier', 'heal']

export const MAGIC = {
  maxMana: 100,
  /** 1秒ごとに戻る魔力と、使ってから戻り始めるまでの時間 (秒) */
  regen: 2.6,
  regenDelay: 1.5,
  bolt: {
    damage: 26,
    speed: 23,
    radius: 0.24,
    /** 当たらなければ消えるまでの時間 (秒) */
    life: 1.5,
    pool: 4,
    knockback: 3,
    stagger: 0.45,
    /** 撃つときの左手の位置。左、上、前 (m) */
    muzzle: [0.22, 1.36, 0.72],
    /** 狙う敵を探す距離 (m) と、カメラの向きから左右の角度 (rad) */
    aim: { distance: 28, angle: 0.55 },
    /** 狙った敵へ曲がる速さ (rad/s) と、狙う高さ (m) */
    turnRate: 2.6,
    aimHeight: 0.85,
    /** 唱えている間に、狙いへ体を向ける速さ (rad/s) */
    faceRate: 10
  },
  barrier: { duration: 9, reduction: 0.5 },
  heal: { amount: 42 }
} as const
