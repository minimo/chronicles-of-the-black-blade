import type { AltarId } from './balance'
import type { SpellId } from './magic'
import { ALTARS } from './places'
import type table from './soundBank.json'
import { SITES, type EnemyKind } from './world'

/** 束にまとめた音の名前。tools/assets/build_sounds.py が作る */
export type CueName = keyof typeof table.cues

/** 足音を立てる者。敵は種類の名前をそのまま使う */
export type Walker = 'hero' | 'villager' | 'hound' | 'marauder' | 'beast' | 'cattle' | 'flock' | 'fowl'
/** 足元の地面の種類 */
export type Ground = 'grass' | 'leaves' | 'dirt' | 'stone'

export const AUDIO = {
  /** 音が届く距離 (m) */
  range: { near: 26, step: 20, beastStep: 55, far: 90 },
  /** 左右への振り分けの強さと、それが効き始める距離 (m) */
  pan: { width: 0.72, near: 2.5 },
  /** 遠い音をこもらせる。離れきった所で残す高さの上限 (Hz) */
  muffle: { open: 17000, far: 1500 },
  /** 同時に鳴らす数の上限。足音はその手前で止め、戦闘の音に空きを残す */
  voices: { limit: 48, steps: 26 },
  /** ポーズ中に残す、環境音と音楽の割合 */
  paused: 0.35,
  smoothing: 0.4,

  steps: {
    /** 歩く者ごとの大きさと、力いっぱい走ったときに足す割合 */
    walkers: {
      hero: { cue: null, gain: 0.3, effort: 0.8, rate: 1 },
      villager: { cue: null, gain: 0.18, effort: 0.4, rate: 1.04 },
      marauder: { cue: null, gain: 0.28, effort: 0.8, rate: 0.92 },
      hound: { cue: 'stepPaw', gain: 0.13, effort: 0.9, rate: 1.1 },
      beast: { cue: 'stepHuge', gain: 0.5, effort: 0.6, rate: 1 },
      cattle: { cue: null, gain: 0.2, effort: 0.8, rate: 0.68 },
      flock: { cue: null, gain: 0.09, effort: 0.9, rate: 1.25 },
      fowl: { cue: 'stepPaw', gain: 0.03, effort: 0.8, rate: 1.7 }
    },
    /** 地面ごとの音。under は下に薄く重ねる音 */
    grounds: {
      grass: { cue: 'stepGrass', gain: 0.75, rate: 0.9, under: { cue: 'stepDirt', gain: 0.35 } },
      leaves: { cue: 'stepGrass', gain: 1.05, rate: 0.78, under: { cue: 'stepDirt', gain: 0.5 } },
      dirt: { cue: 'stepDirt', gain: 1, rate: 0.96, under: null },
      stone: { cue: 'stepStone', gain: 1, rate: 0.94, under: null }
    },
    /** 主人公の革帯や鎖の擦れる音。足音に対する割合 */
    wear: { leather: 0.4, mail: 0.55 }
  },

  /** 風。高い所と開けた所で強く、林の中で弱い */
  wind: { base: 0.17, height: 0.012, maxHeight: 0.18, woods: 0.55, gust: 0.45, gustPeriod: 17 },
  /** 隙間を抜ける風の音。広さの内側で聞こえる */
  whistle: { gain: 0.16, high: 0.012, from: 9 },
  /** 火の音。同時に鳴らす数、届く距離 (m)、焚き火、たいまつ、家の炉の大きさ */
  fire: { voices: 3, range: 17, campfire: 0.62, torch: 0.2, hearth: 0.24 },

  /** 石に囲まれた場所。残響を足し、低い持続音の曲に替える */
  halls: [
    { x: 0, z: -8, radius: 26, echo: 0.3 },
    { ...SITES.fort, radius: 17, echo: 0.16 },
    { ...SITES.lair, radius: 34, echo: 0.24 },
    { x: ALTARS.chaos.x, z: ALTARS.chaos.z, radius: 24, echo: 0.2 }
  ],
  /** open は、開けた所でも岩壁から返ってくるわずかな響き */
  echo: { seconds: 1.7, fade: 8, open: 0.05 },

  /** 弦の音を録った高さ (Hz)。ほかの高さは、速さを変えて鳴らす */
  string: 220,
  /** 斬られた敵が声を上げる割合。重い一撃では必ず上げる。倒れたときは、最期の声だけにする */
  cry: 0.55,

  music: {
    /** 曲ごとの大きさ */
    gain: { wander: 0.42, depths: 0.6, battle: 0.5 },
    /** 切り替わりの早さ (秒)。戦いには早く入り、ゆっくり抜ける */
    enter: { wander: 5, depths: 4, battle: 0.9 },
    leave: 3.5,
    /** 戦いが終わったとみなすまでの時間 (秒) と、気づかれたとみなす距離 (m) */
    calmAfter: 5,
    threat: 34,
    /** 旅の曲は鳴りやませ、しばらく風の音だけにする。鳴らす時間と休む時間 (秒) */
    wander: { play: 125, rest: 70 },
    /** 小競り合いでは曲をこもらせる。敵1体ごとに開き、青銅喰いでは最後まで開く (Hz) */
    battle: { closed: 520, perFoe: 650, open: 15000 }
  }
} as const

