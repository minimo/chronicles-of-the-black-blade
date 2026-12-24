import type { Vec3, Vec3Tuple } from '../types'

export const TAU = Math.PI * 2

export function clamp (value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lerp (a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function smoothstep (edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** フレームレートに依存しない指数減衰の補間 */
export function damp (current: number, target: number, rate: number, dt: number): number {
  return lerp(target, current, Math.exp(-rate * dt))
}

export function moveToward (current: number, target: number, maxDelta: number): number {
  return Math.abs(target - current) <= maxDelta
    ? target
    : current + Math.sign(target - current) * maxDelta
}

/** 角度を [-PI, PI] に正規化する */
export function wrapAngle (angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

export function lerpAngle (a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t
}

/** a1-a2 と b1-b2 の2線分が最も近づく点を求める */
export function closestSegmentPoints (a1: Vec3, a2: Vec3, b1: Vec3, b2: Vec3): { distance: number, onA: Vec3 } {
  const ux = a2.x - a1.x, uy = a2.y - a1.y, uz = a2.z - a1.z
  const vx = b2.x - b1.x, vy = b2.y - b1.y, vz = b2.z - b1.z
  const wx = a1.x - b1.x, wy = a1.y - b1.y, wz = a1.z - b1.z
  const a = ux * ux + uy * uy + uz * uz
  const e = vx * vx + vy * vy + vz * vz
  const f = vx * wx + vy * wy + vz * wz
  const c = ux * wx + uy * wy + uz * wz
  const b = ux * vx + uy * vy + uz * vz
  let s = 0
  let t = 0
  if (a < 1e-9) {
    t = e < 1e-9 ? 0 : clamp(f / e, 0, 1)
  } else if (e < 1e-9) {
    s = clamp(-c / a, 0, 1)
  } else {
    const denominator = a * e - b * b
    s = denominator > 1e-9 ? clamp((b * f - c * e) / denominator, 0, 1) : 0
    t = (b * s + f) / e
    if (t < 0) {
      t = 0
      s = clamp(-c / a, 0, 1)
    } else if (t > 1) {
      t = 1
      s = clamp((b - c) / a, 0, 1)
    }
  }
  const onA = { x: a1.x + ux * s, y: a1.y + uy * s, z: a1.z + uz * s }
  return {
    distance: Math.hypot(onA.x - b1.x - vx * t, onA.y - b1.y - vy * t, onA.z - b1.z - vz * t),
    onA
  }
}

/** 足元を原点とするローカル座標を、水平角と位置でワールド座標へ変換する */
export function localToWorld (local: Vec3Tuple, origin: Vec3, yaw: number): Vec3 {
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  return {
    x: origin.x + local[0] * cos + local[2] * sin,
    y: origin.y + local[1],
    z: origin.z - local[0] * sin + local[2] * cos
  }
}

/** シード付き乱数 (mulberry32)。地形や装飾を毎回同じ配置にする */
export function createRandom (seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash2 (x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** 2次元バリューノイズ。戻り値は [0, 1] */
export function valueNoise (x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const u = smoothstep(0, 1, x - ix)
  const v = smoothstep(0, 1, y - iy)
  return lerp(
    lerp(hash2(ix, iy), hash2(ix + 1, iy), u),
    lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), u),
    v
  )
}
