export const EFFECTS = {
  sparks: { pool: 160, perHit: 14, perGuard: 20, life: 0.36, speed: 6.5, gravity: 13, size: 0.028 },
  flash: { pool: 8, life: 0.12, size: 0.5 },
  trail: { segments: 18, time: 0.11, opacity: 0.5 },
  hitFlashTime: 0.13,
  shake: { hit: 0.006, heavyHit: 0.013, guard: 0.008, hurt: 0.02, damping: 11, frequency: 46 },
  colors: { spark: 0xffb765, guardSpark: 0xcfe0f2, trail: 0xbfd0de, flash: 0xffe2b0 }
} as const
