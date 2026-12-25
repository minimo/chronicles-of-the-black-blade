import { ALTARS } from './places'
import { SITES } from './world'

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
      beast: { cue: 'stepHuge', gain: 0.7, effort: 0.6, rate: 1 },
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
  echo: { seconds: 1.7, fade: 8 },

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
