import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, PlaneGeometry, ShaderMaterial, type Camera
} from 'three'
import { EFFECTS } from '../../data/effects'
import { MAGIC, SPELLS } from '../../data/magic'
import { ORB } from '../../data/wraith'
import type { CombatEvent } from '../systems/combatEvents'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'

const VERTEX = `
  varying vec2 vUv;
  void main () {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`

const NOISE = `
  float hash (vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise (vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }`

/** 揺らめく魔力の塊 */
const ORB_FRAGMENT = `
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uSeed;
  ${NOISE}
  void main () {
    float r = length(vUv);
    float angle = atan(vUv.y, vUv.x);
    float lick = noise(vec2(angle * 2.5 + uSeed, uTime * 5.0 + r * 2.0)) * 0.6 + noise(vec2(angle * 5.0 - uSeed, uTime * 8.0)) * 0.4;
    float core = smoothstep(0.34, 0.05, r);
    float shell = smoothstep(0.62 + lick * 0.34, 0.12, r);
    float halo = pow(max(0.0, 1.0 - r), 3.0);
    vec3 color = mix(uColor, vec3(1.0), core * 0.85) * (core * 3.4 + shell * 1.15 + halo * 0.7);
    gl_FragColor = vec4(color, 1.0);
  }`

/** 広がる衝撃の壁。上へ立ちのぼる揺らぎが、縁に向かって消える */
const RING_FRAGMENT = `
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform float uProgress;
  ${NOISE}
  void main () {
    float around = vUv.x * 21.0;
    float up = vUv.y * 0.5 + 0.5;
    float lick = noise(vec2(around * 1.5, up * 2.0 - uProgress * 7.0)) * 0.6 + noise(vec2(around * 4.0, up * 5.0 - uProgress * 13.0)) * 0.4;
    float flame = smoothstep(up - 0.12, up + 0.35, lick * (1.15 - uProgress * 0.4)) * smoothstep(0.0, 0.12, up);
    float foot = exp(-up * 9.0) * 0.8;
    float fade = (1.0 - uProgress) * (1.0 - uProgress);
    gl_FragColor = vec4(uColor * (flame * 0.8 + foot * 0.6) * fade * 1.5, 1.0);
  }`

interface Ring {
  mesh: Mesh<CylinderGeometry, ShaderMaterial>
  age: number
}

/** 主人公の体に光源がめり込むと白く飛ぶため、頭の上から照らす (m) */
const OVERHEAD = 2.5

type OrbMesh = Mesh<PlaneGeometry, ShaderMaterial>

/** 一時的に光る所 */
interface Glow {
  position: Vec3
  age: number
  life: number
  rising: boolean
  color: number
  strength: number
}

/** 飛んでいる魔力の塊の位置と、詠唱中の左手に溜まる光 */
export interface MagicScene {
  orbs: readonly Vec3[]
  bolts: readonly Vec3[]
  charge: { position: Vec3, color: number, ratio: number } | null
}

/** 亡霊と主人公の魔力の見た目。飛ぶ塊、溜めと解放の光、広がる輪 */
export class MagicEffects {
  readonly object = new Group()
  private readonly orbs: OrbMesh[]
  private readonly bolts: OrbMesh[]
  private readonly charge: OrbMesh
  private readonly rings: Ring[]
  private nextRing = 0
  private glows: Glow[] = []

