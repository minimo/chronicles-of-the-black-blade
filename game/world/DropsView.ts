import {
  AdditiveBlending, Box3, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, Mesh, Points, Quaternion, ShaderMaterial, Vector3,
  type Object3D
} from 'three'
import type { ItemId } from '../../data/items'
import { DROPS, LOOT, type LootPiece } from '../../data/loot'
import { clamp, lerp, smoothstep, TAU } from '../core/math'
import { createLyingGear } from '../entities/heroRig'
import type { GameAssets } from '../rendering/AssetLibrary'
import { disposeObject } from '../rendering/disposeObject'
import type { CombatEvent } from '../systems/combatEvents'
import type { Drop } from '../systems/Drops'
import type { Vec3 } from '../types'
import type { Clearing } from './PlantField'

type PieceId = LootPiece['id']

interface Lying {
  model: Object3D
  /** 地面に置いたときの向き */
  rest: Quaternion
}

/** 拾われて、主人公へ吸い込まれていく物 */
interface Pull extends Lying {
  id: PieceId
  from: Vec3
  /** 右へ膨らむなら 1、左なら -1 */
  side: number
  since: number
}

const UP = new Vector3(0, 1, 0)
/** 地面の傾きを測る幅 (m) */
const SLOPE_SPAN = 0.25
/** 落ちる間に回る量 (rad) */
const TUMBLE = TAU * 0.8
/** 品物の縁から外へ、草を寝かせる幅 (m)。手前の草にも隠れないようにする */
const CLEARED = 0.35

const GLINT_VERTEX = `
  attribute float seed;
  attribute float strength;
  uniform float uTime;
  uniform float uHeight;
  uniform float uSpread;
  uniform float uSize;
  uniform vec2 uLimits;
  varying float vGlow;
  varying float vPixels;
  float hash (float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  void main () {
    // 粒ごとに時期をずらして瞬き、消えるたびに場所を移す
    float turn = uTime * (0.55 + hash(seed) * 0.4) + hash(seed + 3.1) * 20.0;
    float beat = seed + floor(turn) * 0.37;
    float flash = max(0.0, sin(fract(turn) * 3.14159));
    flash *= flash * flash;
    vec3 place = position + vec3(hash(beat) - 0.5, hash(beat + 5.3) * 0.9 + 0.12, hash(beat + 9.7) - 0.5) * uSpread;
    vec4 view = viewMatrix * vec4(place, 1.0);
    gl_Position = projectionMatrix * view;
    float pixels = uSize * uHeight * projectionMatrix[1][1] * 0.5 / max(-view.z, 0.1);
    vPixels = clamp(pixels, uLimits.x * uHeight, uLimits.y * uHeight) * (0.55 + 0.45 * flash);
    vGlow = flash * strength;
    gl_PointSize = vPixels;
    // 見えない粒は、画面の外へ出して描かない
    if (vGlow < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`

const GLINT_FRAGMENT = `
  uniform vec3 uColor;
  varying float vGlow;
  varying float vPixels;
  void main () {
    // 縦に長い十字の光条。小さく映るときは、途切れないよう太くする
    vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
    float thin = clamp(vPixels * 0.3, 2.5, 13.0);
    float upright = max(0.0, 1.0 - p.x * thin) * max(0.0, 1.0 - p.y);
    float level = max(0.0, 1.0 - p.y * thin) * max(0.0, 1.0 - p.x * 1.5);
    float core = max(0.0, 1.0 - length(p) * 2.4);
    gl_FragColor = vec4(uColor * (upright + level * 0.7 + core * core * 1.4) * vGlow, 1.0);
  }`

/** 敵が落とす物の形。品物は素材から、剣と盾は主人公が持つ物から作る */
function createModel (id: PieceId, assets: GameAssets): Object3D {
  const parts = assets.drops[id]
  if (!parts) {
    const gear = id === 'gold' ? null : createLyingGear(id, assets)
    if (!gear) throw new Error(`地面に落ちた形がありません: ${id}`)
    return gear
  }
  const model = new Group()
  for (const { geometry, material } of parts) {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    model.add(mesh)
  }
  return model
}

