import {
  Color, DoubleSide, HalfFloatType, LinearSRGBColorSpace, NearestFilter, RedFormat, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
  type IUniform, type Object3D, type PerspectiveCamera, type Texture, type WebGLRenderer
} from 'three'
import { RENDERING } from '../../data/rendering'
import { DEPTH_GLSL } from './depth'

const SHAPE_VERTEX = `
  varying float vDistance;
  #include <common>
  #include <skinning_pars_vertex>
  void main () {
    #include <skinbase_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vDistance = -mvPosition.z;
  }`

const SHAPE_FRAGMENT = `
  varying float vDistance;
  uniform vec2 uTexel;
  uniform float uFocusMargin;
  ${DEPTH_GLSL}
  void main () {
    // 溶けた裾のように、形はあっても画面に描かれていない所を除く
    if (viewDepth(gl_FragCoord.xy * uTexel) > vDistance + uFocusMargin) discard;
    gl_FragColor = vec4(vDistance, 0.0, 0.0, 1.0);
  }`

/** 画面の合成に加える、縁取りの濃さの計算。DEPTH_GLSL の後に置く */
export const FOCUS_OUTLINE_GLSL = `
  uniform sampler2D tFocus;
  uniform float uFocus;
  uniform vec3 uFocusColor;
  uniform vec2 uFocusReach;
  uniform float uFocusMargin;
  float focusOutline (vec2 uv) {
    float inside = 0.0;
    float distance = 0.0;
    for (int i = 0; i < 24; i++) {
      float angle = float(i) * 2.399963;
      vec2 offset = vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 24.0) * uFocusReach;
      float found = texture2D(tFocus, uv + offset).r;
      inside += step(0.001, found);
      distance += found;
    }
    // 主人公や草など、敵より手前にある物には重ねない
    if (inside < 0.5 || viewDepth(uv) < distance / inside - uFocusMargin) return 0.0;
    // 周りに占める敵の割合が中ほどの所、つまり輪郭の上だけを塗る
    float share = inside / 24.0;
    return smoothstep(0.0, 0.25, share) * (1.0 - smoothstep(0.5, 0.85, share));
  }`

/** 注視している敵の縁取り。敵の形だけを、カメラからの距離として別の画像に描き、最後の合成で輪郭を塗る */
export class FocusOutline {
  /** 合成の材質にも渡す値 */
  readonly uniforms: Record<string, IUniform>
  private readonly target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter
  })
  private readonly scene = new Scene()
  private readonly material: ShaderMaterial
  private readonly texel = new Vector2()

  /** view は奥行きの画像を読むための、カメラの範囲 */
  constructor (view: { uClip: IUniform<Vector2>, uTangent: IUniform<Vector2> }) {
    const { color, margin } = RENDERING.focusOutline
    this.uniforms = {
      tFocus: { value: this.target.texture }, uFocus: { value: 0 }, uFocusReach: { value: new Vector2() }, uFocusMargin: { value: margin },
      // 色調の補正を終えた後に重ねるため、画面に出す値のまま渡す
      uFocusColor: { value: new Color().setHex(color, LinearSRGBColorSpace) }
    }
    this.material = new ShaderMaterial({
      vertexShader: SHAPE_VERTEX, fragmentShader: SHAPE_FRAGMENT, side: DoubleSide, toneMapped: false,
      uniforms: { ...view, tDepth: { value: null }, uTexel: { value: this.texel }, uFocusMargin: { value: margin } }
    })
    this.scene.overrideMaterial = this.material
    // 位置は場面を描いたときに計算済み
    this.scene.matrixWorldAutoUpdate = false
  }

  setSize (width: number, height: number): void {
    this.target.setSize(width, height)
    this.texel.set(1 / width, 1 / height)
    // 細い画面でも消えないよう、1.5画素は残す
    const reach = Math.max(1.5, height * RENDERING.focusOutline.width)
    this.uniforms.uFocusReach!.value.set(reach / width, reach / height)
  }

  /** 場面を描いた後に呼ぶ。object が null なら縁取りを消す */
  render (renderer: WebGLRenderer, object: Object3D | null, camera: PerspectiveCamera, depth: Texture | null): void {
    this.uniforms.uFocus!.value = object ? RENDERING.focusOutline.opacity : 0
    if (!object) return
    this.material.uniforms.tDepth!.value = depth
    // 親は変えずに、この敵だけを描く
    this.scene.children = [object]
    renderer.setRenderTarget(this.target)
    renderer.render(this.scene, camera)
    this.scene.children = []
  }

  dispose (): void {
    this.target.dispose()
    this.material.dispose()
  }
}
