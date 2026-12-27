import {
  Color, Group, InstancedMesh, MeshStandardMaterial, PlaneGeometry, Matrix4, Quaternion, Vector3, type IUniform
} from 'three'
import { WORLD } from '../../data/world'
import { createRandom, lerp } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { patch } from '../rendering/shaderPatch'
import { InstancePool, thinOut, transform, type PoolView } from './instancing'
import { createFoliageMaterial, GUST_GLSL, withoutSpecular } from './surfaceMaterials'
import { TREE_VARIANTS, type TreePlacement } from './worldLayout'

/** 梢の揺れの大きさ (m) と、揺れ切る高さ (m) */
const SWAY = { sway: 0.34, swayHeight: 18 }
/** 個体差を共通にし、遠景画像と立体の従来の平均倍率の差を材質で補う */
const FAR_EXPOSURE = 0.6 / 0.925
const TREE_NAMES = ['fir_a', 'fir_b', 'fir_c'] as const
/** 遠景の木の画像に並ぶ3本の、元の高さと半径 (m) */
const FAR_TREES = [
  { height: 19.03, half: 4.76 },
  { height: 14.11, half: 3.53 },
  { height: 14.57, half: 3.64 }
]

/** 立体の木と1枚絵の木を、距離に応じて網点状に入れ替える */
function addCrossfade (material: MeshStandardMaterial, isNear: boolean): void {
  const { from, to } = WORLD.forests.detail
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', '#include <common>\nvarying float vSwap;')
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vSwap = smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, distance(cameraPosition.xz, instanceMatrix[3].xz));`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', '#include <common>\nvarying float vSwap;')
    shader.fragmentShader = patch(shader.fragmentShader, '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      {
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (${isNear ? 'vSwap > grain' : 'vSwap <= grain'}) discard;
      }`)
  }
  material.customProgramCacheKey = () => `${key}-swap-${isNear}`
}

/** 森の木。近くは立体、遠くはカメラへ向く1枚絵で描く */
export class ForestView {
  readonly object = new Group()
  private readonly pools: InstancePool[] = []

  /** seed は郡の乱数の種。distant は、歩ける範囲の外の木 */
  constructor (seed: number, trees: readonly TreePlacement[], distant: readonly TreePlacement[], assets: GameAssets, time: IUniform<number>) {
    const tints = this.addNearTrees(trees, assets, time, createRandom(seed + 3))
    this.addFarTrees([...trees, ...distant], assets, time, createRandom(seed + 77), tints)
  }

  update (view: PoolView): void {
    this.pools.forEach((pool) => pool.update(view))
  }

  private addNearTrees (
    trees: readonly TreePlacement[], assets: GameAssets, time: IUniform<number>, random: () => number
  ): ReadonlyMap<TreePlacement, Color> {
    const tints = new Map<TreePlacement, Color>()
    const { bark, branch } = assets
    const wood = new MeshStandardMaterial({ map: bark.color, normalMap: bark.normal, roughness: 0.95, color: 0xb0a89c })
    const leaves = createFoliageMaterial({
      map: branch.color, normalMap: branch.normal, wind: time, ...SWAY, alphaTest: 0.45,
      color: 0x8c9678, vertexColors: true, translucency: 0.45
    })
    addCrossfade(wood, true)
    addCrossfade(leaves, true)
    const { capacity, detail } = WORLD.forests
    for (let variant = 0; variant < TREE_VARIANTS; variant++) {
      const items = trees.filter((tree) => tree.variant === variant).map((tree) => {
        const color = new Color().setScalar(0.75 + random() * 0.35)
        tints.set(tree, color)
        return { matrix: transform(tree, tree.yaw, tree.scale), color }
      })
      for (const [part, material] of [['wood', wood], ['leaves', leaves]] as const) {
        const geometry = assets.trees[`${TREE_NAMES[variant]!}_${part}`]!
        // 重なりの多い葉は影だけ間引く
        const shadow = part === 'leaves' ? thinOut(geometry, 2, 1.12) : undefined
        const pool = new InstancePool(geometry, material, items, { capacity, range: detail.to, shadow })
        this.pools.push(pool)
        this.object.add(pool.object)
      }
    }
    return tints
  }

  private addFarTrees (
    trees: readonly TreePlacement[], assets: GameAssets, time: IUniform<number>, random: () => number,
    tints: ReadonlyMap<TreePlacement, Color>
  ): void {
    const material = new MeshStandardMaterial({
      map: assets.farTree, alphaTest: 0.45, alphaToCoverage: true, roughness: 1, color: 0x6d7862, envMapIntensity: 0.7
    })
    material.color.multiplyScalar(FAR_EXPOSURE)
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time
      shader.fragmentShader = withoutSpecular(shader.fragmentShader)
      shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
        uniform float uTime;
        ${GUST_GLSL}`)
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        vec3 placed = root + vec3(toward.y, 0.0, -toward.x) * position.x * size.x + vec3(0.0, position.y * size.y, 0.0);
        float bend = pow(clamp(position.y * size.y / ${SWAY.swayHeight.toFixed(1)}, 0.0, 1.0), 1.6) * ${SWAY.sway.toFixed(3)};
        placed.xz += vec2(1.0, 0.4) * gustAt(root.xz, uTime) * bend;
        vec4 mvPosition = viewMatrix * vec4(placed, 1.0);
        gl_Position = projectionMatrix * mvPosition;`)
        .replace('#include <defaultnormal_vertex>', `
        vec3 root = instanceMatrix[3].xyz;
        vec2 toward = normalize(cameraPosition.xz - root.xz);
        vec3 transformedNormal = normalize((viewMatrix * vec4(toward.x * 0.35, 0.9, toward.y * 0.35, 0.0)).xyz);`)
    }
    addCrossfade(material, false)
    FAR_TREES.forEach(({ height, half }, variant) => {
      const geometry = new PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0)
      const uv = geometry.attributes.uv!
      for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / FAR_TREES.length)
      const own = trees.filter((tree) => tree.variant === variant)
      const mesh = new InstancedMesh(geometry, material, Math.max(1, own.length))
      own.forEach((tree, i) => {
        const flip = random() < 0.5 ? -1 : 1
        mesh.setMatrixAt(i, new Matrix4().compose(
          new Vector3(tree.x, tree.y - 0.2, tree.z), new Quaternion(), new Vector3(half * 2 * tree.scale * flip, height * tree.scale, 1)
        ))
        // 左右反転と背景の乱数列を保ち、立体と重なる木は幹・葉と同じ色を使う。
        const backdrop = lerp(0.45, 0.75, random())
        mesh.setColorAt(i, tints.get(tree) ?? new Color().setScalar(backdrop / FAR_EXPOSURE))
      })
      mesh.count = own.length
      mesh.frustumCulled = false
      this.object.add(mesh)
    })
  }
}
