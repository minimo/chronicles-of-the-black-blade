import { readFileSync } from 'node:fs'
import type { LivestockKind } from '../../data/livestock'
import { MotionSet } from '../../game/animation/MotionSet'

type MotionName = 'hero' | 'wolf' | 'marauder' | 'wraith' | 'beast' | 'merchant' | 'smith' | 'keeper' | 'herbalist' | LivestockKind

/** ゲームが読むものと同じ動きのファイルを、ディスクから読む */
export function loadMotions (name: MotionName): MotionSet {
  const file = readFileSync(new URL(`../../public/assets/motions/${name}.bin`, import.meta.url))
  return new MotionSet(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
}
