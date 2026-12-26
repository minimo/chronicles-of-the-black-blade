import {
  Color, CylinderGeometry, DoubleSide, Frustum, Group, Matrix4, Mesh, MeshStandardMaterial, TorusGeometry, type PerspectiveCamera
} from 'three'
import { AUDIO, type Ground } from '../../data/audio'
import { ALTAR_GLOW } from '../../data/balance'
import { ABANDONED } from '../../data/dwellings'
import type { ChestId } from '../../data/places'
import { PALETTE, RENDERING } from '../../data/rendering'
import { WORLD } from '../../data/world'
import { createRandom, lerp, localToWorld } from '../core/math'
import type { Door } from '../entities/Door'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Daylight } from '../rendering/daylight'
import { disposeObject } from '../rendering/disposeObject'
import type { FireSound } from '../audio/Ambience'
import type { Vec3 } from '../types'
import { Backdrop } from './Backdrop'
import { createBuildingMaterials, setLawGlow, setWindowLight, type BuildingMaterials } from './buildingMaterials'
import { createMotes, Fire, LightPool, type LightSource } from './fire'
import { DwellingView } from './DwellingView'
import { FieldView } from './FieldView'
import { ForestView } from './ForestView'
import { GroundCover } from './GroundCover'
import { GroundView } from './GroundView'
import { GrowthView } from './GrowthView'
import { InstancePool, merge, transform, type PoolView } from './instancing'
import { PlantField } from './PlantField'
import { RelicsView } from './RelicsView'
import { RuinsView } from './RuinsView'
import { createSmoke } from './SmokeView'
import { StructureView } from './StructureView'
import type { Terrain } from './Terrain'
import type { Room, WorldLayout } from './worldLayout'

/** 炎を描く距離 (m) */
const FIRE_RANGE = 150
/** 影の範囲の角までの距離。画面の外にある物の影を描くかどうかに使う */
const SHADOW_REACH = RENDERING.shadow.halfExtent * 1.15

/** 石の床に乗っているとみなす、地形からの高さ (m) */
const ON_FLOOR = 0.12

/** 世界の見た目。配置は物理コライダーと同じデータを参照する */
export class WorldView {
  readonly object = new Group()
  private readonly time = { value: 0 }
  private readonly ground: GroundView
  private readonly forest: ForestView
  private readonly plants: PlantField
  private readonly structures: StructureView
  private readonly dwellings: DwellingView
  private readonly fields: FieldView
  private readonly relics: RelicsView
  private readonly growth: GrowthView
  /** 構造物の材質。住人の持つ道具とも共用する */
  readonly materials: BuildingMaterials
  /** 混沌の祭壇の割れ目から漏れる光の強さ */
  private readonly chaosGlow = { value: 1 }
  private readonly altars: { source: LightSource, intensity: number, sign: number }[] = []
  private readonly rocks: InstancePool[]
  private readonly cover: GroundCover
  private readonly fires: { object: Group, x: number, z: number }[] = []
  /** 燃える音を立てる火 */
  readonly fireSounds: FireSound[] = []
  private readonly lights: LightPool
  private readonly frustum = new Frustum()

  constructor (private readonly terrain: Terrain, layout: WorldLayout, private readonly assets: GameAssets, doors: readonly Door[]) {
    const cover = this.cover = new GroundCover(terrain, layout.footprints)
    const { seed, ruins } = terrain.county
    const backdrop = new Backdrop(terrain, assets)
    this.ground = new GroundView(terrain, cover, assets)
    this.materials = createBuildingMaterials(assets, this.time, this.chaosGlow)
    this.structures = new StructureView(layout, assets, this.time, this.materials)
    this.dwellings = new DwellingView(layout, doors, assets.structures, this.materials, this.time)
    this.fireSounds.push(...this.dwellings.fireSounds)
    this.fields = new FieldView(terrain, assets.structures, this.materials, this.time)
    this.relics = new RelicsView(layout, assets, this.materials.pale, this.time)
    this.growth = new GrowthView(terrain, cover, assets, this.materials)
    this.forest = new ForestView(seed, layout.trees, backdrop.trees, assets, this.time)
    this.plants = new PlantField(terrain, cover, assets, this.time)
    this.rocks = this.createRocks(layout)
    this.lights = new LightPool([...this.addTorches(), ...this.addCampfires(), ...this.addVotiveLights(), ...this.addGlows()])
    this.object.add(
      this.ground.object, backdrop.object, ...(ruins ? [new RuinsView(ruins, terrain, assets, this.time).object] : []), this.structures.object,
      this.dwellings.object, this.fields.object, createSmoke(layout.chimneys.filter(({ model }) => !ABANDONED.includes(model)), this.time),
      this.relics.object, this.growth.object, this.forest.object, this.plants.object, ...this.rocks.map((pool) => pool.mesh), this.lights.object
    )
  }