/** 地面に落ちている物と、遠くから見つけるためのきらめき、拾われて主人公へ吸い込まれていく物 */
export class DropsView {
  readonly object = new Group()
  /** 品物ごとの元の形。描画の準備で材質が用意されるよう、隠したまま場面に置く */
  private readonly originals = new Map<PieceId, Object3D>()
  /** 品物ごとの、草を寝かせる幅の半分 (m) */
  private readonly widths = new Map<PieceId, number>()
  private readonly models = new Map<Drop, Lying>()
  private pulls: Pull[] = []
  private time = 0
  private readonly glints: Points<BufferGeometry, ShaderMaterial>
  private readonly turn = new Quaternion()

  constructor (assets: GameAssets, private readonly groundHeight: (x: number, z: number, fromY: number) => number | null) {
    const ids = new Set<PieceId>(['gold', ...Object.values(LOOT).flatMap(({ items }) => items.map(({ id }): ItemId => id))])
    for (const id of ids) {
      const model = createModel(id, assets)
      model.visible = false
      this.originals.set(id, model)
      const { x, z } = new Box3().setFromObject(model).getSize(new Vector3())
      this.widths.set(id, Math.max(x, z) / 2 + CLEARED)
      this.object.add(model)
    }
    this.glints = this.createGlints()
    this.object.add(this.glints)
  }

  handle (event: CombatEvent): void {
    if (event.type !== 'pickUp') return
    const { drop } = event
    const lying = this.models.get(drop) ?? this.addModel(drop)
    this.models.delete(drop)
    this.pulls.push({ ...lying, id: drop.piece.id, from: drop.position, side: Math.sin(drop.yaw) < 0 ? -1 : 1, since: this.time })
  }

  /** 吸い込まれる途中の物を片付ける */
  settle (): void {
    this.pulls.forEach(({ model }) => model.removeFromParent())
    this.pulls = []
  }

  /** focus は主人公の位置 */
  update (time: number, alpha: number, drops: readonly Drop[], focus: Vec3): void {
    this.time = time
    this.updatePulls(focus)
    for (const [drop, { model }] of this.models) {
      if (drops.includes(drop)) continue
      model.removeFromParent()
      this.models.delete(drop)
    }
    const { count, near, far } = DROPS.glint
    const { position, strength } = this.glints.geometry.attributes
    drops.forEach((drop, i) => {
      const { model, rest } = this.models.get(drop) ?? this.addModel(drop)
      const place = drop.positionAt(alpha)
      const progress = drop.progressAt(alpha)
      const distance = Math.hypot(place.x - focus.x, place.z - focus.z)
      model.visible = distance < DROPS.viewDistance
      model.position.set(place.x, place.y, place.z)
      model.quaternion.copy(rest).multiply(this.turn.setFromAxisAngle(UP, (1 - progress) * TUMBLE))
      const glow = progress < 1 ? 0 : smoothstep(near[0], near[1], distance) * (1 - smoothstep(far[0], far[1], distance))
      for (let k = i * count; k < (i + 1) * count; k++) {
        position!.setXYZ(k, place.x, place.y, place.z)
        strength!.setX(k, glow)
      }
    })
    this.glints.visible = drops.length > 0
    if (drops.length === 0) return
    this.glints.geometry.setDrawRange(0, drops.length * count)
    this.glints.material.uniforms.uTime!.value = time
    position!.needsUpdate = strength!.needsUpdate = true
  }

