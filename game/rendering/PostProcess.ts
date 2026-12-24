import {
  Color, DepthTexture, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RGBFormat, Scene, ShaderMaterial,
  UnsignedInt101111Type, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type IUniform, type Object3D, type PerspectiveCamera,
  type Texture, type WebGLRenderer
} from 'three'
import type { BALANCE_LIGHT } from '../../data/balance'
import { RENDERING } from '../../data/rendering'
import { lerp } from '../core/math'
import { SUN_DIRECTION } from './atmosphere'
import { DEPTH_GLSL } from './depth'
import { FOCUS_OUTLINE_GLSL, FocusOutline } from './FocusOutline'

const BLOOM_LEVELS = 5

const VERTEX = `
  varying vec2 vUv;
  void main () {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`

const OCCLUSION = `
  varying vec2 vUv;
  uniform vec2 uTexel;
  uniform float uRadius;
  uniform float uBias;
  ${DEPTH_GLSL}
  // 半分の解像度では奥行きの画素の境目を読むことになるため、必ず画素の中心に合わせる
  vec3 surfaceAt (vec2 uv) {
    vec2 size = vec2(textureSize(tDepth, 0));
    return viewPosition((floor(uv * size) + 0.5) / size);
  }
  void main () {
    vec3 center = surfaceAt(vUv);
    if (-center.z > 70.0) { gl_FragColor = vec4(1.0); return; }
    vec3 right = surfaceAt(vUv + vec2(uTexel.x, 0.0)) - center;
    vec3 left = center - surfaceAt(vUv - vec2(uTexel.x, 0.0));
    vec3 up = surfaceAt(vUv + vec2(0.0, uTexel.y)) - center;
    vec3 down = center - surfaceAt(vUv - vec2(0.0, uTexel.y));
    vec3 normal = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(up.z) < abs(down.z) ? up : down));
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float reach = min(uRadius / (uTangent.y * -center.z) * 0.5, 0.12);
    float sum = 0.0;
    for (int i = 0; i < 9; i++) {
      float t = (float(i) + noise) / 9.0;
      float angle = float(i) * 2.399963 + noise * 6.2831853;
      vec2 offset = vec2(cos(angle) * uTangent.y / uTangent.x, sin(angle)) * reach * sqrt(t);
      vec3 toward = surfaceAt(vUv + offset) - center;
      float distance2 = dot(toward, toward);
      float facing = max(dot(toward, normal) - uBias * -center.z * 0.12, 0.0);
      sum += facing / (distance2 + 0.02) * max(0.0, 1.0 - distance2 / (uRadius * uRadius * 2.0)) * uRadius;
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - sum / 9.0 * 2.2, 0.0, 1.0)), 1.0);
  }`

const OCCLUSION_BLUR = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec2 uTexel;
  ${DEPTH_GLSL}
  void main () {
    float center = viewDepth(vUv);
    float sum = 0.0;
    float weight = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 uv = vUv + vec2(x, y) * 1.5 * uTexel;
      float w = exp(-abs(viewDepth(uv) - center) * 6.0 / (1.0 + center * 0.1)) + 0.0001;
      sum += texture2D(tSource, uv).r * w;
      weight += w;
    }
    gl_FragColor = vec4(vec3(sum / weight), 1.0);
  }`

const DOWNSAMPLE = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec2 uTexel;
  uniform float uThreshold;
  vec3 take (vec2 offset) {
    vec3 color = min(texture2D(tSource, vUv + offset * uTexel).rgb, vec3(24.0));
    float peak = max(color.r, max(color.g, color.b));
    return color * (uThreshold > 0.0 ? max(peak - uThreshold, 0.0) / max(peak, 0.0001) : 1.0);
  }
  void main () {
    vec3 color = take(vec2(0.0)) * 0.25;
    color += (take(vec2(-1.0)) + take(vec2(1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, -1.0))) * 0.1875;
    gl_FragColor = vec4(color, 1.0);
  }`

