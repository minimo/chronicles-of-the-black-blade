import {
  AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, PlaneGeometry, PointLight, Points, ShaderMaterial, type IUniform
} from 'three'
import { RENDERING } from '../../data/rendering'
import { smoothstep, valueNoise } from '../core/math'
import type { Vec3 } from '../types'

const EMBERS = 26

const FLAME_VERTEX = `
  varying vec2 vUv;
  void main () {
    vUv = uv;
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // 縦軸は保ったまま、横だけカメラへ向ける
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    float size = length(modelMatrix[1].xyz);
    center.xyz += (vec3(position.x, 0.0, 0.0) + up * position.y) * size;
    gl_Position = projectionMatrix * center;
  }`

const FLAME_FRAGMENT = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uSeed;
  float hash (vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise (vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }
  float fbm (vec2 p) {
    return noise(p) * 0.5 + noise(p * 2.1 + 3.0) * 0.3 + noise(p * 4.3 + 7.0) * 0.2;
  }
  void main () {
    // 輪郭の補正で範囲の外へわずかに出た値は、べき乗で壊れるため丸める
    vec2 p = vec2(vUv.x * 2.0 - 1.0, clamp(vUv.y, 0.0, 1.0));
    float time = uTime * 1.9 + uSeed;
    p.x += (fbm(vec2(p.x * 1.6 + uSeed, p.y * 2.2 - time)) - 0.5) * 1.1 * p.y;
    float rough = fbm(vec2(p.x * 3.4, p.y * 3.0 - time * 1.5) + uSeed);
    float width = 0.62 * pow(1.0 - p.y, 0.75) * smoothstep(-0.06, 0.16, p.y);
    float body = 1.0 - smoothstep(width * 0.25, width + 0.02, abs(p.x) + (rough - 0.45) * 0.75 * p.y);
    body *= smoothstep(1.0, 0.72, p.y);
    float heat = body * (1.0 - p.y * 0.75) * (0.65 + rough * 0.7);
    vec3 color = mix(vec3(0.75, 0.09, 0.01), vec3(1.0, 0.42, 0.07), smoothstep(0.1, 0.5, heat));
    color = mix(color, vec3(1.0, 0.82, 0.42), smoothstep(0.5, 1.0, heat));
    gl_FragColor = vec4(color * heat * 6.5, 1.0);
  }`

const EMBER_VERTEX = `
  attribute float seed;
  uniform float uTime;
  varying float vLife;
  void main () {
    float life = fract(uTime * (0.22 + seed * 0.2) + seed * 7.3);
    vLife = 1.0 - life;
    vec3 place = vec3(sin(seed * 91.0 + life * 5.0) * (0.06 + life * 0.35), life * 1.9, cos(seed * 57.0 + life * 4.0) * (0.06 + life * 0.35));
    vec4 view = modelViewMatrix * vec4(place, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(14.0 / -view.z, 1.0, 5.0);
  }`

const EMBER_FRAGMENT = `
  varying float vLife;
  void main () {
    float dotShape = 1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vec3(1.0, 0.36, 0.08) * dotShape * vLife * vLife * 7.0, 1.0);
  }`

/** 揺らぐ炎と火の粉。周りを照らす光は LightPool が受け持つ */
export class Fire {
  readonly object = new Group()

  constructor (time: IUniform<number>, seed: number, size = 1) {
    const shared = { transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false } as const
    const flame = new Mesh(new PlaneGeometry(0.72, 1.15).translate(0, 0.5, 0), new ShaderMaterial({
      ...shared, uniforms: { uTime: time, uSeed: { value: seed } }, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT
    }))
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(EMBERS * 3), 3))
    geometry.setAttribute('seed', new Float32BufferAttribute(Array.from({ length: EMBERS }, (_, i) => (i + 0.5) / EMBERS), 1))
    const embers = new Points(geometry, new ShaderMaterial({
      ...shared, uniforms: { uTime: time }, vertexShader: EMBER_VERTEX, fragmentShader: EMBER_FRAGMENT
    }))
    embers.frustumCulled = false
    this.object.add(flame, embers)
    this.object.scale.setScalar(size)
  }
}

const MOTES = 90
const MOTE_VERTEX = `
  attribute float seed;
  uniform float uTime;
  uniform float uRadius;
  varying float vGlow;
  void main () {
    float life = fract(uTime * (0.03 + fract(seed * 17.0) * 0.03) + seed * 7.3);
    float angle = seed * 91.0 + life * 2.2;
    float away = uRadius * (0.15 + fract(seed * 5.7) * 0.85);
    vec4 view = modelViewMatrix * vec4(sin(angle) * away, life * 5.5 - 0.6, cos(angle) * away, 1.0);
    vGlow = sin(life * 3.14159) * (0.6 + 0.4 * sin(uTime * 3.0 + seed * 40.0));
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(34.0 / -view.z, 1.0, 9.0);
  }`
const MOTE_FRAGMENT = `
  uniform vec3 uColor;
  varying float vGlow;
  void main () {
    float dotShape = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(uColor * dotShape * dotShape * max(vGlow, 0.0) * 2.6, 1.0);
  }`

/** 呪われた武具を納めた箱のまわりを漂う光の粒 */
export function createMotes (time: IUniform<number>, color: number, radius: number): Points {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(MOTES * 3), 3))
  geometry.setAttribute('seed', new Float32BufferAttribute(Array.from({ length: MOTES }, (_, i) => (i + 0.5) / MOTES), 1))
  const points = new Points(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    uniforms: { uTime: time, uColor: { value: new Color(color) }, uRadius: { value: radius } },
    vertexShader: MOTE_VERTEX, fragmentShader: MOTE_FRAGMENT
  }))
  points.frustumCulled = false
  return points
}

export interface LightSource {
  position: Vec3
  color: number
  intensity: number
  distance: number
  /** 揺らぎの大きさ */
  flicker: number
}

/** 限られた数の光源を、近くの火へ割り当てる。光源の数で描画の重さが決まるため、数は増やさない */
export class LightPool {
  readonly object = new Group()
  private readonly lights: PointLight[]

  constructor (private readonly sources: readonly LightSource[]) {
    this.lights = Array.from({ length: RENDERING.lights.count }, () => new PointLight(0xffffff, 0, 1, RENDERING.torch.decay))
    this.object.add(...this.lights)
  }

  update (time: number, focus: Vec3, moving: readonly LightSource[] = []): void {
    const near = [...moving, ...this.sources].map((source, index) => ({
      source, index, distance: Math.hypot(source.position.x - focus.x, source.position.z - focus.z)
    })).sort((a, b) => a.distance - b.distance)
    // 光源が足りずに外れる火の距離までに消しておけば、割り当てが替わっても光は跳ばない
    const limit = Math.min(RENDERING.lights.range, near[this.lights.length]?.distance ?? Infinity)
    this.lights.forEach((light, i) => {
      const { source, index, distance } = near[i]!
      const flicker = valueNoise(time * 7 + index * 13.7, index * 13.7) * 0.7 + valueNoise(time * 17 + index * 13.7, index * 13.7 + 5) * 0.3
      light.position.set(source.position.x, source.position.y, source.position.z)
      light.color.set(source.color)
      light.distance = source.distance
      light.intensity = source.intensity * (1 - source.flicker * flicker) * smoothstep(limit, limit * 0.72, distance)
    })
  }
}
