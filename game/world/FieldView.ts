import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, TorusGeometry, Vector3
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PALETTE } from '../../data/rendering'
import { TEST_FIELD } from '../../data/testField'
import { clamp, createRandom, lerp, smoothstep, valueNoise } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { createClothMaterial } from '../rendering/clothMaterial'
import { disposeObject } from '../rendering/disposeObject'
import { Backdrop } from './Backdrop'
import { createRampPoints, TREE_VARIANTS, type FieldLayout } from './fieldLayout'
import { Fire } from './fire'
import { createBlockGeometry, createFacetGeometry, createPillarGeometry } from './stonework'
import { createFoliageMaterial, createGroundMaterial, createStoneMaterial } from './surfaceMaterials'
import type { Terrain } from './Terrain'

const UP = new Vector3(0, 1, 0)
const TREE_NAMES = ['fir_a', 'fir_b', 'fir_c'] as const

interface Instance {
  matrix: Matrix4
  color: Color
}

function transform (x: number, y: number, z: number, yaw: number, scale: number, stretch = 1): Matrix4 {
  return new Matrix4().compose(
    new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(scale, scale * stretch, scale)
  )
}

function merge (geometries: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(geometries)
  if (!merged) throw new Error('形状を結合できませんでした')
  geometries.forEach((geometry) => geometry.dispose())
  return merged
}

/** 人が踏み固めた道からの距離 */
function pathDistance (x: number, z: number): number {
  return Math.abs(x + Math.sin(z * 0.25) * 0.8)
}

/** テストフィールドの見た目。配置は物理コライダーと同じデータを参照する */
export class FieldView {
  readonly object = new Group()
  private readonly random = createRandom(TEST_FIELD.seed + 1)
  private readonly time = { value: 0 }
  private readonly fires: Fire[] = []
  /** 画質に応じて数を減らせる下草 */
  private readonly plants: { mesh: InstancedMesh, total: number }[] = []
  private density = 1

  constructor (private readonly terrain: Terrain, private readonly layout: FieldLayout, private readonly assets: GameAssets) {
    const ground = createGroundMaterial(assets)
    this.addGround(ground)
    this.object.add(new Backdrop(terrain, assets, ground).object)
    this.addStonework()
    this.addTrees()
    this.addRocks()
    this.addProps()
    this.addPlants()
    this.addTorches()
    this.addBanners()
  }

  update (time: number, eye: Vec3): void {
    this.time.value = time
    const { viewDistance, thinning } = TEST_FIELD.plants
    for (const { mesh, total } of this.plants) {
      const { center, radius } = mesh.boundingSphere!
      const distance = Math.hypot(center.x - eye.x, center.z - eye.z) - radius
      mesh.visible = distance < viewDistance
      // 並びは無作為なので、数を減らすだけで全体が均等にまばらになる
      const share = lerp(1, thinning.minimum, smoothstep(thinning.from, viewDistance, distance))
      mesh.count = Math.max(1, Math.floor(total * this.density * share))
    }
    this.fires.forEach((fire) => fire.update())
  }

  /** 下草の量を 0 から 1 の割合で変える */
  setPlantDensity (ratio: number): void {
    this.density = ratio
  }

  dispose (): void {
    disposeObject(this.object)
    this.object.removeFromParent()
  }

  private addMesh (geometry: BufferGeometry, material: MeshStandardMaterial): Mesh {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this.object.add(mesh)
    return mesh
  }

