import {
  BackSide, Color, DirectionalLight, FogExp2, Light, Matrix4, Mesh, NoToneMapping, PCFShadowMap, PerspectiveCamera, PMREMGenerator,
  Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, type Object3D, type Texture, type WebGLRenderTarget
} from 'three'
import { BALANCE, BALANCE_LIGHT } from '../../data/balance'
import { CAMERA } from '../../data/camera'
import { ROOM } from '../../data/dwellings'
import { RENDERING } from '../../data/rendering'
import { lerp } from '../core/math'
import type { GraphicsQuality, Vec3 } from '../types'
import type { GameAssets } from './AssetLibrary'
import { AdaptiveResolution } from './AdaptiveResolution'
import { ATMOSPHERE_GLSL, installAtmosphere, SUN_DIRECTION } from './atmosphere'
import { PostProcess } from './PostProcess'

/** 読み込みの仕上げで、1回に描く材質の数 */
const WARM_UP_BATCH = 3

const SKY_VERTEX = `
  varying vec3 vDirection;
  void main () {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`

const SKY_FRAGMENT = `
  varying vec3 vDirection;
  uniform sampler2D uImage;
  uniform float uTurn;
  uniform float uBrightness;
  uniform vec3 uGround;
  uniform float uDesaturation;
  ${ATMOSPHERE_GLSL}
  void main () {
    vec3 direction = normalize(vDirection);
    float elevation = asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265;
    vec2 uv = vec2(atan(direction.z, direction.x) / 6.2831853 + uTurn, IMAGE_V);
    // 一周の継ぎ目で縮小画像が選ばれて線が出るのを防ぐ
    vec3 color = textureLod(uImage, uv, 0.0).rgb * uBrightness;
    #ifdef LIGHTING
      color = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), uDesaturation);
      color = mix(uGround, color, smoothstep(-0.05, 0.02, direction.y));
    #else
      float sun = max(dot(direction, SUN_DIRECTION), 0.0);
      color += SUN_COLOR * (pow(sun, 5000.0) * 14.0 + pow(sun, 260.0) * 0.8 + pow(sun, 24.0) * 0.16);
      color = mix(color, atmosphereColor(direction), 1.0 - smoothstep(0.0, 0.5, direction.y));
    #endif
    gl_FragColor = vec4(color, 1.0);
  }`

/** 描画、空、環境光、太陽光と影を受け持つ */
export class SceneRenderer {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
  private readonly renderer: WebGLRenderer
  private readonly post: PostProcess
  private readonly sun: DirectionalLight
  private readonly lightRotation: Quaternion
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>
  private readonly environment: WebGLRenderTarget
  private readonly resizeObserver: ResizeObserver
  private readonly adaptive = new AdaptiveResolution()
  private samples = 0
  private balance = 0
  private indoors = 0
  private skyLight: number = RENDERING.sky.lightIntensity

  constructor (private readonly canvas: HTMLCanvasElement, assets: GameAssets, private quality: GraphicsQuality) {
    installAtmosphere()
    const settings = RENDERING.quality[quality]
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    // 色の変換は最後の合成でまとめて行う
    this.renderer.toneMapping = NoToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.post = new PostProcess(this.renderer, settings)
    this.samples = settings.samples

    const { fog, sun, shadow } = RENDERING
    this.scene.fog = new FogExp2(fog.color, fog.density)
    this.environment = this.createEnvironment(assets.skyLight)
    this.scene.environment = this.environment.texture
    this.scene.environmentIntensity = this.skyLight

    this.sun = new DirectionalLight(sun.color, sun.intensity)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(settings.shadowMapSize)
    this.sun.shadow.bias = shadow.bias
    this.sun.shadow.normalBias = shadow.normalBias
    this.sun.shadow.radius = shadow.radius
    const frustum = this.sun.shadow.camera
    frustum.left = -shadow.halfExtent
    frustum.right = shadow.halfExtent
    frustum.top = shadow.halfExtent
    frustum.bottom = -shadow.halfExtent
    frustum.near = 1
    frustum.far = shadow.depth
    this.lightRotation = new Quaternion().setFromRotationMatrix(
      new Matrix4().lookAt(SUN_DIRECTION as Vector3, new Vector3(), new Vector3(0, 1, 0))
    )
    this.scene.add(this.sun, this.sun.target)

    this.sky = this.createSky(assets.sky, false)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -1
    this.scene.add(this.sky)

    this.camera.rotation.order = 'YXZ'
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.resize()
  }