  /** 主人公が動いても追いつくよう、道のりは毎回、今の位置まで取り直す */
  private updatePulls (focus: Vec3): void {
    const { duration, chest, lift, swing, spin, shrink } = DROPS.pull
    this.pulls = this.pulls.filter(({ model, rest, from, side, since }) => {
      const t = (this.time - since) / duration
      if (t >= 1) {
        model.removeFromParent()
        return false
      }
      const dx = focus.x - from.x
      const dz = focus.z - from.z
      const away = Math.hypot(dx, dz) || 1
      // 初めはゆっくり浮き、近づくほど速く引き寄せられる
      const along = t * t
      const bow = Math.sin(t * Math.PI)
      const aside = bow * swing * side / away
      model.position.set(
        lerp(from.x, focus.x, along) - dz * aside, lerp(from.y, focus.y + chest, along) + bow * lift, lerp(from.z, focus.z, along) + dx * aside
      )
      model.quaternion.copy(rest).multiply(this.turn.setFromAxisAngle(UP, along * spin * side))
      model.scale.setScalar(1 - clamp((t - shrink[0]) / (shrink[1] - shrink[0]), 0, 1))
      return true
    })
  }

  /** 地面に着いた物と、そこから吸い込まれていく物のまわりの、草を寝かせる所。focus に近い順 */
  clearings (drops: readonly Drop[], focus: Vec3): Clearing[] {
    const away = ({ x, z }: Clearing) => Math.hypot(x - focus.x, z - focus.z)
    const lying = drops.filter(({ landed }) => landed).map(({ piece: { id }, position }) => ({ id, from: position }))
    return [...lying, ...this.pulls].map(({ id, from: { x, z } }) => ({ x, z, radius: this.widths.get(id)! }))
      .sort((a, b) => away(a) - away(b))
  }

  private addModel (drop: Drop): Lying {
    const model = this.originals.get(drop.piece.id)!.clone()
    this.object.add(model)
    const rest = new Quaternion().setFromUnitVectors(UP, this.slopeAt(drop.position)).multiply(this.turn.setFromAxisAngle(UP, drop.yaw))
    const added = { model, rest }
    this.models.set(drop, added)
    return added
  }

  /** 長い剣が坂に刺さらないよう、地面の傾きに合わせる */
  private slopeAt ({ x, y, z }: Vec3): Vector3 {
    const at = (dx: number, dz: number) => {
      const height = this.groundHeight(x + dx, z + dz, y + SLOPE_SPAN * 2)
      // 段の縁や壁際では、傾けない
      return height === null || Math.abs(height - y) > SLOPE_SPAN ? y : height
    }
    return new Vector3(at(-SLOPE_SPAN, 0) - at(SLOPE_SPAN, 0), SLOPE_SPAN * 2, at(0, -SLOPE_SPAN) - at(0, SLOPE_SPAN)).normalize()
  }

  private createGlints (): Points<BufferGeometry, ShaderMaterial> {
    const { count, spread, size, minimum, maximum, color, brightness } = DROPS.glint
    const total = DROPS.limit * count
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(total * 3), 3).setUsage(DynamicDrawUsage))
    geometry.setAttribute('strength', new Float32BufferAttribute(new Float32Array(total), 1).setUsage(DynamicDrawUsage))
    geometry.setAttribute('seed', new Float32BufferAttribute(Array.from({ length: total }, (_, i) => i * 1.618), 1))
    const points = new Points(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, vertexShader: GLINT_VERTEX, fragmentShader: GLINT_FRAGMENT,
      uniforms: {
        uTime: { value: 0 }, uHeight: { value: 720 }, uSpread: { value: spread }, uSize: { value: size }, uLimits: { value: [minimum, maximum] },
        uColor: { value: new Color(color).multiplyScalar(brightness) }
      }
    }))
    points.frustumCulled = false
    points.visible = false
    // 解像度は自動で変わるため、描く先の画素数に合わせる
    points.onBeforeRender = (renderer) => {
      points.material.uniforms.uHeight!.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height
    }
    return points
  }

  dispose (): void {
    disposeObject(this.object)
    this.glints.geometry.dispose()
    this.glints.material.dispose()
    this.object.removeFromParent()
  }
}
