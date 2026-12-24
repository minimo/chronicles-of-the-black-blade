import { Color, DoubleSide, MeshStandardMaterial, Vector2, type IUniform } from 'three'
import type { GameAssets, Surface } from '../rendering/AssetLibrary'
import { PACKED_NORMAL, patch } from '../rendering/shaderPatch'
import { NOISE } from './surfaceMaterials'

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

/** 法の祭壇の、刻まれた文字と結晶の光の強さ */
const RUNE_GLOW = 1.6
const CRYSTAL_GLOW = 0.55

export type BuildingMaterials = ReturnType<typeof createBuildingMaterials>

/** 部品に付けた材質の名前から、実際の材質を引く表。構造物と、手に入る武具や均衡で育つ物で共有する */
export function createBuildingMaterials (assets: GameAssets, time: IUniform<number>, chaos: IUniform<number>) {
  const { surfaces, cloth } = assets
  return {
    timber: createSurfaceMaterial(surfaces.timber, { color: 0x9c8a76, fade: 0.25 }),
    planks: createSurfaceMaterial(surfaces.planks, { color: 0xb8a892, fade: 0.15 }),
    thatch: createSurfaceMaterial(surfaces.thatch, { color: 0xb59a6c, fade: 0.35, stain: 0.6, twoSided: true }),
    plaster: createSurfaceMaterial(surfaces.plaster, { color: 0xcfc3ae, fade: 0.25, stain: 0.5 }),
    masonry: createSurfaceMaterial(surfaces.masonry, { color: 0xb9b4aa, fade: 0.25 }),
    rock: createSurfaceMaterial(surfaces.rock, { color: 0xb2b2ac, fade: 0.2 }),
    pale: createSurfaceMaterial(surfaces.rock, { color: 0xf2ede2, fade: 0.88, roughness: 0.78, normalScale: 0.75, stain: 0.45 }),
    black: createSurfaceMaterial(surfaces.rock, { color: 0x34303c, fade: 0.9, roughness: 0.62, normalScale: 1.3, veins: { color: 0x8a3dff, time, strength: chaos } }),
    bronze: createSurfaceMaterial(surfaces.bronze, { color: 0xb0aa98, fade: 0.2, roughness: 0.58, normalScale: 0.3, stain: 0.55, metal: true }),
    cloth: createSurfaceMaterial(cloth, { color: 0xc06a4c, fade: 0.8, roughness: 0.97, twoSided: true }),
    hide: createSurfaceMaterial(cloth, { color: 0x9a7452, fade: 0.8, roughness: 0.95, stain: 0.7, twoSided: true }),
    bone: createSurfaceMaterial(surfaces.plaster, { color: 0xd8cbaa, fade: 0.6, roughness: 0.7, normalScale: 0.6, stain: 0.7 }),
    iron: new MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.58, metalness: 0.85, vertexColors: true }),
    gilt: new MeshStandardMaterial({ color: 0xb99a5c, roughness: 0.34, metalness: 0.95, vertexColors: true }),
    crystal: new MeshStandardMaterial({
      color: 0xdfe9f5, emissive: 0xb9d4ff, emissiveIntensity: CRYSTAL_GLOW, roughness: 0.12, metalness: 0.05, vertexColors: true, flatShading: true
    }),
    rune: createGlow(0xcfe0ff, RUNE_GLOW),
    // 道端に育つ結晶。祭壇の物より小さいため、白く飛ばないよう暗くする
    frost: new MeshStandardMaterial({
      color: 0x8ea6c4, emissive: 0x6f9fe0, emissiveIntensity: 0.22, roughness: 0.14, metalness: 0.05, vertexColors: true, flatShading: true
    }),
    tendril: createSurfaceMaterial(surfaces.timber, {
      color: 0x5a3560, fade: 0.75, roughness: 0.45, normalScale: 1.4, stain: 0.5, veins: { color: 0xb23dff, time, strength: chaos }
    }),
    spore: createGlow(0xb35cff, 2.4),
    glow: createGlow(0xff9a45, 1.5),
    ember: createGlow(0xff4d12, 3.2),
    dark: new MeshStandardMaterial({ color: 0x080706, roughness: 1 })
  }
}

/** 法の祭壇の光を、均衡に応じた倍率で変える */
export function setLawGlow (materials: BuildingMaterials, strength: number): void {
  materials.rune.emissiveIntensity = RUNE_GLOW * strength
  materials.crystal.emissiveIntensity = CRYSTAL_GLOW * strength
}