  /** 場所ごとの見た目に関わる、旅の進み具合 */
  updateProgress (dt: number, eye: Vec3, opened: ReadonlySet<ChestId>, balance: number): void {
    this.relics.update(dt, eye, opened)
    this.growth.update(eye, balance)
    const glowOf = (sign: number) => {
      const lean = (balance / 100) * sign
      return lerp(1, lean > 0 ? ALTAR_GLOW.toward : ALTAR_GLOW.away, Math.abs(lean))
    }
    for (const { source, intensity, sign } of this.altars) source.intensity = intensity * glowOf(sign)
    setLawGlow(this.materials, glowOf(-1))
    this.chaosGlow.value = glowOf(1)
  }

  /** 窓を時刻に合わせる */
  setDaylight ({ windows, sky }: Daylight): void {
    setWindowLight(this.materials, windows, sky / RENDERING.sky.brightness)
  }

  /** 戸の開き具合と、中にいる部屋の灯り。share は屋内になじんだ割合 */
  updateDwellings (alpha: number, eye: Vec3, inside: Room | null, share: number): LightSource[] {
    this.dwellings.update(alpha, eye, inside)
    return this.dwellings.lights(inside, share)
  }

  /** focus は主人公の位置。影と灯りはカメラではなく主人公の周りに出す。moving は動き回る光 */
  update (time: number, camera: PerspectiveCamera, focus: Vec3, moving: readonly LightSource[] = []): void {
    this.time.value = time
    const eye = camera.position
    this.frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const view: PoolView = { frustum: this.frustum, eye, shadowCenter: focus, shadowRadius: SHADOW_REACH }
    this.forest.update(view)
    this.plants.update(view)
    this.rocks.forEach((pool) => pool.update(view))
    this.structures.update(eye)
    this.fields.update(view)
    this.lights.update(time, focus, moving)
    for (const { object, x, z } of this.fires) object.visible = Math.hypot(x - eye.x, z - eye.z) < FIRE_RANGE
  }

  /** 足元の地面の種類。地形より高い所は、石の床や段とみなす */
  groundAt ({ x, y, z }: Vec3): Ground {
    return y - this.terrain.heightAt(x, z) > ON_FLOOR ? 'stone' : this.cover.groundAt(x, z)
  }

  /** 林の中か。0 から 1 */
  woodsAt (x: number, z: number): number {
    return this.cover.woodsAt(x, z)
  }

  /** 下草の量を 0 から 1 の割合で変える */
  setPlantDensity (ratio: number): void {
    this.plants.setDensity(ratio)
  }

  dispose (): void {
    this.plants.dispose()
    this.ground.dispose()
    disposeObject(this.object)
    this.object.removeFromParent()
  }

  private createRocks (layout: WorldLayout): InstancePool[] {
    const random = createRandom(this.terrain.county.seed + 4)
    return [...new Set(layout.rocks.map((rock) => rock.model))].map((model) => {
      const { geometry, material } = this.assets.rocks[model]!
      const items = layout.rocks.filter((rock) => rock.model === model).map((rock) => ({
        matrix: transform(rock.position, rock.yaw, rock.scale), color: new Color(0xc3c6c4).multiplyScalar(0.62 + random() * 0.25)
      }))
      return new InstancePool(geometry, material, items, { minimumSize: 0.006 })
    })
  }

  // ---- 灯り ----

