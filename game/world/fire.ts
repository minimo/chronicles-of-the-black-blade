import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, Mesh, PlaneGeometry, PointLight, Points, ShaderMaterial, type IUniform
} from 'three'
import { RENDERING } from '../../data/rendering'
import { valueNoise } from '../core/math'

const EMBERS = 26

const FLAME_VERTEX = `
  varying vec2 vUv;
  void main () {
    vUv = uv;
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // 縦軸は保ったまま、横だけカメラへ向ける
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    center.xyz += vec3(position.x, 0.0, 0.0) + up * position.y;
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

/** 揺らぐ炎、火の粉、周りを照らす光 */
export class Fire {
  readonly object = new Group()
  private readonly light: PointLight

  constructor (private readonly time: IUniform<number>, private readonly seed: number) {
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
    const { color, intensity, distance, decay } = RENDERING.torch
    this.light = new PointLight(color, intensity, distance, decay)
    this.light.position.y = 0.55
    this.object.add(flame, embers, this.light)
  }

  update (): void {
    const time = this.time.value
    const flicker = valueNoise(time * 7 + this.seed, this.seed) * 0.7 + valueNoise(time * 17 + this.seed, this.seed + 5) * 0.3
    this.light.intensity = RENDERING.torch.intensity * (1 - RENDERING.torch.flicker * flicker)
  }
}