/** 重ねて鳴らす音の1枚。rate は速さと高さ、delay は遅れ (秒) */
export interface Layer {
  cue: CueName
  gain: number
  rate?: number
  delay?: number
}

/** 弦を弾く音。note は高さ (Hz)。高さは毎回変えない */
export interface Note {
  note: number
  gain: number
  delay?: number
}

/** 音を順に重ねる。間隔をあけて弾く弦 */
const strings = (gain: number, notes: readonly number[], gap: number, from = 0): Note[] =>
  notes.map((note, i) => ({ note, gain, delay: from + i * gap }))

/** 出来事ごとの音 */
export const SOUNDS = {
  swing: [{ cue: 'whoosh', gain: 0.45 }, { cue: 'blade', gain: 0.1 }],
  swingHeavy: [{ cue: 'heave', gain: 0.8 }, { cue: 'blade', gain: 0.16, rate: 0.85 }],
  hit: [{ cue: 'cut', gain: 1.5 }],
  hitHeavy: [{ cue: 'cleave', gain: 2.1 }],
  guard: [{ cue: 'block', gain: 1.4 }],
  deflect: [{ cue: 'parry', gain: 1.9 }],
  guardBreak: [{ cue: 'shatter', gain: 1.8 }],
  hurt: [{ cue: 'cut', gain: 1.1, rate: 0.82 }, { cue: 'cleave', gain: 0.9, rate: 0.95 }, { cue: 'gear', gain: 0.35, delay: 0.04 }],
  dodge: [{ cue: 'roll', gain: 0.5 }, { cue: 'whoosh', gain: 0.2, rate: 0.75 }],
  draw: [{ cue: 'draw', gain: 0.5 }],
  sheathe: [{ cue: 'sheathe', gain: 0.42, delay: 0.14 }],
  heal: [{ cue: 'bottle', gain: 0.4 }, { cue: 'gulp', gain: 0.45, delay: 0.18 }, { cue: 'whisper', gain: 0.16, delay: 0.3, rate: 1.2 }],
  death: [{ cue: 'cleave', gain: 0.8, rate: 0.8 }, { cue: 'gear', gain: 0.6, rate: 0.85, delay: 0.5 }, { cue: 'stepHuge', gain: 0.5, delay: 0.52 }, { note: 82, gain: 0.5, delay: 0.3 }],
  /** 魔力の塊が飛ぶ、弾ける。地を這う衝撃 */
  orb: [{ cue: 'orb', gain: 0.5 }],
  orbBurst: [{ cue: 'burst', gain: 0.7, rate: 0.92 }, { cue: 'mistHide', gain: 0.4 }],
  shock: [{ cue: 'quake', gain: 1.1 }],
  roar: [{ cue: 'beastRoar', gain: 1.3 }],
  stomp: [{ cue: 'stepHuge', gain: 0.8 }],
  stompHeavy: [{ cue: 'stepHuge', gain: 1.5, rate: 0.78 }],
  bolt: [{ cue: 'bolt', gain: 0.75 }],
  boltBurst: [{ cue: 'burst', gain: 0.85 }],
  barrier: [{ cue: 'ward', gain: 0.6 }],
  absorb: [{ cue: 'absorb', gain: 0.7 }],
  barrierEnd: [{ cue: 'unravel', gain: 0.3 }],
  fizzle: [{ cue: 'unravel', gain: 0.25, rate: 1.5 }, { cue: 'mistHide', gain: 0.1, rate: 0.7 }],
  soul: [{ cue: 'soul', gain: 0.7 }],
  boonEnd: [{ cue: 'whisper', gain: 0.25, rate: 0.85 }, ...strings(0.25, [220, 147], 0.22)],
  rest: strings(0.5, [196, 147], 0.5),
  /** 錠が外れ、蓋がきしんで開く */
  openChest: [{ cue: 'latch', gain: 0.5 }, { cue: 'lid', gain: 0.6, delay: 0.12 }],
  openDoor: [{ cue: 'latch', gain: 0.24, rate: 1.1 }, { cue: 'doorOpen', gain: 0.4, delay: 0.06 }],
  closeDoor: [{ cue: 'doorClose', gain: 0.4 }, { cue: 'latch', gain: 0.18, rate: 0.95, delay: 0.76 }],
  read: [{ cue: 'paper', gain: 0.3 }, { note: 147, gain: 0.25, delay: 0.12 }],
  trade: [{ cue: 'coin', gain: 0.4 }],
  equip: [{ cue: 'gear', gain: 0.45 }, { cue: 'leather', gain: 0.3, delay: 0.05 }],
  /** 袋から出し、地面へ落とす */
  discard: [{ cue: 'pelt', gain: 0.3 }, { cue: 'stepDirt', gain: 0.3, rate: 0.8, delay: 0.24 }],
  /** 受け取った金貨と品物。倒した敵の落とし物は、袋へしまう音だけにする */
  gold: [{ cue: 'coin', gain: 0.35 }],
  loot: [{ cue: 'pelt', gain: 0.3 }],
  treasure: [{ cue: 'pelt', gain: 0.25 }, ...strings(0.4, [220, 294], 0.12, 0.14)],
  questActive: strings(0.45, [147, 220], 0.18, 0.1),
  questReady: strings(0.45, [220, 262, 294], 0.16, 0.1),
  questDone: strings(0.45, [147, 220, 262, 294], 0.17, 0.1)
} as const satisfies Record<string, readonly (Layer | Note)[]>