const UPSAMPLE = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform sampler2D tBase;
  uniform vec2 uTexel;
  void main () {
    vec3 color = vec3(0.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      float w = (2.0 - abs(float(x))) * (2.0 - abs(float(y))) / 16.0;
      color += texture2D(tSource, vUv + vec2(x, y) * uTexel).rgb * w;
    }
    gl_FragColor = vec4(color + texture2D(tBase, vUv).rgb, 1.0);
  }`

/** 太陽の周りの明るい空から、手前の物に遮られながら伸びる光の筋 */
const LIGHT_SHAFTS = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec3 uSun;
  uniform float uDecay;
  ${DEPTH_GLSL}
  void main () {
    vec2 pace = (vUv - uSun.xy) / 32.0 * 0.85;
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 uv = vUv - pace * noise;
    float light = 0.0;
    float energy = 1.0;
    for (int i = 0; i < 32; i++) {
      float open = step(150.0, viewDepth(uv));
      float near = max(0.0, 1.0 - length((uv - uSun.xy) * vec2(uTangent.x / uTangent.y, 1.0)) * 1.25);
      light += open * near * near * energy;
      energy *= uDecay;
      uv -= pace;
    }
    gl_FragColor = vec4(vec3(light / 32.0 * uSun.z), 1.0);
  }`

