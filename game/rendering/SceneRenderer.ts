import {
  AmbientLight, BackSide, Color, DirectionalLight, FogExp2, Light, Matrix4, Mesh, NoToneMapping, PCFShadowMap, PerspectiveCamera, PMREMGenerator,
  Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, type Object3D, type Texture, type WebGLRenderTarget
} from 'three'
import { BALANCE, BALANCE_LIGHT } from '../../data/balance'
import { CAMERA } from '../../data/camera'
import { CLOCK, SKY_PATH } from '../../data/daylight'
import { ROOM } from '../../data/dwellings'
import { RENDERING } from '../../data/rendering'
import { lerp } from '../core/math'
import { isWithin } from '../systems/Clock'
import type { GraphicsQuality, Vec3 } from '../types'
import type { GameAssets } from './AssetLibrary'
import { AdaptiveResolution } from './AdaptiveResolution'
import { ATMOSPHERE, ATMOSPHERE_GLSL, ATMOSPHERE_UNIFORMS, installAtmosphere } from './atmosphere'
import { createDaylight, daylightAt, glowAt, lightAt, sunAt, type Daylight } from './daylight'
import { PostProcess, tint } from './PostProcess'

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
  uniform vec3 uTint;
  uniform vec3 uDiscColor;
  uniform float uMoon;
  uniform float uStars;
  uniform vec3 uGround;
  uniform float uDesaturation;
  ${ATMOSPHERE_GLSL}
  float hash (vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  /** 空を升目に分け、一部の升に1つずつ星を置く */
  float stars (vec3 direction) {
    vec3 place = direction * 130.0;
    vec3 grid = floor(place);
    float seed = hash(grid);
    vec3 spot = vec3(hash(grid + 1.3), hash(grid + 2.7), hash(grid + 5.1)) * 0.5 + 0.25;
    float size = 0.1 + 0.16 * hash(grid + 9.2);
    return step(0.97, seed) * smoothstep(size, 0.0, length(place - grid - spot)) * (0.25 + 1.6 * pow(hash(grid + 7.7), 3.0));
  }
  void main () {
    vec3 direction = normalize(vDirection);
    float elevation = asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265;
    vec2 uv = vec2(atan(direction.z, direction.x) / 6.2831853 + uTurn, IMAGE_V);
    // 一周の継ぎ目で縮小画像が選ばれて線が出るのを防ぐ
    vec3 color = textureLod(uImage, uv, 0.0).rgb * uTint * uBrightness;
    #ifdef LIGHTING
      color = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), uDesaturation);
      color = mix(uGround, color, smoothstep(-0.05, 0.02, direction.y));
    #else
      float toward = max(dot(direction, uGlowDirection), 0.0);
      // 雲の厚い所では星を隠す
      float cloud = dot(color, vec3(0.2126, 0.7152, 0.0722)) / max(uBrightness, 0.001);
      color += vec3(0.75, 0.84, 1.0) * stars(direction) * uStars * (1.0 - smoothstep(0.12, 0.5, cloud));
      color += uDiscColor * (pow(toward, 5000.0) * 14.0 + pow(toward, 260.0) * 0.8 + pow(toward, 24.0) * 0.16) * (1.0 - uMoon);
      // 月は縁のはっきりした円に、海の模様をうっすら付ける
      float disc = smoothstep(0.99974, 0.9998, toward);
      float mare = 0.75 + 0.25 * sin(direction.x * 160.0 + 1.0) * sin(direction.z * 190.0 + direction.y * 120.0);
      color += uDiscColor * (disc * mare * 1.6 + pow(toward, 1500.0) * 0.1 + pow(toward, 40.0) * 0.035) * uMoon;
      color = mix(color, atmosphereColor(direction), 1.0 - smoothstep(0.0, 0.5, direction.y));
    #endif
    gl_FragColor = vec4(color, 1.0);
  }`

/** 空の写真で太陽のある所を、方向 sun に合わせるための横のずれ */
const turnOf = ({ x, z }: { x: number, z: number }) => RENDERING.sky.sunU - Math.atan2(z, x) / (Math.PI * 2)
/** 環境光は、旅の始まりの太陽の向きで一度だけ作り、後は回して使う */
const ENVIRONMENT_TURN = turnOf(sunAt(CLOCK.start, new Vector3()))

/** 描画、空、環境光、太陽と月の光、影を受け持つ。光は時刻、均衡、屋内かどうかの3つから決まる */
export class SceneRenderer {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
  private readonly renderer: WebGLRenderer
  private readonly post: PostProcess
  private readonly sun: DirectionalLight
  private readonly lightRotation = new Quaternion()
  private readonly lightDirection = new Vector3()
  private readonly moonlight: AmbientLight
  private readonly fog: FogExp2
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>
  private readonly environment: WebGLRenderTarget
  private readonly resizeObserver: ResizeObserver
  private readonly adaptive = new AdaptiveResolution()
  private samples = 0
  private balance = 0
  private indoors = 0
  private hour = NaN
  readonly daylight: Daylight = createDaylight()
  readonly multiDraw: boolean

  constructor (private readonly canvas: HTMLCanvasElement, assets: GameAssets, private quality: GraphicsQuality) {
    installAtmosphere()
    const settings = RENDERING.quality[quality]
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.multiDraw = this.renderer.extensions.has('WEBGL_multi_draw')
    // 色の変換は最後の合成でまとめて行う
    this.renderer.toneMapping = NoToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.post = new PostProcess(this.renderer, settings)
    this.samples = settings.samples

    const { fog, sun, shadow } = RENDERING
    this.scene.fog = this.fog = new FogExp2(fog.color, fog.density)
    this.environment = this.createEnvironment(assets.skyLight)
    this.scene.environment = this.environment.texture
    this.moonlight = new AmbientLight(SKY_PATH.moonlight.color, 0)

    this.sun = new DirectionalLight(sun.color, sun.intensity)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(settings.shadowMapSize)
    this.sun.shadow.bias = shadow.bias
    this.sun.shadow.normalBias = shadow.normalBias
    this.sun.shadow.radius = shadow.radius
    const frustum = this.sun.shadow.camera
    frustum.layers.enable(shadow.layer)
    frustum.left = -shadow.halfExtent
    frustum.right = shadow.halfExtent
    frustum.top = shadow.halfExtent
    frustum.bottom = -shadow.halfExtent
    frustum.near = 1
    frustum.far = shadow.depth
    frustum.updateProjectionMatrix()
    this.scene.add(this.sun, this.sun.target, this.moonlight)

    this.sky = this.createSky(assets.sky, false)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -1
    this.scene.add(this.sky)

    this.camera.rotation.order = 'YXZ'
    this.setHour(CLOCK.start)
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

  /** 時刻に合わせて、太陽と月、空、霧、環境光を変える */
  setHour (hour: number): void {
    if (hour === this.hour) return
    this.hour = hour
    this.applyLight()
  }

  /** 均衡に合わせて、日の光、環境光、色調を変える。balance は -100 (法) から 100 (混沌) */
  setBalance (balance: number): void {
    if (balance === this.balance) return
    this.balance = balance
    this.applyLight()
  }

  /** 屋内では、空からの光を弱める。0 で屋外、1 で部屋の中 */
  setIndoors (indoors: number): void {
    if (indoors === this.indoors) return
    this.indoors = indoors
    this.applyLight()
  }

  private applyLight (): void {
    const { balance, daylight, hour, indoors, lightDirection, scene, sun } = this
    const { grade, lightShafts } = RENDERING
    const mood = balance < 0 ? BALANCE_LIGHT.law : BALANCE_LIGHT.chaos
    const amount = Math.abs(balance) / BALANCE.limit
    const { light, intensity, ambient, moonlit, fog, fogGlow, dim } = daylightAt(hour, daylight)

    lightAt(hour, lightDirection)
    this.lightRotation.setFromRotationMatrix(new Matrix4().lookAt(lightDirection, new Vector3(), new Vector3(0, 1, 0)))
    // 夜は月の色を残し、均衡の色は控えめに乗せる
    sun.color.copy(light).lerp(new Color(mood.sun), amount * (1 - dim * 0.6))
    sun.intensity = intensity * lerp(1, mood.sunIntensity, amount)
    const indoorsRatio = lerp(1, ROOM.light, indoors)
    scene.environmentIntensity = ambient * lerp(1, mood.sky, amount) * indoorsRatio
    this.moonlight.intensity = moonlit * SKY_PATH.moonlight.intensity * indoorsRatio

    const glow = new Vector3()
    const moon = glowAt(hour, glow)
    Object.assign(ATMOSPHERE.glowDirection, { x: glow.x, y: glow.y, z: glow.z })
    Object.assign(ATMOSPHERE.glowColor, { x: fogGlow.r, y: fogGlow.g, z: fogGlow.b })
    ATMOSPHERE.shade.value = Math.min(1, ambient / RENDERING.sky.lightIntensity)
    this.fog.color.copy(fog)
    this.turnSky(moon)

    const night = lerp(1, SKY_PATH.nightSaturation, dim)
    this.post.setGrade({
      shadowTint: tint(grade.shadowTint).lerp(tint(SKY_PATH.nightTint), dim).lerp(tint(mood.shadowTint), amount),
      lightTint: tint(grade.lightTint).lerp(tint(mood.lightTint), amount),
      saturation: grade.saturation * night * lerp(1, mood.saturation, amount),
      shaftColor: sun.color,
      shafts: lightShafts.strength * lerp(1, SKY_PATH.nightShafts, dim),
      haze: new Color(mood.haze).multiplyScalar(lerp(1, SKY_PATH.nightHaze, dim)),
      hazeAmount: mood.hazeAmount * amount
    })
  }

  /** 空の写真の明るい所が、いつも太陽の方角に来るように回す。環境光も合わせて回す */
  private turnSky (moon: number): void {
    const { light, sky, skyTint, stars } = this.daylight
    const { uniforms } = this.sky.material
    const turn = turnOf(sunAt(this.hour, new Vector3()))
    uniforms.uTurn!.value = turn
    this.scene.environmentRotation.y = (turn - ENVIRONMENT_TURN) * Math.PI * 2
    uniforms.uTint!.value.copy(skyTint)
    uniforms.uBrightness!.value = sky
    uniforms.uStars!.value = stars
    uniforms.uMoon!.value = this.daylight.dim > 0 && isWithin(this.hour, SKY_PATH.handover.dusk, SKY_PATH.handover.dawn) ? 1 : 0
    uniforms.uDiscColor!.value.copy(light).multiplyScalar(uniforms.uMoon!.value > 0 ? moon * SKY_PATH.moon : 1)
    uniforms.fogColor!.value.copy(this.fog.color)
  }

  /** 影の範囲を主人公に追従させる。影のちらつきを防ぐためテクセル単位で動かす */
  focusSun (target: Vec3) {
    const texel = (RENDERING.shadow.halfExtent * 2) / RENDERING.quality[this.quality].shadowMapSize
    const inverse = this.lightRotation.clone().invert()
    const center = new Vector3(target.x, target.y, target.z).applyQuaternion(inverse)
    center.x = Math.round(center.x / texel) * texel
    center.y = Math.round(center.y / texel) * texel
    center.applyQuaternion(this.lightRotation)
    this.sun.target.position.copy(center)
    this.sun.position.copy(center).addScaledVector(this.lightDirection, RENDERING.sun.distance)
    // 同じ時刻の影用カメラで、描画の前に草木や岩を選ぶ
    this.sun.target.updateMatrixWorld()
    this.sun.updateMatrixWorld()
    this.sun.shadow.updateMatrices(this.sun)
    return { frustum: this.sun.shadow.getFrustum(), towardSun: this.lightDirection }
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
    const { brightness, ground, lightDesaturation } = RENDERING.sky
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
        ...ATMOSPHERE_UNIFORMS,
        fogColor: { value: new Color(RENDERING.fog.color) },
        uTurn: { value: ENVIRONMENT_TURN },
        uBrightness: { value: forLighting ? 1 : brightness },
        uTint: { value: new Color(0xffffff) },
        uDiscColor: { value: new Color(RENDERING.sun.color) },
        uMoon: { value: 0 },
        uStars: { value: 0 },
        uGround: { value: new Color(ground) },
        uDesaturation: { value: lightDesaturation }
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT
    })
    return new Mesh(new SphereGeometry(300, 32, 20), material)
  }
}
