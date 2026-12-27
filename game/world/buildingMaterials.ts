import { BatchedMesh, Color, DoubleSide, Mesh, MeshStandardMaterial, Vector2, type BufferGeometry, type IUniform, type Material } from 'three'
import type { GameAssets, ModelPart, Surface } from '../rendering/AssetLibrary'
import { makeLevels, type Level } from '../rendering/detail'
import { PACKED_NORMAL, patch } from '../rendering/shaderPatch'
import { merge, transform } from './instancing'
import { NOISE } from './surfaceMaterials'
import type { PlacedObject } from './worldLayout'

interface SurfaceOptions {
  /** 画像に掛ける色 */
  color?: number
  /** 画像の色みを抜く割合。別の石や布に見せるときに使う */
  fade?: number
  roughness?: number
  normalScale?: number
  /** 雨だれと土汚れの濃さ */
  stain?: number
  twoSided?: boolean
  /** 画像の青が高さではなく金属の割合を表す */
  metal?: boolean
  /** 割れ目から漏れる光。strength は均衡で変わる明るさ */
  veins?: { color: number, time: IUniform<number>, strength: IUniform<number> }
}

export function createSurfaceMaterial (surface: Surface, options: SurfaceOptions = {}): MeshStandardMaterial {
  const { color = 0xffffff, fade = 0, roughness = 0.92, normalScale = 1, stain = 0.35, twoSided = false, metal = false, veins } = options
  const material = new MeshStandardMaterial({
    map: surface.color, normalMap: surface.detail, normalScale: new Vector2(normalScale, normalScale), roughness,
    metalness: metal ? 1 : 0, color: new Color(color), vertexColors: true
  })
  if (twoSided) material.side = DoubleSide
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFade = { value: fade }
    shader.uniforms.uStain = { value: stain }
    if (veins) {
      shader.uniforms.uVein = { value: new Color(veins.color) }
      shader.uniforms.uTime = veins.time
      shader.uniforms.uVeinStrength = veins.strength
    }
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vPlace;')
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vec4 place = vec4(position, 1.0);
      #ifdef USE_BATCHING
        place = batchingMatrix * place;
      #endif
      #ifdef USE_INSTANCING
        place = instanceMatrix * place;
      #endif
      vPlace = (modelMatrix * place).xyz;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      varying vec3 vPlace;
      uniform float uFade;
      uniform float uStain;
      ${veins ? 'uniform vec3 uVein; uniform float uTime; uniform float uVeinStrength;' : ''}
      ${NOISE}`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `
      vec3 painted = texture2D(map, vMapUv).rgb;
      float relief = texture2D(normalMap, vNormalMapUv).b;
      diffuseColor.rgb *= mix(painted, vec3(dot(painted, vec3(0.3, 0.6, 0.1))), uFade);
      vec2 along = vec2(vPlace.x + vPlace.z, vPlace.y);
      float worn = softNoise(along * vec2(1.1, 0.4)) * 0.6 + softNoise(along * vec2(3.7, 1.3)) * 0.4;
      diffuseColor.rgb *= mix(1.0, mix(0.5, 1.2, worn), uStain);`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <normal_fragment_maps>', PACKED_NORMAL)
    shader.fragmentShader = metal
      ? patch(patch(shader.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, roughness, relief);'),
          '#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * relief;')
      : patch(shader.fragmentShader, '#include <roughnessmap_fragment>',
          'float roughnessFactor = clamp(roughness + 0.08 - relief * 0.16, 0.05, 1.0);')
    if (veins) {
      shader.fragmentShader = patch(shader.fragmentShader, '#include <emissivemap_fragment>', `
        {
          // 二つの向きの縞が打ち消し合う細い線だけを光らせ、岩の割れ目に見せる
          float vein = abs(softNoise(along * 2.3 + vPlace.y * 0.7) - softNoise(along.yx * 2.9 + 11.0));
          float line = smoothstep(0.045, 0.0, vein) * smoothstep(0.35, 0.75, softNoise(along * 0.9 + 4.0));
          float pulse = 0.6 + 0.4 * sin(uTime * 1.3 + vPlace.y * 1.7);
          totalEmissiveRadiance += uVein * line * pulse * 3.4 * uVeinStrength;
        }`)
    }
  }
  material.customProgramCacheKey = () => `surface-${metal}-${Boolean(veins)}`
  return material
}

function createGlow (color: number, strength: number): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: 0x0a0806, emissive: color, emissiveIntensity: strength, roughness: 1 })
}

/** 外から見た窓の灯りと、部屋の中から見た油紙の明るさ */
const WINDOW_GLOW = 1.5
const PANE_GLOW = 0.55

/** 画像を貼らない、色だけの材質。陰は頂点の色に焼き込んである */
function createPlain (color: number, roughness = 0.9, twoSided = false): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, vertexColors: true, ...(twoSided && { side: DoubleSide }) })
}

/** 艶のない無地の材質。色を頂点に移し、plain の1つにまとめて描く */
const FLAT = new Set(['bread', 'meat', 'coal', 'sawdust', 'straw', 'herb', 'leaf', 'turnip', 'grain', 'flower'])
/** 影を落とさなくてよい材質。光る面と、壁や穴の奥に張った面 */
const SHADOWLESS = new Set(['glow', 'ember', 'dark', 'pane'])

/** 同じ材質の構造物をまとめ、同じ部品の頂点は1度だけ持つ。表示範囲はカメラと影で別々に判定する */
export function batchStructures (
  list: readonly PlacedObject[], structures: GameAssets['structures'], materials: Record<string, Material>,
  register?: (placed: PlacedObject, set: (level: Level) => void) => void
): BatchedMesh[] {
  const groups = new Map<string, Map<ModelPart, PlacedObject[]>>()
  for (const placed of list) {
    const { model } = placed
    const parts = structures[model]
    if (!parts) throw new Error(`素材がありません: ${model}`)
    for (const part of parts) {
      const name = part.material.name
      if (!materials[name]) throw new Error(`構造物の材質がありません: ${name}`)
      const key = FLAT.has(name) ? 'plain' : name
      if (!groups.has(key)) groups.set(key, new Map())
      const group = groups.get(key)!
      if (!group.has(part)) group.set(part, [])
      group.get(part)!.push(placed)
    }
  }
  return [...groups].map(([key, group]) => {
    let vertices = 0
    let indices = 0
    let instances = 0
    const parts = [...group].map(([{ geometry, material }, placements]) => {
      const source = key === material.name ? geometry : geometry.clone()
      if (source !== geometry) tint(source, (materials[material.name] as MeshStandardMaterial).color)
      const levels = register ? makeLevels(source, true) : [source]
      for (const shape of new Set(levels)) {
        vertices += shape.getAttribute('position').count
        indices += shape.index?.count ?? 0
      }
      instances += placements.length
      return { geometry, levels, placements }
    })
    const batch = new BatchedMesh(instances, vertices, indices, materials[key])
    batch.castShadow = !SHADOWLESS.has(key)
    batch.receiveShadow = true
    batch.sortObjects = false
    for (const { geometry, levels, placements } of parts) {
      const ids = new Map<BufferGeometry, number>()
      for (const shape of new Set(levels)) {
        ids.set(shape, batch.addGeometry(shape))
        if (shape !== geometry) shape.dispose()
      }
      const choices = levels.map(shape => ids.get(shape)!)
      for (const placed of placements) {
        const instance = batch.addInstance(choices[0]!)
        batch.setMatrixAt(instance, transform(placed.position, placed.yaw, placed.scale))
        if (ids.size > 1) register?.(placed, level => batch.setGeometryIdAt(instance, choices[level]!))
      }
    }
    // 初めて描くときに遠景でも、近景へ戻したときの範囲まで含めておく
    batch.computeBoundingSphere()
    return batch
  })
}

/** 部品を材質ごとに1つの形へまとめ、描画の回数を抑える。形は置く場所へ動かしたものを渡し、まとめた後に解放する */
export function mergeParts (parts: readonly { name: string, geometry: BufferGeometry }[], materials: Record<string, Material>): Mesh[] {
  const groups = new Map<string, BufferGeometry[]>()
  for (const { name, geometry } of parts) {
    const material = materials[name]
    if (!material) throw new Error(`構造物の材質がありません: ${name}`)
    const key = FLAT.has(name) ? 'plain' : name
    if (key !== name) tint(geometry, (material as MeshStandardMaterial).color)
    groups.set(key, [...groups.get(key) ?? [], geometry])
  }
  return [...groups].map(([name, geometries]) => {
    const mesh = new Mesh(merge(geometries), materials[name])
    mesh.castShadow = !SHADOWLESS.has(name)
    mesh.receiveShadow = true
    return mesh
  })
}

function tint (geometry: BufferGeometry, { r, g, b }: Color): void {
  const color = geometry.getAttribute('color')
  for (let i = 0; i < color.count; i++) color.setXYZ(i, color.getX(i) * r, color.getY(i) * g, color.getZ(i) * b)
}

/** 砦の石塔の石材。城壁と同じ画像を使い、部品に焼き込んだ陰を掛ける */
function createFortStone (assets: GameAssets, part: 'wall' | 'trim'): MeshStandardMaterial {
  const source = assets.ruins.tower?.find(({ material }) => material.name.includes(part))
  if (!source) throw new Error(`砦の石材がありません: ${part}`)
  const material = source.material.clone()
  material.vertexColors = true
  return material
}

export type BuildingMaterials = ReturnType<typeof createBuildingMaterials>

/** 部品に付けた材質の名前から、実際の材質を引く表。構造物と、手に入る武具や均衡で育つ物で共有する */
export function createBuildingMaterials (assets: GameAssets, time: IUniform<number>, veinGlow: IUniform<number>) {
  const { surfaces, cloth } = assets
  return {
    timber: createSurfaceMaterial(surfaces.timber, { color: 0x9c8a76, fade: 0.25 }),
    planks: createSurfaceMaterial(surfaces.planks, { color: 0xb8a892, fade: 0.15 }),
    thatch: createSurfaceMaterial(surfaces.thatch, { color: 0xb59a6c, fade: 0.35, stain: 0.6, twoSided: true }),
    hay: createSurfaceMaterial(surfaces.thatch, { color: 0xffdf96, fade: 0.8, twoSided: true }),
    plaster: createSurfaceMaterial(surfaces.plaster, { color: 0xcfc3ae, fade: 0.25, stain: 0.5 }),
    masonry: createSurfaceMaterial(surfaces.masonry, { color: 0xb9b4aa, fade: 0.25 }),
    fort_wall: createFortStone(assets, 'wall'),
    fort_trim: createFortStone(assets, 'trim'),
    rock: createSurfaceMaterial(surfaces.rock, { color: 0xb2b2ac, fade: 0.2 }),
    pale: createSurfaceMaterial(surfaces.rock, { color: 0xf2ede2, fade: 0.88, roughness: 0.78, normalScale: 0.75, stain: 0.45 }),
    bronze: createSurfaceMaterial(surfaces.bronze, { color: 0xb0aa98, fade: 0.2, roughness: 0.58, normalScale: 0.3, stain: 0.55, metal: true }),
    cloth: createSurfaceMaterial(cloth, { color: 0xc06a4c, fade: 0.8, roughness: 0.97, twoSided: true }),
    hide: createSurfaceMaterial(cloth, { color: 0x9a7452, fade: 0.8, roughness: 0.95, stain: 0.7, twoSided: true }),
    bone: createSurfaceMaterial(surfaces.plaster, { color: 0xd8cbaa, fade: 0.6, roughness: 0.7, normalScale: 0.6, stain: 0.7 }),
    iron: new MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.58, metalness: 0.85, vertexColors: true }),
    // 道端に育つ結晶。白く飛ばないよう暗くする
    frost: new MeshStandardMaterial({
      color: 0x8ea6c4, emissive: 0x6f9fe0, emissiveIntensity: 0.22, roughness: 0.14, metalness: 0.05, vertexColors: true, flatShading: true
    }),
    tendril: createSurfaceMaterial(surfaces.timber, {
      color: 0x5a3560, fade: 0.75, roughness: 0.45, normalScale: 1.4, stain: 0.5, veins: { color: 0xb23dff, time, strength: veinGlow }
    }),
    spore: createGlow(0xb35cff, 2.4),
    glow: createGlow(0xff9a45, WINDOW_GLOW),
    ember: createGlow(0xff4d12, 3.2),
    dark: new MeshStandardMaterial({ color: 0x080706, roughness: 1 }),
    // 暮らしの道具と食べ物
    linen: createSurfaceMaterial(cloth, { color: 0xc9bda6, fade: 0.92, roughness: 0.96, stain: 0.25, twoSided: true }),
    soil: createSurfaceMaterial(surfaces.plaster, { color: 0x4a3524, fade: 0.7, roughness: 1, normalScale: 1.5, stain: 0.4 }),
    clay: createSurfaceMaterial(surfaces.plaster, { color: 0x8f5a3c, fade: 0.8, roughness: 0.88, normalScale: 0.6, stain: 0.3 }),
    plain: createPlain(0xffffff, 0.88, true),
    glaze: createPlain(0x4c5a4e, 0.35),
    bread: createPlain(0x9a6532, 0.85),
    water: createPlain(0x2a3638, 0.08),
    meat: createPlain(0x6e2f26, 0.6),
    fish: createPlain(0x8b8f8c, 0.42),
    coal: createPlain(0x17161a, 0.8),
    sawdust: createPlain(0xb58f5c, 1),
    straw: createPlain(0xa38a55, 0.95, true),
    herb: createPlain(0x5c663c, 0.85, true),
    leaf: createPlain(0x587238, 0.72, true),
    turnip: createPlain(0xb9a2b0, 0.6),
    grain: createPlain(0xb8954e, 0.85, true),
    flower: createPlain(0xa98cc0, 0.8, true),
    // 油紙を張った窓。外の明るさが透ける
    pane: new MeshStandardMaterial({ color: 0x8a7a5a, emissive: 0xffd9a0, emissiveIntensity: PANE_GLOW, roughness: 0.9 })
  }
}

/** 窓を時刻に合わせる。lit は外から見える灯り、open は部屋の中から見た外の明るさで、どちらも旅の始まりの時刻を 1 とする */
export function setWindowLight (materials: BuildingMaterials, lit: number, open: number): void {
  materials.glow.emissiveIntensity = WINDOW_GLOW * lit
  materials.pane.emissiveIntensity = PANE_GLOW * open
}