/** 斬った音に重ねる、相手の体の音 */
export const HIDES: Record<EnemyKind, Layer | null> = {
  hound: null,
  marauder: { cue: 'ironHide', gain: 0.6 },
  wraith: { cue: 'mistHide', gain: 0.8 },
  beast: { cue: 'bronzeHide', gain: 0.8 }
}

/** 敵の声。唸り、飛びかかり、斬られた声、最期。亡霊は斬られても声を上げない */
export const VOICES: Record<EnemyKind, { growl: Layer, lunge: Layer, hurt: Layer | null, foeDeath: Layer }> = {
  hound: {
    growl: { cue: 'houndGrowl', gain: 0.34 }, lunge: { cue: 'houndLunge', gain: 0.65 },
    hurt: { cue: 'houndHurt', gain: 0.5, delay: 0.03 }, foeDeath: { cue: 'houndDie', gain: 0.65 }
  },
  marauder: {
    growl: { cue: 'manHurt', gain: 0.32, rate: 0.85 }, lunge: { cue: 'manLunge', gain: 0.5 },
    hurt: { cue: 'manHurt', gain: 0.42, delay: 0.04 }, foeDeath: { cue: 'manDie', gain: 0.7 }
  },
  wraith: {
    growl: { cue: 'wraithCall', gain: 0.42 }, lunge: { cue: 'wraithCall', gain: 0.42 },
    hurt: null, foeDeath: { cue: 'wraithDie', gain: 0.7 }
  },
  beast: {
    growl: { cue: 'beastGrowl', gain: 0.8 }, lunge: { cue: 'beastGrowl', gain: 0.8 },
    hurt: { cue: 'beastHurt', gain: 0.6, delay: 0.05 }, foeDeath: { cue: 'beastDie', gain: 1.2 }
  }
}

/** 力を溜める音。放つ瞬間に合わせて長さを変えるので、短い魔術ほど高くなる */
export const GATHER_SOUND: Layer = { cue: 'rise', gain: 0.5 }
export const CHANT_SOUNDS: Record<SpellId, readonly Layer[]> = {
  bolt: [{ cue: 'rise', gain: 0.42 }],
  barrier: [{ cue: 'rise', gain: 0.42 }],
  heal: [{ cue: 'rise', gain: 0.3 }, { cue: 'whisper', gain: 0.4, delay: 0.3 }]
}

/** 法の祭壇は静かな弦と息、混沌の祭壇は底から上がるうなりで応える */
export const PRAYER_SOUNDS: Record<AltarId, readonly (Layer | Note)[]> = {
  law: [{ cue: 'whisper', gain: 0.4 }, ...strings(0.4, [147, 220, 294, 440], 0.2)],
  chaos: [{ cue: 'maw', gain: 0.8 }, { cue: 'soul', gain: 0.35, rate: 0.7 }]
}

/** 住人の仕事の音。鍛冶、薪割り、畑、水汲み、餌まきと洗濯 */
export const WORK_SOUNDS = {
  work: [{ cue: 'anvil', gain: 0.55 }],
  chop: [{ cue: 'chop', gain: 0.4 }],
  till: [{ cue: 'stepDirt', gain: 0.42, rate: 0.7 }, { cue: 'stepGrass', gain: 0.16, rate: 0.6, delay: 0.05 }],
  /** 濡れた縄が軸木を軋ませる */
  draw: [{ cue: 'creak', gain: 0.16 }, { cue: 'leather', gain: 0.2, rate: 0.5 }],
  other: [{ cue: 'stepGrass', gain: 0.14, rate: 1.7, delay: 0.35 }]
} as const satisfies Record<string, readonly Layer[]>
