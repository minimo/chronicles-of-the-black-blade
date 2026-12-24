export const EFFECTS = {
  sparks: { pool: 160, perHit: 14, perGuard: 20, life: 0.36, speed: 6.5, gravity: 13, size: 0.028 },
  flash: { pool: 8, life: 0.12, size: 0.5 },
  trail: { segments: 18, time: 0.11, opacity: 0.5 },
  hitFlashTime: 0.13,
  /** 土煙。count は地響き1回あたりの数 */
  dust: { pool: 72, count: 9, heavyCount: 22, life: 1.5, rise: 0.75, spread: 2.4, size: 1.1 },
  /** 魔力の塊と、弾ける輪 */
  magic: {
    orbSize: 0.95, burstSparks: 26, ring: { pool: 3, life: 0.55, radius: 3.3, height: 1.5 },
    light: { intensity: 16, distance: 9 }
  },
  shake: { hit: 0.006, heavyHit: 0.013, guard: 0.008, hurt: 0.02, roar: 0.026, stomp: 0.012, range: 34, damping: 11, frequency: 46 },
  colors: { spark: 0xffb765, guardSpark: 0xcfe0f2, trail: 0xbfd0de, foeTrail: 0xd8b9a0, magic: 0x8fd0ff, dust: 0x6b6153, flash: 0xffe2b0 }
} as const