  constructor () {
    const color = { value: new Color(EFFECTS.colors.magic) }
    const shared = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, vertexShader: VERTEX } as const
    const { orbSize, ring } = EFFECTS.magic
    const orb = new PlaneGeometry(orbSize, orbSize)
    const createOrb = (tint: number, seed: number): OrbMesh => new Mesh(orb, new ShaderMaterial({
      ...shared, fragmentShader: ORB_FRAGMENT, uniforms: { uColor: { value: new Color(tint) }, uTime: { value: 0 }, uSeed: { value: seed } }
    }))
    this.orbs = Array.from({ length: ORB.pool }, (_, i) => createOrb(EFFECTS.colors.magic, i * 3.7))
    this.bolts = Array.from({ length: MAGIC.bolt.pool }, (_, i) => createOrb(EFFECTS.colors.spells.bolt, i * 5.3 + 1))
    this.charge = createOrb(EFFECTS.colors.spells.bolt, 2.2)
    const wall = new CylinderGeometry(1, 0.94, ring.height, 48, 1, true).translate(0, ring.height / 2, 0)
    this.rings = Array.from({ length: ring.pool }, () => ({
      mesh: new Mesh(wall, new ShaderMaterial({
        ...shared, fragmentShader: RING_FRAGMENT, uniforms: { uColor: color, uProgress: { value: 1 } }
      })),
      age: Infinity
    }))
    this.object.add(...this.orbs, ...this.bolts, this.charge, ...this.rings.map(({ mesh }) => mesh))
    this.object.traverse((node) => { if (node !== this.object) node.visible = false })
  }

  handle (event: CombatEvent): void {
    const { magic, spells, altars, gold } = EFFECTS.colors
    const glow = (color: number, life: number, strength = 1, lift = 0, rising = false) => {
      const { x, y, z } = event.position
      this.glows.push({ position: { x, y: y + lift, z }, age: 0, life, rising, color, strength })
    }
    switch (event.type) {
      case 'gather': glow(magic, event.seconds, 1, 1.3, true); break
      case 'chant': glow(spells[event.spell], SPELLS[event.spell].castTime, 0.55, OVERHEAD, true); break
      case 'orbBurst':
      case 'shock': glow(magic, 0.4, 1.2); break
      case 'boltBurst': glow(spells.bolt, 0.4, 1.3); break
      case 'barrier': glow(spells.barrier, 0.7, 0.9, OVERHEAD); break
      case 'absorb': glow(spells.barrier, 0.35, 0.7, OVERHEAD); break
      case 'heal': glow(spells.heal, 0.9, 0.8, OVERHEAD); break
      case 'pray': glow(altars[event.altar], 1.8, 1.2, OVERHEAD); break
      case 'openChest': glow(gold, 1.6, 0.6, 0.6); break
    }
    if (event.type !== 'shock') return
    const ring = this.rings[this.nextRing]!
    this.nextRing = (this.nextRing + 1) % this.rings.length
    ring.age = 0
    ring.mesh.position.set(event.position.x, event.position.y - 1.1, event.position.z)
  }

  update (dt: number, { orbs, bolts, charge }: MagicScene, camera: Camera, time: number): void {
    const show = (mesh: OrbMesh, position: Vec3 | undefined, size: number): void => {
      mesh.visible = position !== undefined
      if (!position) return
      mesh.position.set(position.x, position.y, position.z)
      mesh.quaternion.copy(camera.quaternion)
      mesh.scale.setScalar(size)
      mesh.material.uniforms.uTime!.value = time
    }
    this.orbs.forEach((mesh, i) => show(mesh, orbs[i], 1))
    this.bolts.forEach((mesh, i) => show(mesh, bolts[i], EFFECTS.magic.boltSize))
    show(this.charge, charge?.position, 0.12 + (charge?.ratio ?? 0) * 0.5)
    if (charge) this.charge.material.uniforms.uColor!.value.set(charge.color)
    for (const ring of this.rings) {
      ring.age += dt
      const progress = ring.age / EFFECTS.magic.ring.life
      ring.mesh.visible = progress < 1
      ring.mesh.material.uniforms.uProgress!.value = Math.min(1, progress)
      // 広がり始めを速くし、弾けた勢いを出す
      const spread = 0.25 + (EFFECTS.magic.ring.radius - 0.25) * (1 - (1 - Math.min(1, progress)) ** 2.4)
      ring.mesh.scale.set(spread, 1, spread)
    }
    this.glows.forEach((glow) => { glow.age += dt })
    this.glows = this.glows.filter((glow) => glow.age < glow.life)
  }

  lights ({ orbs, bolts }: Pick<MagicScene, 'orbs' | 'bolts'>): LightSource[] {
    const { intensity, distance } = EFFECTS.magic.light
    const at = (position: Vec3, color: number, strength: number): LightSource => ({
      position, color, intensity: intensity * strength, distance, flicker: 0.15
    })
    const { magic, spells } = EFFECTS.colors
    return [
      ...orbs.map((position) => at(position, magic, 1)),
      ...bolts.map((position) => at(position, spells.bolt, 1)),
      ...this.glows.map(({ position, age, life, rising, color, strength }) =>
        at(position, color, strength * (rising ? age / life : 1 - age / life)))
    ]
  }
}
