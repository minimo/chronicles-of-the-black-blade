import type { Vec3Tuple } from '../types'

/** 一定間隔で記録した値を、時刻から補間して読む */
export function sampleTrack<T, R> (track: readonly T[], step: number, time: number, mix: (a: T, b: T, t: number) => R): R {
  const position = Math.min(track.length - 1, Math.max(0, time / step))
  const index = Math.min(track.length - 2, Math.floor(position))
  return mix(track[index]!, track[index + 1]!, position - index)
}

export const mixNumber = (a: number, b: number, t: number) => a + (b - a) * t
export const mixTuple = (a: readonly number[], b: readonly number[], t: number): Vec3Tuple =>
  [mixNumber(a[0]!, b[0]!, t), mixNumber(a[1]!, b[1]!, t), mixNumber(a[2]!, b[2]!, t)]