  private addTorches (): LightSource[] {
    const { height, poleRadius } = WORLD.torch
    const iron = new MeshStandardMaterial({ color: PALETTE.iron, roughness: 0.55, metalness: 0.85, side: DoubleSide })
    const pole = merge([
      new CylinderGeometry(poleRadius * 0.38, poleRadius * 0.5, height - 0.1, 10).translate(0, (height - 0.1) / 2, 0),
      new CylinderGeometry(poleRadius * 0.8, poleRadius * 0.8, 0.05, 10).translate(0, height * 0.55, 0),
      new CylinderGeometry(0.21, 0.09, 0.2, 14, 1, true).translate(0, height, 0),
      new CylinderGeometry(0.2, 0.2, 0.02, 14).translate(0, height + 0.06, 0),
      new TorusGeometry(0.215, 0.016, 6, 20).rotateX(Math.PI / 2).translate(0, height + 0.1, 0),
      ...[0, 1, 2].map((i) => new CylinderGeometry(0.016, 0.02, 0.46, 6)
        .translate(0, -0.2, 0).rotateX(-0.72).translate(0, 0.32, 0).rotateY((i * Math.PI * 2) / 3))
    ])
    return this.terrain.county.torches.map(({ x, z }) => {
      const y = this.terrain.heightAt(x, z)
      const mesh = new Mesh(pole, iron)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.position.set(x, y, z)
      this.object.add(mesh)
      this.fireSounds.push({ position: { x, y: y + height, z }, gain: AUDIO.fire.torch })
      return this.addFire({ x, y: y + height + 0.04, z }, 1)
    })
  }

  private addCampfires (): LightSource[] {
    return this.terrain.county.campfires.map(({ x, z, height, size }) => {
      const y = this.terrain.heightAt(x, z)
      // 薪を中央へ向けて組む
      const parts = this.assets.ruins.log ?? []
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2
        for (const { geometry, material } of parts) {
          const log = new Mesh(geometry, material)
          log.position.set(x + Math.sin(angle) * 0.22, y + 0.24, z + Math.cos(angle) * 0.22)
          log.rotation.set(0, angle + Math.PI / 2, 0.5, 'YXZ')
          log.scale.setScalar(0.2)
          log.castShadow = log.receiveShadow = true
          this.object.add(log)
        }
      }
      this.fireSounds.push({ position: { x, y, z }, gain: AUDIO.fire.campfire * size })
      return this.addFire({ x, y: y + height, z }, size)
    })
  }

  private addFire (position: Vec3, size: number): LightSource {
    const fire = new Fire(this.time, this.fires.length * 13.7, size)
    fire.object.position.set(position.x, position.y, position.z)
    this.object.add(fire.object)
    this.fires.push({ object: fire.object, x: position.x, z: position.z })
    const { color, intensity, distance, flicker } = RENDERING.torch
    return { position: { ...position, y: position.y + 0.55 }, color, intensity: intensity * size, distance: distance * size, flicker }
  }

  /** 祠と、広場の女神像などに供えた小さな火。1か所に並ぶ灯は1つの灯りにまとめる */
  private addVotiveLights (): LightSource[] {
    const { height, front, size, color, intensity, distance, flicker, reach } = RENDERING.votiveFlame
    const dish = new CylinderGeometry(0.075, 0.045, 0.05, 16).translate(0, -0.02, 0)
    const iron = new MeshStandardMaterial({ color: PALETTE.iron, roughness: 0.55, metalness: 0.85 })
    const { shrines, offerings } = this.terrain.county
    const lit = shrines.map((shrine) => ({ ...shrine, lamps: [{ side: 0, front, height }] }))
    return [...lit, ...offerings].map(({ x, z, yaw, lamps }) => {
      const ground = this.terrain.heightAt(x, z)
      const spots = lamps.map((lamp) => {
        const spot = localToWorld([lamp.side, lamp.height, lamp.front], { x, y: ground, z }, yaw)
        const fire = new Fire(this.time, this.fires.length * 13.7, size)
        const bowl = new Mesh(dish, iron)
        for (const object of [fire.object, bowl]) object.position.set(spot.x, spot.y, spot.z)
        this.object.add(fire.object, bowl)
        this.fires.push({ object: fire.object, x, z })
        return spot
      })
      // 火のすぐ奥に立つ像が白く飛ばないよう、照らす点は火より手前の上に置く
      const middle = spots[Math.floor(spots.length / 2)]!
      const position = { x: middle.x + Math.sin(yaw) * reach.front, y: middle.y + reach.up, z: middle.z + Math.cos(yaw) * reach.front }
      return { position, color, intensity, distance, flicker }
    })
  }

  private addGlows (): LightSource[] {
    return Object.entries(this.terrain.county.altars).map(([id, { x, z, glow: { height, color, intensity, distance } }]) => {
      const y = this.terrain.heightAt(x, z)
      const motes = createMotes(this.time, color, 7)
      motes.position.set(x, y, z)
      this.object.add(motes)
      const source = { position: { x, y: y + height, z }, color, intensity, distance, flicker: 0.12 }
      this.altars.push({ source, intensity, sign: id === 'chaos' ? 1 : -1 })
      return source
    })
  }
}
