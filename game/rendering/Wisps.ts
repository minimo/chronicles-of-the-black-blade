import { AdditiveBlending, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Points, ShaderMaterial, Vector3 } from 'three'
import { EFFECTS } from '../../data/effects'
import { smoothstep, TAU } from '../core/math'
import type { Vec3 } from '../types'

interface Wisp {
  from: Vector3
  /** 流れ着く先。null なら主人公の胸へ向かい、動けば追いかける */
  to: Vector3 | null
  /** 途中で膨らむ向き */
  bend: Vector3
  age: number
  life: number
  size: number
  color: Color
}

export interface WispStream {
  from: Vec3
  /** 流れ着く先。省くと主人公へ集まる */
  to?: Vec3
  color: number
  count: number
  /** 湧き出す範囲の半径 (m) と、1粒が流れる時間 (秒) */
  spread: number
  life: number
  /** 粒の出る時刻をばらつかせる幅 (秒) */
  stagger?: number
  size?: number
  /** 途中で膨らむ大きさ (m) */
  swirl?: number
}

/** 揺らぎや精霊の光。弧を描いて流れる粒を、まとめて1回で描く */
export class Wisps {
  readonly object: Points<BufferGeometry, ShaderMaterial>
  private readonly wisps: Wisp[] = Array.from({ length: EFFECTS.wisps.pool }, () => ({
    from: new Vector3(), to: null, bend: new Vector3(), age: 0, life: 0, size: 1, color: new Color()
  }))
  private next = 0
  private readonly place = new Vector3()

  constructor () {
    const { pool } = EFFECTS.wisps
    const geometry = new BufferGeometry()
    for (const [name, size] of [['position', 3], ['tone', 3], ['size', 1]] as const) {
      geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(pool * size), size).setUsage(DynamicDrawUsage))
    }
    this.object = new Points(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uScale: { value: 1 } },
      vertexShader: `
        attribute vec3 tone;
        attribute float size;
        varying vec3 vTone;
        void main () {
          vTone = tone;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = size <= 0.0 ? 0.0 : clamp(size * 900.0 / -view.z, 1.5, 48.0);
        }`,
      fragmentShader: `
        varying vec3 vTone;
        void main () {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float halo = max(0.0, 1.0 - r);
          gl_FragColor = vec4(vTone * (halo * halo + smoothstep(0.3, 0.0, r) * 1.6), 1.0);
        }`
    }))
    this.object.frustumCulled = false
  }

  stream ({ from, to, color, count, spread, life, stagger = 0, size = 1, swirl = 0.5 }: WispStream): void {
    for (let i = 0; i < count; i++) {
      const wisp = this.wisps[this.next]!
      this.next = (this.next + 1) % this.wisps.length
      const angle = Math.random() * TAU
      const away = Math.sqrt(Math.random()) * spread
      wisp.from.set(from.x + Math.sin(angle) * away, from.y + (Math.random() - 0.5) * spread * 0.6, from.z + Math.cos(angle) * away)
      wisp.to = to
        ? new Vector3(to.x + (Math.random() - 0.5) * spread, to.y + Math.random() * 0.4, to.z + (Math.random() - 0.5) * spread)
        : null
      wisp.bend.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(swirl * 2)
      // 年齢を負にして、出る時刻をずらす
      wisp.age = -Math.random() * stagger
      wisp.life = life * (0.75 + Math.random() * 0.5)
      wisp.size = size * (0.6 + Math.random() * 0.7)
      wisp.color.set(color)
    }
  }

  /** chest は主人公の胸の位置 */
  update (dt: number, chest: Vec3): void {
    const { position, tone, size } = this.object.geometry.attributes
    let alive = false
    this.wisps.forEach((wisp, i) => {
      if (wisp.life > 0) wisp.age += dt
      const t = wisp.age / wisp.life
      if (wisp.life <= 0 || t < 0 || t >= 1) {
        if (t >= 1) wisp.life = 0
        alive ||= wisp.life > 0
        size!.setX(i, 0)
        return
      }
      alive = true
      const eased = t * t * (3 - 2 * t)
      const { place } = this
      if (wisp.to) place.copy(wisp.to)
      else place.set(chest.x, chest.y, chest.z)
      place.lerpVectors(wisp.from, place, eased).addScaledVector(wisp.bend, Math.sin(t * Math.PI))
      position!.setXYZ(i, place.x, place.y, place.z)
      const glow = smoothstep(0, 0.18, t) * smoothstep(1, 0.72, t) * EFFECTS.wisps.brightness
      tone!.setXYZ(i, wisp.color.r * glow, wisp.color.g * glow, wisp.color.b * glow)
      size!.setX(i, wisp.size * EFFECTS.wisps.size)
    })
    this.object.visible = alive
    if (!alive) return
    for (const attribute of [position!, tone!, size!]) attribute.needsUpdate = true
  }
}
