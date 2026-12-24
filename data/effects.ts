export const EFFECTS = {
  sparks: { pool: 160, perHit: 14, perGuard: 20, perDeflect: 44, life: 0.36, speed: 6.5, gravity: 13, size: 0.028 },
  flash: { pool: 8, life: 0.12, size: 0.5 },
  trail: { segments: 18, time: 0.11, opacity: 0.5 },
  hitFlashTime: 0.13,
  /** 土煙。count は地響き1回あたりの数 */
  dust: { pool: 72, count: 9, heavyCount: 22, life: 1.5, rise: 0.75, spread: 2.4, size: 1.1 },
  /** 走る足元に立つ小さな土煙。from はこの強さから、size は粒の大きさ (m) */
  footDust: { from: 0.55, size: 0.3, spread: 0.5, life: 0.6, beastCount: 3 },
  /** 魔力の塊と、弾ける輪 */
  magic: {
    orbSize: 0.95, boltSize: 0.72, burstSparks: 26, ring: { pool: 3, life: 0.55, radius: 3.3, height: 1.5 },
    light: { intensity: 16, distance: 9 }
  },
  /** 流れる光の粒。size は粒の大きさ (m) */
  wisps: { pool: 260, size: 0.075, brightness: 1.9 },
  /** 障壁の膜の大きさ (m) と、切れる前に明滅を始める時間 (秒) */
  barrier: { radius: 0.85, height: 1.18, center: 0.95, warning: 1.6 },
  /** 加護を受けている間、体から立ちのぼる粒の間隔 (秒) */
  boonInterval: 0.16,
  shake: { hit: 0.006, heavyHit: 0.013, guard: 0.008, deflect: 0.015, hurt: 0.02, roar: 0.026, stomp: 0.012, beastStep: 0.0035, range: 34, damping: 11, frequency: 46 },
  colors: { spark: 0xffb765, guardSpark: 0xcfe0f2, deflectSpark: 0xffe3a0, trail: 0xbfd0de, foeTrail: 0xd8b9a0, magic: 0x8fd0ff, dust: 0x6b6153, flash: 0xffe2b0,
    spells: { bolt: 0xffc163, barrier: 0x9fcdff, heal: 0xa9e88a },
    altars: { law: 0xdfeaff, chaos: 0xa957ff }, soul: 0xe0263c, gold: 0xffcf72, ember: 0xffb27a
  }
} as const
