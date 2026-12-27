import { Color, Group, Matrix4, Quaternion, Vector3, type IUniform, type Material, type MeshStandardMaterial } from 'three'
import { CROPS, gatherHomesteads, type Crop, type Plot } from '../../data/homesteads'
import { createRandom, lerp, localToWorld } from '../core/math'
import type { ModelPart } from '../rendering/AssetLibrary'
import { patch } from '../rendering/shaderPatch'
import { InstancePool, type PoolItem, type PoolView } from './instancing'
import { GUST_GLSL } from './surfaceMaterials'
import type { Terrain } from './Terrain'

const UP = new Vector3(0, 1, 0)
/** 作物の影と形が気にならなくなる、画面上の大きさ */
const MINIMUM_SIZE = 0.008

/** 株の根元を留めたまま、風で穂先をなびかせる */
function swaying (source: MeshStandardMaterial, wind: IUniform<number>, sway: number, height: number): MeshStandardMaterial {
  const material = source.clone()
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>\nuniform float uTime;\n${GUST_GLSL}`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      {
        vec2 root = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float tall = clamp(position.y / ${height.toFixed(2)}, 0.0, 1.0);
        float wave = gustAt(root, uTime) + sin(uTime * 3.7 + root.x * 1.9 + root.y * 2.3) * 0.18;
        transformed.x += wave * tall * tall * ${sway.toFixed(3)};
        transformed.z += wave * 0.5 * tall * tall * ${sway.toFixed(3)};
      }
      #endif`)
  }
  material.customProgramCacheKey = () => `crop-${sway}-${height}`
  return material
}

/** 畑の畝と作物。株ごとに向きと大きさを変え、種類ごとに1回で描く */
export class FieldView {
  readonly object = new Group()
  private readonly pools: InstancePool[] = []

  constructor (
    private readonly terrain: Terrain, structures: Record<string, ModelPart[]>, materials: Record<string, Material>, wind: IUniform<number>
  ) {
    const { seed, homesteads } = terrain.county
    const random = createRandom(seed + 21)
    const { plots } = gatherHomesteads(homesteads)
    const partsOf = (model: string) => {
      const parts = structures[model]
      if (!parts) throw new Error(`素材がありません: ${model}`)
      return parts.map(({ geometry, material: { name } }) => {
        const material = materials[name]
        if (!material) throw new Error(`作物の材質がありません: ${name}`)
        return { geometry, material }
      })
    }
    const furrows = plots.flatMap((plot) => this.layFurrows(plot, random))
    for (const { geometry, material } of partsOf('furrow')) this.add(new InstancePool(geometry, material, furrows, { minimumSize: MINIMUM_SIZE }))
    for (const crop of Object.keys(CROPS) as Crop[]) {
      const { model, sway, height } = CROPS[crop]
      const items = plots.filter((plot) => plot.crop === crop).flatMap((plot) => this.sow(plot, random))
      if (items.length === 0) continue
      for (const { geometry, material } of partsOf(model)) {
        const own = sway > 0 ? swaying(material as MeshStandardMaterial, wind, sway, height) : material
        this.add(new InstancePool(geometry, own, items, { minimumSize: MINIMUM_SIZE }))
      }
    }
  }

  private add (pool: InstancePool): void {
    this.pools.push(pool)
    this.object.add(pool.object)
  }

  update (view: PoolView): void {
    this.pools.forEach((pool) => pool.update(view))
  }

  /** 畝ごとに、中心からの奥行きを返す */
  private rowsOf ({ crop, depth }: Plot): number[] {
    const { row } = CROPS[crop]
    const count = Math.max(1, Math.floor(depth / row))
    return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * row)
  }

  private place (plot: Plot, side: number, front: number, turn: number, scale: Vector3, tone: number): PoolItem {
    const spot = localToWorld([side, 0, front], { x: plot.x, y: 0, z: plot.z }, plot.yaw)
    const position = new Vector3(spot.x, this.terrain.heightAt(spot.x, spot.z), spot.z)
    const matrix = new Matrix4().compose(position, new Quaternion().setFromAxisAngle(UP, plot.yaw + turn), scale)
    return { matrix, color: new Color(tone, tone, tone) }
  }

  private layFurrows (plot: Plot, random: () => number): PoolItem[] {
    const count = Math.round(plot.width)
    const length = plot.width / count
    return this.rowsOf(plot).flatMap((front) => Array.from({ length: count }, (_, i) =>
      this.place(plot, (i - (count - 1) / 2) * length, front, 0, new Vector3(length, 1, CROPS[plot.crop].row / 0.72), lerp(0.86, 1.06, random()))))
  }

  private sow (plot: Plot, random: () => number): PoolItem[] {
    const { gap, scale: [small, large], row } = CROPS[plot.crop]
    const count = Math.floor((plot.width - 0.4) / gap)
    return this.rowsOf(plot).flatMap((front) => Array.from({ length: count }, (_, i) => {
      const jitter = () => (random() - 0.5) * gap * 0.3
      const size = lerp(small, large, random())
      const side = (i - (count - 1) / 2) * gap + jitter()
      return this.place(plot, side, front + jitter() * (row / gap) * 0.6, random() * Math.PI * 2, new Vector3(size, size, size), lerp(0.8, 1.08, random()))
    }).filter(() => random() > 0.04))
  }
}