  setQuality (quality: GraphicsQuality): void {
    if (quality === this.quality) return
    this.quality = quality
    this.adaptive.reset()
    // 次の resize で画面効果の設定を作り直す
    this.samples = 0
    const settings = RENDERING.quality[quality]
    this.sun.shadow.mapSize.setScalar(settings.shadowMapSize)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    this.resize()
  }

  setCamera (position: Vec3, yaw: number, pitch: number): void {
    this.camera.position.set(position.x, position.y, position.z)
    // three.js のカメラは -Z を向くため、+Z 基準の水平角から半回転させる
    this.camera.rotation.set(-pitch, yaw + Math.PI, 0)
    this.camera.updateMatrixWorld()
    this.sky.position.copy(this.camera.position)
  }

  /** 均衡に合わせて、日の光、環境光、色調を変える。balance は -100 (法) から 100 (混沌) */
  setBalance (balance: number): void {
    if (balance === this.balance) return
    this.balance = balance
    const { sun, sky } = RENDERING
    const mood = balance < 0 ? BALANCE_LIGHT.law : BALANCE_LIGHT.chaos
    const amount = Math.abs(balance) / BALANCE.limit
    this.sun.color.set(sun.color).lerp(new Color(mood.sun), amount)
    this.sun.intensity = sun.intensity * lerp(1, mood.sunIntensity, amount)
    this.skyLight = sky.lightIntensity * lerp(1, mood.sky, amount)
    this.applySkyLight()
    this.post.setMood(mood, amount)
  }

  /** 屋内では、空からの光を弱める。0 で屋外、1 で部屋の中 */
  setIndoors (indoors: number): void {
    if (indoors === this.indoors) return
    this.indoors = indoors
    this.applySkyLight()
  }

  private applySkyLight (): void {
    this.scene.environmentIntensity = this.skyLight * lerp(1, ROOM.light, this.indoors)
  }

  /** 影の範囲を主人公に追従させる。影のちらつきを防ぐためテクセル単位で動かす */
  focusSun (target: Vec3): void {
    const texel = (RENDERING.shadow.halfExtent * 2) / RENDERING.quality[this.quality].shadowMapSize
    const inverse = this.lightRotation.clone().invert()
    const center = new Vector3(target.x, target.y, target.z).applyQuaternion(inverse)
    center.x = Math.round(center.x / texel) * texel
    center.y = Math.round(center.y / texel) * texel
    center.applyQuaternion(this.lightRotation)
    this.sun.target.position.copy(center)
    this.sun.position.copy(center).addScaledVector(SUN_DIRECTION as Vector3, RENDERING.sun.distance)
  }

  /** elapsed は前の描画からの実時間 (秒)。focus は薄赤で縁取る物 */
  render (time: number, elapsed: number, focus: Object3D | null): void {
    if (this.adaptive.update(elapsed)) this.resize()
    this.post.render(this.scene, this.camera, time, focus)
  }