/** 光の筋を、1回の刻みの幅だけ同じ向きへならして粒を消す */
const SHAFT_BLUR = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec3 uSun;
  void main () {
    vec2 pace = (vUv - uSun.xy) / 32.0 * 0.85 / 8.0;
    float sum = 0.0;
    for (int i = -4; i < 4; i++) sum += texture2D(tSource, vUv + pace * (float(i) + 0.5)).r;
    gl_FragColor = vec4(vec3(sum / 8.0), 1.0);
  }`

const COMPOSE = `
  varying vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform sampler2D tOcclusion;
  uniform sampler2D tShafts;
  uniform float uOcclusion;
  uniform float uBloom;
  uniform float uShafts;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uTime;
  uniform vec3 uShadowTint;
  uniform vec3 uLightTint;
  uniform vec3 uSunColor;
  uniform vec3 uHaze;
  uniform float uHazeAmount;
  ${DEPTH_GLSL}
  ${FOCUS_OUTLINE_GLSL}

  // Stephen Hill による ACES の近似
  vec3 filmic (vec3 color) {
    const mat3 toFilm = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 toScreen = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    color = toFilm * color;
    color = (color * (color + 0.0245786) - 0.000090537) / (color * (0.983729 * color + 0.4329510) + 0.238081);
    return clamp(toScreen * color, 0.0, 1.0);
  }
  void main () {
    vec3 color = texture2D(tScene, vUv).rgb;
    // 細い草が重なる所でも、黒くつぶれない範囲に収める
    float open = max(texture2D(tOcclusion, vUv).r, 0.35);
    float bright = clamp(dot(color, vec3(0.2126, 0.7152, 0.0722)) * 0.35, 0.0, 1.0);
    color *= mix(1.0, mix(open, 1.0, bright), uOcclusion);
    color += texture2D(tBloom, vUv).rgb * uBloom;
    color += uSunColor * texture2D(tShafts, vUv).r * uShafts;
    // 均衡の傾きに応じた色の霧。遠い景色と空ほど濃く染まる
    color = mix(color, uHaze * (0.25 + bright * 1.4), uHazeAmount * (1.0 - exp(-viewDepth(vUv) * 0.022)));
    color = filmic(color * uExposure);

    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color *= mix(uShadowTint, uLightTint, smoothstep(0.0, 0.75, luminance));
    color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, uSaturation);
    color = pow(color, vec3(1.0 / 2.2));
    color = clamp((color - 0.42) * uContrast + 0.42, 0.0, 1.0);
    if (uFocus > 0.0) color = mix(color, uFocusColor, focusOutline(vUv) * uFocus);
    vec2 edge = vUv - 0.5;
    color *= 1.0 - dot(edge, edge) * 2.0 * uVignette;
    float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(color + grain * uGrain, 1.0);
  }`

function pass (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false
  })
}

/** 色を目立たせない比率として使うため、明るさをそろえた色にする */
function tint (hex: number): Color {
  const color = new Color(hex)
  return color.multiplyScalar(1 / (color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722))
}

/** 均衡の傾き切った土地の色調 */
export type Mood = (typeof BALANCE_LIGHT)[keyof typeof BALANCE_LIGHT]

export interface PostProcessQuality {
  samples: number
  ambientOcclusion: boolean
  lightShafts: boolean
}

/** 場面を広い明るさの範囲で描き、遮蔽、にじみ、光の筋、色調を重ねて画面へ出す */
export class PostProcess {
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quad = new Mesh(new PlaneGeometry(2, 2))
  private target: WebGLRenderTarget
  private readonly half = [this.createTarget(), this.createTarget()] as const
  private readonly shafts = [this.createTarget(), this.createTarget()] as const
  private readonly down = Array.from({ length: BLOOM_LEVELS }, () => this.createTarget())
  private readonly up = Array.from({ length: BLOOM_LEVELS - 1 }, () => this.createTarget())
  private readonly clip = new Vector2()
  private readonly tangent = new Vector2()
  private readonly sun = new Vector3()
  private readonly moodColor = new Color()
  private readonly focusOutline = new FocusOutline({ uClip: { value: this.clip }, uTangent: { value: this.tangent } })

  private readonly occlusion = pass(OCCLUSION, {
    tDepth: { value: null }, uClip: { value: this.clip }, uTangent: { value: this.tangent }, uTexel: { value: new Vector2() },
    uRadius: { value: RENDERING.ambientOcclusion.radius }, uBias: { value: RENDERING.ambientOcclusion.bias }
  })
  private readonly occlusionBlur = pass(OCCLUSION_BLUR, {
    tDepth: { value: null }, uClip: { value: this.clip }, uTangent: { value: this.tangent }, uTexel: { value: new Vector2() },
    tSource: { value: null }
  })
  private readonly downsample = pass(DOWNSAMPLE, {
    tSource: { value: null }, uTexel: { value: new Vector2() }, uThreshold: { value: 0 }
  })
  private readonly upsample = pass(UPSAMPLE, {
    tSource: { value: null }, tBase: { value: null }, uTexel: { value: new Vector2() }
  })
  private readonly shaftPass = pass(LIGHT_SHAFTS, {
    tDepth: { value: null }, uClip: { value: this.clip }, uTangent: { value: this.tangent }, tSource: { value: null },
    uSun: { value: this.sun }, uDecay: { value: RENDERING.lightShafts.decay }
  })
  private readonly shaftBlur = pass(SHAFT_BLUR, { tSource: { value: null }, uSun: { value: this.sun } })
  private readonly compose = pass(COMPOSE, {
    tScene: { value: null }, tBloom: { value: null }, tOcclusion: { value: null }, tShafts: { value: null },
    uOcclusion: { value: 0 }, uBloom: { value: RENDERING.bloom.strength }, uShafts: { value: 0 },
    uExposure: { value: RENDERING.exposure }, uContrast: { value: RENDERING.grade.contrast },
    uSaturation: { value: RENDERING.grade.saturation }, uVignette: { value: RENDERING.grade.vignette },
    uGrain: { value: RENDERING.grade.grain }, uTime: { value: 0 },
    uShadowTint: { value: tint(RENDERING.grade.shadowTint) }, uLightTint: { value: tint(RENDERING.grade.lightTint) },
    uSunColor: { value: new Color(RENDERING.sun.color) }, uHaze: { value: new Color() }, uHazeAmount: { value: 0 },
    tDepth: { value: null }, uClip: { value: this.clip }, uTangent: { value: this.tangent }, ...this.focusOutline.uniforms
  })

  constructor (private readonly renderer: WebGLRenderer, private quality: PostProcessQuality) {
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
    this.target = this.createSceneTarget()
  }

  setQuality (quality: PostProcessQuality): void {
    this.quality = quality
    const { width, height } = this.target
    this.target.dispose()
    this.target.depthTexture?.dispose()
    this.target = this.createSceneTarget()
    this.setSize(width, height)
  }

  /** 画面全体の色調を、amount の割合だけ mood へ寄せる */
  setMood (mood: Mood, amount: number): void {
    const { uniforms } = this.compose
    const { grade, sun } = RENDERING
    uniforms.uShadowTint!.value.copy(tint(grade.shadowTint)).lerp(tint(mood.shadowTint), amount)
    uniforms.uLightTint!.value.copy(tint(grade.lightTint)).lerp(tint(mood.lightTint), amount)
    uniforms.uSaturation!.value = grade.saturation * lerp(1, mood.saturation, amount)
    uniforms.uSunColor!.value.set(sun.color).lerp(this.moodColor.set(mood.sun), amount)
    uniforms.uHaze!.value.set(mood.haze)
    uniforms.uHazeAmount!.value = mood.hazeAmount * amount
  }

  setSize (width: number, height: number): void {
    this.target.setSize(width, height)
    this.focusOutline.setSize(width, height)
    for (const target of this.half) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
    for (const target of this.shafts) target.setSize(Math.ceil(width / 4), Math.ceil(height / 4))
    this.down.forEach((target, i) => target.setSize(Math.ceil(width / 2 ** (i + 1)), Math.ceil(height / 2 ** (i + 1))))
    this.up.forEach((target, i) => target.setSize(Math.ceil(width / 2 ** (i + 1)), Math.ceil(height / 2 ** (i + 1))))
  }

  /** focus は薄赤で縁取る物。scene に含まれている必要がある */
  render (scene: Scene, camera: PerspectiveCamera, time: number, focus: Object3D | null = null): void {
    this.renderer.setRenderTarget(this.target)
    this.renderer.render(scene, camera)

    this.clip.set(camera.near, camera.far)
    const tangent = Math.tan((camera.fov * Math.PI) / 360)
    this.tangent.set(tangent * camera.aspect, tangent)
    const { compose } = this
    this.focusOutline.render(this.renderer, focus, camera, this.target.depthTexture)
    this.renderBloom()

    compose.uniforms.uOcclusion!.value = this.quality.ambientOcclusion ? RENDERING.ambientOcclusion.strength : 0
    if (this.quality.ambientOcclusion) this.renderOcclusion()
    const facing = this.quality.lightShafts ? this.locateSun(camera) : 0
    compose.uniforms.uShafts!.value = facing > 0 ? RENDERING.lightShafts.strength : 0
    if (facing > 0) this.renderShafts()

    compose.uniforms.tScene!.value = this.target.texture
    compose.uniforms.tDepth!.value = this.target.depthTexture
    compose.uniforms.tBloom!.value = this.up[0]!.texture
    compose.uniforms.tOcclusion!.value = this.half[1].texture
    compose.uniforms.tShafts!.value = this.shafts[1].texture
    compose.uniforms.uTime!.value = time
    this.draw(compose, null)
  }

  dispose (): void {
    this.target.depthTexture?.dispose()
    for (const target of [this.target, ...this.half, ...this.shafts, ...this.down, ...this.up]) target.dispose()
    for (const material of [this.occlusion, this.occlusionBlur, this.downsample, this.upsample, this.shaftPass, this.shaftBlur, this.compose]) {
      material.dispose()
    }
    this.focusOutline.dispose()
    this.quad.geometry.dispose()
  }

  private renderOcclusion (): void {
    const [raw, smooth] = this.half
    for (const material of [this.occlusion, this.occlusionBlur]) {
      material.uniforms.tDepth!.value = this.target.depthTexture
      material.uniforms.uTexel!.value.set(1 / raw.width, 1 / raw.height)
    }
    this.draw(this.occlusion, raw)
    this.occlusionBlur.uniforms.tSource!.value = raw.texture
    this.draw(this.occlusionBlur, smooth)
  }

  private renderBloom (): void {
    let source: { texture: Texture, width: number, height: number } = this.target
    this.down.forEach((target, i) => {
      const { uniforms } = this.downsample
      uniforms.tSource!.value = source.texture
      uniforms.uTexel!.value.set(1 / source.width, 1 / source.height)
      uniforms.uThreshold!.value = i === 0 ? RENDERING.bloom.threshold : 0
      this.draw(this.downsample, target)
      source = target
    })
    for (let i = this.up.length - 1; i >= 0; i--) {
      const { uniforms } = this.upsample
      uniforms.tSource!.value = source.texture
      uniforms.tBase!.value = this.down[i]!.texture
      uniforms.uTexel!.value.set(1 / source.width, 1 / source.height)
      this.draw(this.upsample, this.up[i]!)
      source = this.up[i]!
    }
  }

  /** 画面の中での太陽の位置を求め、光の筋の強さを返す */
  private locateSun (camera: PerspectiveCamera): number {
    const facing = camera.getWorldDirection(new Vector3()).dot(SUN_DIRECTION as Vector3)
    this.sun.copy(SUN_DIRECTION as Vector3).multiplyScalar(500).add(camera.position).project(camera)
    // 背後の太陽からは筋を出さず、画面の端では徐々に弱める
    this.sun.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5, Math.min(1, Math.max(0, (facing - 0.15) * 2.2)))
    return this.sun.z
  }

  private renderShafts (): void {
    this.shaftPass.uniforms.tDepth!.value = this.target.depthTexture
    this.draw(this.shaftPass, this.shafts[0])
    this.shaftBlur.uniforms.tSource!.value = this.shafts[0].texture
    this.draw(this.shaftBlur, this.shafts[1])
  }

  private draw (material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }

  private createTarget (): WebGLRenderTarget {
    return new WebGLRenderTarget(1, 1, {
      type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false
    })
  }

  private createSceneTarget (): WebGLRenderTarget {
    return new WebGLRenderTarget(1, 1, {
      // 透明度を持たない分、半分の容量で済む形式を使う
      type: UnsignedInt101111Type, format: RGBFormat, samples: this.quality.samples,
      depthTexture: new DepthTexture(1, 1, UnsignedIntType)
    })
  }
}
