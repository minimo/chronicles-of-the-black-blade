import {
  Color, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3, type Camera
} from 'three'
import { EFFECTS } from '../../data/effects'
import type { Vec3 } from '../types'
import { ATMOSPHERE } from './atmosphere'

interface Puff {
  position: Vector3
  velocity: Vector3
  life: number
  duration: number
  size: number
}

interface PuffStyle {
  life: number
  rise: number
  spread: number
  size: number
  /** 中心から離して出す割合 */
  away: number
}

/** 重い足音や衝突で舞い上がる土煙。使い回しの板をカメラへ向けて描く */
export class DustCloud {
  readonly object: InstancedMesh<PlaneGeometry, ShaderMaterial>
  private readonly puffs: Puff[]
  private readonly fade: InstancedBufferAttribute
  private next = 0
  private readonly matrix = new Matrix4()
  private readonly scale = new Vector3()

  constructor () {
    const { pool } = EFFECTS.dust
    this.puffs = Array.from({ length: pool }, () => ({
      position: new Vector3(), velocity: new Vector3(), life: 0, duration: 1, size: 1
    }))
    const geometry = new PlaneGeometry(1, 1)
    this.fade = new InstancedBufferAttribute(new Float32Array(pool), 1)
    geometry.setAttribute('fade', this.fade)
    this.object = new InstancedMesh(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uShade: ATMOSPHERE.shade, uColor: { value: new Color(EFFECTS.colors.dust) } },
      vertexShader: `
        attribute float fade;
        varying float vFade;
        varying vec2 vUv;
        varying float vSeed;
        void main () {
          vUv = uv - 0.5;
          vFade = fade;
          vSeed = float(gl_InstanceID) * 1.7;
          gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uShade;
        varying float vFade;
        varying vec2 vUv;
        varying float vSeed;
        float hash (vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise (vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
        }
        void main () {
          float lumps = noise(vUv * 5.0 + vSeed) * 0.6 + noise(vUv * 11.0 + vSeed) * 0.4;
          float body = smoothstep(0.5, 0.12, length(vUv) + (lumps - 0.5) * 0.35);
          gl_FragColor = vec4(uColor * uShade * mix(0.55, 1.0, lumps), body * vFade * 0.5);
        }`
    }), pool)
    this.object.frustumCulled = false
  }

  /** 走る足が蹴り上げた、小さな土煙 */
  kick (at: Vec3): void {
    const { life, spread, size } = EFFECTS.footDust
    this.puff(at, 1, { life, spread, size, rise: 0.35, away: 0.1 })
  }

  puff (at: Vec3, count: number, { life, rise, spread, size, away: distance }: PuffStyle = { ...EFFECTS.dust, away: 1 }): void {
    for (let i = 0; i < count; i++) {
      const puff = this.puffs[this.next]!
      this.next = (this.next + 1) % this.puffs.length
      const angle = Math.random() * Math.PI * 2
      const away = (0.3 + Math.random() * 0.9) * distance
      puff.position.set(at.x + Math.sin(angle) * away, at.y + (0.15 + Math.random() * 0.25) * Math.min(1, size), at.z + Math.cos(angle) * away)
      const speed = spread * (0.4 + Math.random() * 0.6)
      puff.velocity.set(Math.sin(angle) * speed, rise * (0.4 + Math.random()), Math.cos(angle) * speed)
      puff.duration = puff.life = life * (0.6 + Math.random() * 0.4)
      puff.size = size * (0.7 + Math.random() * 0.6)
    }
  }

  update (dt: number, camera: Camera): void {
    this.puffs.forEach((puff, i) => {
      puff.life -= dt
      const left = Math.max(0, puff.life / puff.duration)
      this.fade.array[i] = left * Math.min(1, (1 - left) * 8)
      if (left > 0) {
        puff.velocity.multiplyScalar(Math.exp(-2.6 * dt))
        puff.position.addScaledVector(puff.velocity, dt)
      }
      this.scale.setScalar(left > 0 ? puff.size * (0.6 + (1 - left) * 1.6) : 0)
      this.object.setMatrixAt(i, this.matrix.compose(puff.position, camera.quaternion, this.scale))
    })
    this.fade.needsUpdate = true
    this.object.instanceMatrix.needsUpdate = true
  }
}
