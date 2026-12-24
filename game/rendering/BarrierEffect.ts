import { AdditiveBlending, Color, Mesh, ShaderMaterial, SphereGeometry } from 'three'
import { EFFECTS } from '../../data/effects'
import { damp, smoothstep } from '../core/math'
import type { Vec3 } from '../types'

const VERTEX = `
  varying vec3 vNormalView;
  varying vec3 vView;
  varying vec3 vPlace;
  void main () {
    vPlace = position;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vView = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }`

/** 鐘の響きが表を伝わる、薄い膜 */
const FRAGMENT = `
  varying vec3 vNormalView;
  varying vec3 vView;
  varying vec3 vPlace;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uStrength;
  uniform float uHit;
  void main () {
    float facing = clamp(dot(normalize(vNormalView), normalize(vView)), 0.0, 1.0);
    float rim = pow(1.0 - facing, 3.2);
    // 向きの違う波を重ね、水面のように揺らぐ細い筋を作る
    vec3 p = vPlace * 5.0;
    float wave = sin(p.x * 1.7 + p.y * 2.3 - uTime * 1.6) + sin(p.z * 2.1 - p.y * 1.9 + uTime * 1.2) + sin((p.x - p.z) * 1.3 + p.y * 1.1 + uTime * 0.8);
    float ripple = smoothstep(0.16, 0.0, abs(wave)) * 0.5 + smoothstep(0.7, 0.0, abs(wave)) * 0.12;
    float light = rim * 0.42 * (0.55 + 0.45 * sin(wave * 2.0)) + ripple * (0.08 + rim * 0.9);
    // 受け止めた瞬間は、膜の全体が明るむ
    light += uHit * (0.16 + rim * 1.5 + ripple * 0.5);
    // 足元と頭上は薄れさせ、閉じた殻に見せない
    light *= smoothstep(-0.95, -0.35, vPlace.y) * smoothstep(1.0, 0.55, vPlace.y);
    gl_FragColor = vec4(uColor * light * uStrength, 1.0);
  }`

/** 防御の障壁の見た目 */
export class BarrierEffect {
  readonly object: Mesh<SphereGeometry, ShaderMaterial>
  private strength = 0
  private hit = 0

  constructor () {
    this.object = new Mesh(new SphereGeometry(1, 48, 32), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { uColor: { value: new Color(EFFECTS.colors.spells.barrier) }, uTime: { value: 0 }, uStrength: { value: 0 }, uHit: { value: 0 } }
    }))
    this.object.scale.set(EFFECTS.barrier.radius, EFFECTS.barrier.height, EFFECTS.barrier.radius)
    this.object.visible = false
  }

  /** 張った瞬間と、受け止めた瞬間に光らせる */
  flash (amount: number): void {
    this.hit = Math.max(this.hit, amount)
  }

  /** remaining は障壁の残り時間 (秒) */
  update (dt: number, remaining: number, { x, y, z }: Vec3, time: number): void {
    const { warning, center } = EFFECTS.barrier
    // 切れる前に明滅させて知らせる
    const fading = remaining < warning ? 0.45 + 0.55 * Math.abs(Math.sin(remaining * 5)) : 1
    this.strength = damp(this.strength, remaining > 0 ? fading : 0, 9, dt)
    this.hit = Math.max(0, this.hit - dt * 3.2)
    this.object.visible = this.strength > 0.01
    this.object.position.set(x, y + center, z)
    const { uniforms } = this.object.material
    uniforms.uTime!.value = time
    uniforms.uStrength!.value = this.strength * smoothstep(0, 0.2, this.strength)
    uniforms.uHit!.value = this.hit * this.hit
  }
}
