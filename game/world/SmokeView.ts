import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from 'three'
import { SMOKE } from '../../data/dwellings'
import { ATMOSPHERE } from '../rendering/atmosphere'
import type { Vec3 } from '../types'

const VERTEX = `
  attribute vec3 place;
  /** 始まりのずれと、濃さと太さの倍率 */
  attribute vec2 puff;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFade;
  varying float vSeed;
  void main () {
    float life = fract(uTime / ${SMOKE.life.toFixed(1)} + puff.x);
    float cycle = floor(uTime / ${SMOKE.life.toFixed(1)} + puff.x);
    vSeed = fract(sin(dot(vec2(puff.x * 91.7 + cycle, place.x), vec2(12.99, 78.23))) * 437.58);
    // 出たばかりの煙はまっすぐ昇り、上へ行くほど風に流される
    float climb = 1.0 - (1.0 - life) * (1.0 - life);
    vec3 center = place;
    center.y += climb * ${SMOKE.rise.toFixed(1)} * (0.8 + vSeed * 0.4);
    float drift = life * life * ${SMOKE.drift.toFixed(1)};
    float gust = sin(uTime * 0.31 + place.x * 0.05) * 0.35;
    center.x += drift * (0.9 + gust) + (vSeed - 0.5) * life * 1.4;
    center.z += drift * 0.4 + (fract(vSeed * 7.3) - 0.5) * life * 1.4;
    float size = mix(${SMOKE.size.from.toFixed(2)}, ${SMOKE.size.to.toFixed(2)}, life) * (0.75 + vSeed * 0.5) * mix(1.0, puff.y, 0.6);
    vUv = uv - 0.5;
    float away = distance(cameraPosition, center);
    vFade = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.35, 1.0, life)) * puff.y * smoothstep(${SMOKE.range.toFixed(1)}, ${(SMOKE.range * 0.75).toFixed(1)}, away) * smoothstep(1.0, 4.0, away);
    vec4 view = viewMatrix * vec4(center, 1.0);
    float turn = vSeed * 6.28 + life * 0.8;
    view.xy += mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * position.xy * size;
    gl_Position = projectionMatrix * view;
  }`

const FRAGMENT = `
  uniform vec3 uColor;
  uniform float uShade;
  varying vec2 vUv;
  varying float vFade;
  varying float vSeed;
  float hash (vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise (vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }
  void main () {
    float lumps = noise(vUv * 4.0 + vSeed * 40.0) * 0.65 + noise(vUv * 9.0 + vSeed * 40.0) * 0.35;
    float body = smoothstep(0.5, 0.08, length(vUv) + (lumps - 0.5) * 0.3);
    gl_FragColor = vec4(uColor * uShade * mix(0.7, 1.05, lumps), body * vFade * ${SMOKE.opacity.toFixed(3)});
  }`

/** 煙突や炭窯から立ちのぼる煙。動きは頂点の計算だけで作り、全部を1回で描く */
export function createSmoke (chimneys: readonly { model: string, position: Vec3 }[], time: IUniform<number>): Mesh {
  const plane = new PlaneGeometry(1, 1)
  const geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.setAttribute('position', plane.attributes.position!)
  geometry.setAttribute('uv', plane.attributes.uv!)
  const count = chimneys.length * SMOKE.puffs
  const places = new Float32Array(count * 3)
  const puffs = new Float32Array(count * 2)
  chimneys.forEach(({ model, position: { x, y, z } }, c) => {
    for (let i = 0; i < SMOKE.puffs; i++) {
      const at = c * SMOKE.puffs + i
      places.set([x, y, z], at * 3)
      puffs.set([(i + ((c * 0.37) % 1)) / SMOKE.puffs, SMOKE.strength[model] ?? 1], at * 2)
    }
  })
  geometry.setAttribute('place', new InstancedBufferAttribute(places, 3))
  geometry.setAttribute('puff', new InstancedBufferAttribute(puffs, 2))
  geometry.instanceCount = count
  const mesh = new Mesh(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: time, uShade: ATMOSPHERE.shade, uColor: { value: new Color(SMOKE.color) } }, vertexShader: VERTEX, fragmentShader: FRAGMENT
  }))
  mesh.frustumCulled = false
  // 半透明の物の中では、火の粉や光より先に描く
  mesh.renderOrder = -0.5
  return mesh
}