  /** 区画ごとに分けて並べ、画面と影の範囲の外を描かずに済ませる */
  private addInstances (
    geometry: BufferGeometry, material: MeshStandardMaterial, instances: Instance[], chunk: number, castShadow = true
  ): InstancedMesh[] {
    const chunks = new Map<string, Instance[]>()
    for (const instance of instances) {
      const [x, z] = [instance.matrix.elements[12]!, instance.matrix.elements[14]!]
      const key = `${Math.floor(x / chunk)},${Math.floor(z / chunk)}`
      const list = chunks.get(key)
      if (list) list.push(instance)
      else chunks.set(key, [instance])
    }
    return [...chunks.values()].map((list) => {
      const mesh = new InstancedMesh(geometry, material, list.length)
      list.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, color)
      })
      mesh.computeBoundingSphere()
      mesh.castShadow = castShadow
      mesh.receiveShadow = true
      this.object.add(mesh)
      return mesh
    })
  }

  // ---- 地面 ----

  private isPaved (x: number, z: number): number {
    const { walls } = TEST_FIELD
    const hall = walls[2]!
    const inside = Math.min(
      smoothstep(7.6, 6.2, Math.abs(x)), smoothstep(hall.z - 0.4, hall.z + 0.6, z) * smoothstep(-6.6, -9.2, z)
    )
    const ring = smoothstep(6.8, 5.4, Math.hypot(x + 17, z - 1))
    const worn = valueNoise(x * 0.45 + 31, z * 0.45 + 31)
    return clamp(Math.max(inside, ring) * smoothstep(0.16, 0.52, worn + 0.1), 0, 1)
  }

  private addGround (material: MeshStandardMaterial): void {
    const { segments, size } = this.terrain
    const count = segments + 1
    const positions: number[] = []
    const layers: number[] = []
    const paving: number[] = []
    const indices: number[] = []
    for (let ix = 0; ix < count; ix++) {
      for (let iz = 0; iz < count; iz++) {
        const x = this.terrain.coordinate(ix)
        const z = this.terrain.coordinate(iz)
        positions.push(x, this.terrain.heightAtIndex(ix, iz), z)
        const slope = this.terrain.slopeAt(clamp(x, 1 - size / 2, size / 2 - 1), clamp(z, 1 - size / 2, size / 2 - 1))
        const detail = valueNoise(x * 0.5, z * 0.5)
        const stony = smoothstep(0.52, 0.82, slope + (detail - 0.5) * 0.3)
        const trodden = z < 19 && z > -9 ? 1 - smoothstep(0.9, 3, pathDistance(x, z) + (detail - 0.5) * 1.6) : 0
        const dirt = Math.max(trodden, smoothstep(0.72, 0.9, detail) * 0.6)
        const woods = smoothstep(0.4, 0.68, valueNoise(x * 0.09 + 20, z * 0.09 + 20) + smoothstep(24, 40, Math.hypot(x, z)) * 0.3)
        const paved = this.isPaved(x, z) * (1 - stony)
        const rest = (1 - stony) * (1 - paved)
        layers.push(rest * (1 - dirt) * (1 - woods), rest * (1 - dirt) * woods, rest * dirt, stony)
        paving.push(paved)
        if (ix < segments && iz < segments) {
          const i00 = ix * count + iz
          const i10 = i00 + count
          indices.push(i00, i00 + 1, i10, i10, i00 + 1, i10 + 1)
        }
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('layers', new Float32BufferAttribute(layers, 4))
    geometry.setAttribute('paving', new Float32BufferAttribute(paving, 1))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    this.addMesh(geometry, material)
  }

  // ---- 石造物 ----

  private addStonework (): void {
    const { walls, platform, stairs, pillars, ramp } = TEST_FIELD
    const { wall, floor } = this.assets
    const height = (x: number, z: number) => this.terrain.heightAt(x, z)
    const parts = [
      ...walls.map((block, i) => createBlockGeometry(block, wall.height, {
        base: height(block.x, block.z), ruin: block.height > 2 ? 1.3 : 0.42, seed: i + 1
      })),
      ...[platform, ...stairs].map((block, i) => createBlockGeometry(block, wall.height, { base: height(block.x, block.z), seed: i + 20, joined: true })),
      ...pillars.map((pillar, i) => createPillarGeometry(pillar, wall.height, height(pillar.x, pillar.z), i + 1)),
      ...pillars.flatMap((pillar, i) => {
        const { x, z, radius } = pillar
        const slab = { x, z, width: radius * 2.05, depth: radius * 2.05, height: 0.26, yaw: i * 0.13 }
        const base = height(x, z)
        return pillar.height > 4
          ? [createBlockGeometry(slab, wall.height, { base }), createBlockGeometry(slab, wall.height, { base: base + pillar.height - 0.26 })]
          : [createBlockGeometry(slab, wall.height, { base })]
      })
    ]
    parts.push(...this.createRubble())
    const rampBase = height(ramp.x, ramp.z)
    const values = createRampPoints(ramp, rampBase)
    const corners = Array.from({ length: values.length / 3 }, (_, i) => new Vector3().fromArray(values, i * 3))
    parts.push(createFacetGeometry(corners, [[1, 0, 4, 5], [0, 2, 4, 4], [3, 1, 5, 5], [2, 3, 5, 4]], rampBase))
    const stone = createStoneMaterial(wall, 0.86)
    // 斜路は面の向きが一定でないため、裏側も描く
    stone.side = DoubleSide
    this.addMesh(merge(parts), stone)

    // 基壇の床石。物理の高さから数mmだけ浮かせる
    const top = rampBase + platform.height
    const half = platform.width / 2 - 0.16
    const deck = createFacetGeometry([
      new Vector3(platform.x - half, top, platform.z + half), new Vector3(platform.x + half, top, platform.z + half),
      new Vector3(platform.x + half, top, platform.z - half), new Vector3(platform.x - half, top, platform.z - half)
    ], [[0, 1, 2, 3]], top - 2)
    this.addMesh(deck, createStoneMaterial(floor, 0.8))
  }

  /** 壁と折れた柱の足元に転がる石。小さいため当たり判定は持たない */
  private createRubble (): BufferGeometry[] {
    const { walls, pillars, rubble } = TEST_FIELD
    const random = this.random
    const stone = (x: number, z: number, size: number): BufferGeometry => {
      const width = size * lerp(0.8, 1.5, random())
      const geometry = createBlockGeometry(
        { x: 0, z: 0, width, depth: size, height: size * lerp(0.55, 0.85, random()) }, this.assets.wall.height, { base: 0, seed: random() * 50, sunk: 0 }
      )
      const tilt = new Quaternion().setFromEuler(new Euler((random() - 0.5) * 0.9, random() * 6.28, (random() - 0.5) * 0.9))
      const y = this.terrain.heightAt(x, z) - size * 0.22
      return geometry.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), tilt, new Vector3(1, 1, 1)))
    }
    const scattered = (count: number, at: () => [number, number]) => Array.from({ length: count }, () => {
      const [x, z] = at()
      return stone(x, z, lerp(rubble.size.min, rubble.size.max, random() ** 2.2))
    })
    return [
      ...walls.flatMap((wall) => {
        const length = Math.max(wall.width, wall.depth)
        const sin = Math.sin(wall.yaw ?? 0)
        const cos = Math.cos(wall.yaw ?? 0)
        return scattered(Math.round(length * rubble.perMeter), () => {
          const side = random() < 0.5 ? -1 : 1
          const along = (random() - 0.5) * length
          const away = side * (Math.min(wall.width, wall.depth) / 2 + 0.1 + random() ** 2 * rubble.spread)
          const [lx, lz] = wall.width > wall.depth ? [along, away] : [away, along]
          return [wall.x + lx * cos + lz * sin, wall.z - lx * sin + lz * cos]
        })
      }),
      ...pillars.filter((pillar) => pillar.height <= 4).flatMap((pillar) => scattered(rubble.perPillar, () => {
        const angle = random() * Math.PI * 2
        const away = pillar.radius + 0.2 + random() ** 1.5 * rubble.spread
        return [pillar.x + Math.sin(angle) * away, pillar.z + Math.cos(angle) * away]
      }))
    ]
  }

  // ---- 木と岩 ----

  private addTrees (): void {
    const { trees, bark, branch } = this.assets
    const wood = new MeshStandardMaterial({ map: bark.color, normalMap: bark.normal, roughness: 0.95, color: 0xb0a89c })
    const leaves = createFoliageMaterial({
      map: branch.color, normalMap: branch.normal, wind: this.time, sway: 0.34, swayHeight: 18, alphaTest: 0.45,
      color: 0x8c9678, vertexColors: true, translucency: 0.45
    })
    for (let variant = 0; variant < TREE_VARIANTS; variant++) {
      const name = TREE_NAMES[variant]!
      const instances = this.layout.trees.filter((tree) => tree.variant === variant).map((tree) => ({
        matrix: transform(tree.x, tree.y, tree.z, tree.yaw, tree.scale),
        color: new Color().setScalar(0.75 + this.random() * 0.35)
      }))
      this.addInstances(trees[`${name}_wood`]!, wood, instances, TEST_FIELD.trees.chunk)
      this.addInstances(trees[`${name}_leaves`]!, leaves, instances, TEST_FIELD.trees.chunk)
    }
  }

  private addRocks (): void {
    const models = [...new Set(this.layout.rocks.map((rock) => rock.model))]
    for (const model of models) {
      const { geometry, material } = this.assets.rocks[model]!
      this.addInstances(geometry, material, this.layout.rocks.filter((rock) => rock.model === model).map((rock) => ({
        matrix: transform(rock.position.x, rock.position.y, rock.position.z, rock.yaw, rock.scale),
        color: new Color(0xc3c6c4).multiplyScalar(0.62 + this.random() * 0.25)
      })), TEST_FIELD.trees.chunk)
    }
  }

  private addProps (): void {
    for (const { model, x, z, yaw, scale } of TEST_FIELD.props) {
      for (const { geometry, material } of this.assets.ruins[model] ?? []) {
        const mesh = this.addMesh(geometry, material)
        mesh.position.set(x, this.terrain.heightAt(x, z) - 0.06, z)
        mesh.rotation.y = yaw
        mesh.scale.setScalar(scale)
      }
    }
  }

  // ---- 下草 ----

  /** 斜面、道、石造物を避けて下草を散らす */
  private scatter (
    options: { count: number, radius: number, maxSlope: number }, margin: number,
    accept: (x: number, z: number) => boolean, place: (x: number, y: number, z: number) => Instance
  ): Instance[] {
    const instances: Instance[] = []
    for (let i = 0; i < options.count; i++) {
      const x = (this.random() * 2 - 1) * options.radius
      const z = (this.random() * 2 - 1) * options.radius
      if (this.terrain.slopeAt(x, z) > options.maxSlope || !accept(x, z)) continue
      if (z < 19 && z > -9 && pathDistance(x, z) < 1.1 + margin + valueNoise(x, z) * 0.9) continue
      if (this.isPaved(x, z) > 0.35) continue
      if (this.layout.blocks.some((b) => {
        const reach = b.yaw ? Math.max(b.width, b.depth) / 2 : 0
        return Math.abs(x - b.x) < (reach || b.width / 2) + margin && Math.abs(z - b.z) < (reach || b.depth / 2) + margin
      })) continue
      instances.push(place(x, this.terrain.heightAt(x, z), z))
    }
    return instances
  }

  private addPlants (): void {
    const { plants, grass } = this.assets
    const settings = TEST_FIELD.plants
    const random = this.random
    const add = (geometry: BufferGeometry, material: MeshStandardMaterial, instances: Instance[], castShadow: boolean) => {
      for (const mesh of this.addInstances(geometry, material, instances, settings.chunk, castShadow)) {
        this.plants.push({ mesh, total: mesh.count })
      }
    }
    const tone = (x: number, z: number) => {
      const patch = valueNoise(x * 0.11 + 20, z * 0.11 + 20)
      return new Color(0x7f8a58).lerp(new Color(0xa08a5c), smoothstep(0.35, 0.85, patch)).multiplyScalar(0.6 + random() * 0.4)
    }

    // 板に貼った草むら。4種類の画像を使い分ける
    const cards = createFoliageMaterial({
      map: grass, wind: this.time, sway: 0.08, swayHeight: 0.45, alphaTest: 0.3, rootShade: 0.2, translucency: 0.5
    })
    for (let variant = 0; variant < 4; variant++) {
      const placed = this.scatter({ ...settings.grass, count: Math.floor(settings.grass.count / 4) }, 0.05,
        (x, z) => random() < smoothstep(0.02, 0.42, valueNoise(x * 0.16 + 70, z * 0.16 + 70)),
        (x, y, z) => ({ matrix: transform(x, y - 0.03, z, random() * 6.28, lerp(0.75, 1.35, random()), lerp(0.8, 1.25, random())), color: tone(x, z) }))
      add(createGrassCards(variant, random), cards, placed, false)
    }

    const spread = (
      names: string[], options: { count: number, radius: number, maxSlope: number }, margin: number, size: [number, number],
      sway: number, swayHeight: number, castShadow: boolean, accept: (x: number, z: number) => boolean
    ) => {
      const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
      for (const name of names) {
        const { geometry, material } = plants[name]!
        const foliage = materials.get(material) ?? createFoliageMaterial({
          map: material.map!, normalMap: material.normalMap ?? undefined, wind: this.time, sway, swayHeight,
          alphaTest: 0.35, rootShade: swayHeight * 0.3, translucency: 0.55
        })
        materials.set(material, foliage)
        const placed = this.scatter({ ...options, count: Math.floor(options.count / names.length) }, margin, accept, (x, y, z) => ({
          matrix: transform(x, y - 0.02, z, random() * 6.28, lerp(size[0], size[1], random())), color: tone(x, z).multiplyScalar(1.3)
        }))
        add(geometry, foliage, placed, castShadow)
      }
    }
    const inWoods = (x: number, z: number) => valueNoise(x * 0.09 + 20, z * 0.09 + 20) + smoothstep(24, 40, Math.hypot(x, z)) * 0.3 > 0.55
    spread(['grass0', 'grass1', 'grass2', 'grass3', 'dry1', 'dry2'], settings.clumps, 0.02, [0.9, 1.7], 0.05, 0.4, false, () => true)
    spread(['fern0', 'fern1', 'fern2', 'fern3'], settings.ferns, 0.3, [0.8, 1.6], 0.05, 0.6, true, inWoods)
    spread(['shrub0', 'shrub1', 'shrub2'], settings.shrubs, 0.7, [0.6, 1.1], 0.08, 1.8, true, inWoods)
  }

  // ---- 灯りと布 ----

  private addTorches (): void {
    const { torches, torch } = TEST_FIELD
    const iron = new MeshStandardMaterial({ color: PALETTE.iron, roughness: 0.55, metalness: 0.85 })
    const { height, poleRadius } = torch
    const pole = merge([
      new CylinderGeometry(poleRadius * 0.38, poleRadius * 0.5, height - 0.1, 10).translate(0, (height - 0.1) / 2, 0),
      new CylinderGeometry(poleRadius * 0.8, poleRadius * 0.8, 0.05, 10).translate(0, height * 0.55, 0),
      new CylinderGeometry(0.21, 0.09, 0.2, 14, 1, true).translate(0, height, 0),
      new CylinderGeometry(0.2, 0.2, 0.02, 14).translate(0, height + 0.06, 0),
      new TorusGeometry(0.215, 0.016, 6, 20).rotateX(Math.PI / 2).translate(0, height + 0.1, 0),
      ...[0, 1, 2].map((i) => new CylinderGeometry(0.016, 0.02, 0.46, 6)
        .translate(0, -0.2, 0).rotateX(-0.72).translate(0, 0.32, 0).rotateY((i * Math.PI * 2) / 3))
    ])
    iron.side = DoubleSide
    torches.forEach(({ x, z }, i) => {
      const y = this.terrain.heightAt(x, z)
      this.addMesh(pole, iron).position.set(x, y, z)
      const fire = new Fire(this.time, i * 13.7)
      fire.object.position.set(x, y + height + 0.04, z)
      this.object.add(fire.object)
      this.fires.push(fire)
    })
  }

  private addBanners (): void {
    const { cloth } = this.assets
    const material = createClothMaterial(cloth, { color: PALETTE.banner, hem: 1, wind: { time: this.time, length: 2.3 } })
    for (const { x, z, y } of TEST_FIELD.banners) {
      const geometry = new PlaneGeometry(1, 2.3, 16, 30).translate(0, -1.15, 0)
      const position = geometry.attributes.position!
      for (let i = 0; i < position.count; i++) {
        const drop = -position.getY(i) / 2.3
        const px = position.getX(i)
        position.setZ(i, Math.sin(px * 11 + drop * 2 + x) * 0.016 * (0.5 + drop) + 0.07)
        // 裾をほつれた形にする
        const frayed = 2.3 - (valueNoise(px * 7 + x, 4) * 0.5 + valueNoise(px * 25, x) * 0.16) * smoothstep(0.7, 1, drop)
        position.setY(i, Math.max(position.getY(i), -frayed))
      }
      const uv = geometry.attributes.uv!
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
      geometry.computeVertexNormals()
      this.addMesh(geometry, material).position.set(x, y - 0.5, z)
    }
  }
}

/** 小さな草の板を不規則に散らした株。法線は上へ向け、地面と同じ明るさにする */
function createGrassCards (variant: number, random: () => number): BufferGeometry {
  const cards = Array.from({ length: 5 }, (_, i) => {
    const angle = i * 2.5 + random()
    const away = 0.12 + random() * 0.3
    const height = lerp(0.34, 0.52, random())
    const card = new PlaneGeometry(height * 2.05, height).translate(0, height / 2, 0)
      .rotateX((random() - 0.5) * 0.5).rotateY(random() * Math.PI)
      .translate(Math.sin(angle) * away, 0, Math.cos(angle) * away)
    const uv = card.attributes.uv!
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (variant + 1 - uv.getY(k)) / 4)
    const normal = card.attributes.normal!
    for (let k = 0; k < normal.count; k++) normal.setXYZ(k, normal.getX(k) * 0.25, 0.94, normal.getZ(k) * 0.25)
    return card
  })
  return merge(cards)
}