  /**
   * 遊び始めてから止まらないよう、描画プログラムの用意と画像の転送を先に済ませる。
   * 遠くの敵や見えていない物も含めて、材質の違う物を少しずつ描く。初めての起動では何秒もかかるため、途中の進み具合を知らせる。
   * foes は縁取ることのある物をまとめた親
   */
  async prepare (foes: Object3D, onProgress: (ratio: number) => void): Promise<void> {
    const before = new Map<Object3D, { visible: boolean, frustumCulled: boolean }>()
    const meshes: Mesh[] = []
    this.scene.traverse((object) => {
      // 光源の数が変わると、描画プログラムも別の物になってしまう
      if (object instanceof Light) return
      before.set(object, { visible: object.visible, frustumCulled: object.frustumCulled })
      object.visible = true
      object.frustumCulled = false
      if (object instanceof Mesh) meshes.push(object)
    })
    await this.renderer.compileAsync(this.scene, this.camera)

    const firsts = new Map(meshes.map((mesh) => [[mesh.material].flat().map(({ uuid }) => uuid).join(), mesh]))
    const queue = [...firsts.values()]
    meshes.forEach((mesh) => { mesh.visible = false })
    for (let done = 0; done < queue.length; done += WARM_UP_BATCH) {
      onProgress(done / queue.length)
      // 画面の書き換えに順番を譲る
      await new Promise((resolve) => setTimeout(resolve))
      const batch = queue.slice(done, done + WARM_UP_BATCH)
      batch.forEach((mesh) => { mesh.visible = true })
      this.post.render(this.scene, this.camera, 0)
      batch.forEach((mesh) => { mesh.visible = false })
    }
    meshes.forEach((mesh) => { mesh.visible = true })
    this.post.render(this.scene, this.camera, 0, foes)
    before.forEach((state, object) => Object.assign(object, state))
    onProgress(1)
  }

  dispose (): void {
    this.resizeObserver.disconnect()
    this.sky.geometry.dispose()
    this.sky.material.dispose()
    this.environment.dispose()
    this.sun.dispose()
    this.post.dispose()
    this.renderer.dispose()
  }

  private resize (): void {
    const { clientWidth, clientHeight } = this.canvas
    if (clientWidth === 0 || clientHeight === 0) return
    const ratio = Math.min(window.devicePixelRatio, RENDERING.quality[this.quality].maxPixelRatio) * this.adaptive.scale
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(clientWidth, clientHeight, false)
    // 高精細な画面では輪郭が細かいため、補正の回数を減らす
    const settings = RENDERING.quality[this.quality]
    const samples = window.devicePixelRatio > 1 ? settings.samples / 2 : settings.samples
    if (samples !== this.samples) {
      this.samples = samples
      this.post.setQuality({ ...settings, samples })
    }
    this.post.setSize(Math.floor(clientWidth * ratio), Math.floor(clientHeight * ratio))
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
  }

  /** 空の写真から環境光を作る。下半分は地面の照り返しに置き換える */
  private createEnvironment (image: Texture): WebGLRenderTarget {
    const scene = new Scene()
    const sky = this.createSky(image, true)
    scene.add(sky)
    const generator = new PMREMGenerator(this.renderer)
    const target = generator.fromScene(scene, 0, 0.1, 500)
    generator.dispose()
    sky.geometry.dispose()
    sky.material.dispose()
    return target
  }

  private createSky (image: Texture, forLighting: boolean): Mesh<SphereGeometry, ShaderMaterial> {
    const { sunU, brightness, ground, lightDesaturation } = RENDERING.sky
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      toneMapped: false,
      defines: {
        ...(forLighting ? { LIGHTING: '' } : {}),
        // 画面用の空は地平線より上だけの画像、環境光用は全周の画像
        IMAGE_V: forLighting ? 'elevation + 0.5' : 'max(elevation * 2.0, 0.002)'
      },
      uniforms: {
        uImage: { value: image },
        uTurn: { value: sunU - Math.atan2(SUN_DIRECTION.z, SUN_DIRECTION.x) / (Math.PI * 2) },
        uBrightness: { value: forLighting ? 1 : brightness },
        uGround: { value: new Color(ground) },
        uDesaturation: { value: lightDesaturation }
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT
    })
    return new Mesh(new SphereGeometry(300, 32, 20), material)
  }
}
