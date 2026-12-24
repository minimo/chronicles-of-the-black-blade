import { readFileSync } from 'node:fs'
import { MotionSet } from '../../game/animation/MotionSet'

/** ゲームが読むものと同じ動きのファイルを、ディスクから読む */
export function loadMotions (name: 'hero' | 'wolf' | 'marauder' | 'wraith' | 'beast' | 'merchant' | 'smith' | 'keeper' | 'herbalist'): MotionSet {
  const file = readFileSync(new URL(`../../public/assets/motions/${name}.bin`, import.meta.url))
  return new MotionSet(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
}
