import {
  BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3
} from 'three'
import { TEST_FIELD } from '../../data/testField'
import { createRandom, lerp, smoothstep, valueNoise } from '../core/math'
import type { GameAssets } from '../rendering/AssetLibrary'
import { withoutSpecular } from './surfaceMaterials'
import type { Terrain } from './Terrain'

const UP = new Vector3(0, 1, 0)
/** 遠景の木の画像に並ぶ3本の、元の高さと半径 (m) */
const FAR_TREES = [
  { height: 19.03, half: 4.76 },
  { height: 14.11, half: 3.53 },
  { height: 14.57, half: 3.64 }
]

/** 歩ける範囲の外側。山並み、森、廃城を置いて奥行きを作る */
export class Backdrop {
  readonly object = new Group()
  private readonly inner: number

  constructor (private readonly terrain: Terrain, assets: GameAssets, ground: MeshStandardMaterial) {
    this.inner = terrain.size / 2
    this.addHills(ground)
    this.addForest(assets)
    this.addLandmarks(assets)
  }

  /** 正方形の地形の縁から外へ、なだらかに山へつなぐ */
  private heightAt (x: number, z: number): number {
    const edge = Math.max(Math.abs(x), Math.abs(z))
    const scale = this.inner / Math.max(edge, this.inner)
    const border = this.terrain.heightAt(x * scale, z * scale)
    const away = smoothstep(0, TEST_FIELD.backdrop.outer - this.inner, edge - this.inner)
    const ridge = valueNoise(x * 0.011 + 40, z * 0.011 + 40) * 0.7 + valueNoise(x * 0.034 + 7, z * 0.034 + 7) * 0.3
    const rough = (valueNoise(x * 0.09, z * 0.09) - 0.5) * 6 * Math.min(1, (edge - this.inner) / 20)
    return border * (1 - away) + rough + away * TEST_FIELD.backdrop.height * ridge ** 1.5 * 1.7
  }

  private addHills (ground: MeshStandardMaterial): void {
    const { outer, rings } = TEST_FIELD.backdrop
    // 内側の縁が地形の縁の頂点と一致するよう、同じ刻みで正方形の周囲をたどる
    const { segments } = this.terrain
    const spokes = segments * 4
    const positions: number[] = []
    const layers: number[] = []
    const indices: number[] = []
    for (let ring = 0; ring <= rings; ring++) {
      const edge = lerp(this.inner, outer, (ring / rings) ** 1.6)
      for (let spoke = 0; spoke <= spokes; spoke++) {
        const along = ((spoke % segments) / segments) * 2 - 1
        const side = Math.floor(spoke / segments) % 4
        const [ux, uz] = side === 0 ? [along, 1] : side === 1 ? [1, -along] : side === 2 ? [-along, -1] : [-1, along]
        const x = ux! * edge
        const z = uz! * edge
        positions.push(x, this.heightAt(x, z), z)
        const stony = smoothstep(0.45, 0.8, valueNoise(x * 0.05 + 3, z * 0.05 + 3))
        layers.push(0.3, 0.7 * (1 - stony), 0, stony)
        if (ring === rings || spoke === spokes) continue
        const a = ring * (spokes + 1) + spoke
        const b = a + spokes + 1
        indices.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('layers', new Float32BufferAttribute(layers, 4))
    geometry.setAttribute('paving', new Float32BufferAttribute(new Float32Array(positions.length / 3), 1))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    this.object.add(new Mesh(geometry, ground))
  }

  /** カメラへ向く1枚絵の木。遠くにだけ置くため、立体でないことは目立たない */
  private addForest (assets: GameAssets): void {
    const random = createRandom(TEST_FIELD.seed + 77)
    const material = new MeshStandardMaterial({
      map: assets.farTree, alphaTest: 0.45, alphaToCoverage: true, roughness: 1,
      color: 0x6d7862, envMapIntensity: 0.7
    })
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = withoutSpecular(shader.fragmentShader)
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        vec3 placed = root + vec3(toward.y, 0.0, -toward.x) * position.x * size.x + vec3(0.0, position.y * size.y, 0.0);
        vec4 mvPosition = viewMatrix * vec4(placed, 1.0);
        gl_Position = projectionMatrix * mvPosition;`)
        .replace('#include <defaultnormal_vertex>', `
        vec3 root = instanceMatrix[3].xyz;
        vec2 toward = normalize(cameraPosition.xz - root.xz);
        vec3 transformedNormal = normalize((viewMatrix * vec4(toward.x * 0.35, 0.9, toward.y * 0.35, 0.0)).xyz);`)
    }
    const { trees, outer } = TEST_FIELD.backdrop
    FAR_TREES.forEach(({ height, half }, variant) => {
      const geometry = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
      const uv = geometry.attributes.uv!
      for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / FAR_TREES.length)
      const count = Math.floor(trees / FAR_TREES.length)
      const mesh = new InstancedMesh(geometry, material, count)
      let placed = 0
      for (let attempt = 0; attempt < count * 10 && placed < count; attempt++) {
        const angle = random() * Math.PI * 2
        const edge = lerp(this.inner - 3, outer * 0.82, random() ** 1.7)
        const reach = edge / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)))
        const x = Math.sin(angle) * reach
        const z = Math.cos(angle) * reach
        if (valueNoise(x * 0.03 + 11, z * 0.03 + 11) < 0.3 + random() * 0.25) continue
        if (TEST_FIELD.landmarks.some((mark) => Math.hypot(mark.x - x, mark.z - z) < 13)) continue
        const y = edge < this.inner ? this.terrain.heightAt(x, z) : this.heightAt(x, z)
        const scale = lerp(0.7, 1.25, random())
        const flip = random() < 0.5 ? -1 : 1
        mesh.setMatrixAt(placed, new Matrix4().compose(
          new Vector3(x, y - 0.5, z), new Quaternion(), new Vector3(half * 2 * scale * flip, height * scale, 1)
        ))
        mesh.setColorAt(placed, new Color().setScalar(lerp(0.4, 0.75, random())))
        placed++
      }
      mesh.count = placed
      mesh.frustumCulled = false
      this.object.add(mesh)
    })
  }

  private addLandmarks (assets: GameAssets): void {
    for (const { model, x, z, yaw, scale, sink } of TEST_FIELD.landmarks) {
      for (const { geometry, material } of assets.ruins[model] ?? []) {
        const mesh = new Mesh(geometry, material)
        mesh.position.set(x, this.heightAt(x, z) - sink, z)
        mesh.quaternion.setFromAxisAngle(UP, yaw)
        mesh.scale.setScalar(scale)
        this.object.add(mesh)
      }
    }
  }
}
