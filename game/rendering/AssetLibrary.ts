import {
  BufferGeometry, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Material, Mesh,
  MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, type Group
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { HEAD_IDS } from '../../data/faces'
import type { LivestockKind } from '../../data/livestock'
import { PEOPLE as RESIDENTS, type PersonId, type PersonModel } from '../../data/people'
import { MotionSet } from '../animation/MotionSet'
import { SoundBank } from '../audio/SoundBank'
import { toFloatAttributes } from '../world/instancing'
import { disposeObject } from './disposeObject'
import { detailReady } from './detail'

/** 画像から読み取った高さ。石積みの凹凸を頂点に与えるために使う */
export class HeightMap {
  constructor (private readonly size: number, private readonly data: Uint8ClampedArray) {}

  /** v は上向き。0 から 1 の高さを返す */
  sample (u: number, v: number): number {
    const wrap = (value: number) => ((Math.floor(value) % this.size) + this.size) % this.size
    const x = u * this.size - 0.5
    const y = (1 - v) * this.size - 0.5
    const fx = x - Math.floor(x)
    const fy = y - Math.floor(y)
    const at = (ix: number, iy: number) => this.data[(wrap(iy) * this.size + wrap(ix)) * 4 + 2]! / 255
    return (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy
  }
}

/** 色と、法線 (赤、緑) および高さ (青) をまとめた画像の組 */
export interface Surface {
  color: Texture
  detail: Texture
}

export interface ModelPart {
  geometry: BufferGeometry
  material: MeshStandardMaterial
}

export interface GameAssets {
  hero: Group
  wolf: Group
  marauder: Group
  wraith: Group
  beast: Group
  heroMotions: MotionSet
  wolfMotions: MotionSet
  marauderMotions: MotionSet
  wraithMotions: MotionSet
  beastMotions: MotionSet
  /** 集落の住人のモデルと動き。何人かで使い回す */
  people: Record<PersonModel, { model: Group, motions: MotionSet }>
  /** 同じモデルを使う住人の、それぞれの頭 */
  heads: Partial<Record<PersonId, Mesh>>
  /** 頭と同じ骨格に取り付ける住人ごとの仕事着 */
  outfits: Partial<Record<PersonId, Mesh>>
  livestock: Record<LivestockKind, { model: Group, motions: MotionSet }>
  rocks: Record<string, ModelPart>
  plants: Record<string, ModelPart>
  arms: Record<string, ModelPart>
  pauldrons: Record<string, ModelPart>
  ruins: Record<string, ModelPart[]>
  /** 名前だけの材質を持つ構造物。実際の材質は描画側で割り当てる */
  structures: Record<string, ModelPart[]>
  furnishings: Record<string, ModelPart[]>
  /** 宝箱、灯籠、手に入る武具、均衡で育つ物 */
  relics: Record<string, ModelPart[]>
  /** 地面に落ちている品物と金貨 */
  drops: Record<string, ModelPart[]>
  trees: Record<string, BufferGeometry>
  groundColor: DataArrayTexture
  groundDetail: DataArrayTexture
  wall: Surface & { height: HeightMap }
  floor: Surface
  cloth: Surface
  surfaces: Record<(typeof SURFACES)[number], Surface>
  bark: { color: Texture, normal: Texture }
  branch: { color: Texture, normal: Texture }
  farTree: Texture
  grass: Texture
  sky: Texture
  skyLight: DataTexture
  sounds: SoundBank
}

/** 建物の材料 */
const SURFACES = ['plaster', 'timber', 'planks', 'thatch', 'masonry', 'rock', 'bronze'] as const
const PEOPLE: readonly PersonModel[] = ['merchant', 'smith', 'keeper', 'herbalist']
const LIVESTOCK: readonly LivestockKind[] = ['cow', 'sheep', 'goat', 'chicken']
const HEIGHT_SAMPLE = 512
const ANISOTROPY = 8

function only (parts: Record<string, ModelPart[]>): Record<string, ModelPart> {
  return Object.fromEntries(Object.entries(parts).map(([name, list]) => [name, list[0]!]))
}

/** glb の中の部品を名前で引けるようにする。1つの部品が複数の材質に分かれることがある */
function collectParts (scene: Group): Record<string, ModelPart[]> {
  const parts: Record<string, ModelPart[]> = {}
  scene.updateMatrixWorld(true)
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return
    // 同じ形の部品は、ファイルの中で頂点を共有している。複製しないと、倍率を重ねて掛けてしまう
    const geometry = toFloatAttributes((object.geometry as BufferGeometry).clone()).applyMatrix4(object.matrixWorld)
    // 材質ごとに分割された部品は、名前の付いた親のグループに入る
    const name = object.parent && object.parent !== scene && object.parent.name ? object.parent.name : object.name
    const list = parts[name] ??= []
    list.push({ geometry, material: object.material as MeshStandardMaterial })
  })
  return parts
}

function readPixels (texture: Texture, width: number, height: number): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('画像を読み取れませんでした')
  context.drawImage(texture.image as CanvasImageSource, 0, 0, width, height)
  return context.getImageData(0, 0, width, height).data
}

/** 縦に並べた画像を、地面の層として切り替えられる配列にする */
function toLayers (texture: Texture, isColor: boolean): DataArrayTexture {
  const { width, height } = texture.image as HTMLImageElement
  const data = readPixels(texture, width, height)
  const layers = new DataArrayTexture(new Uint8Array(data.buffer), width, width, height / width)
  if (isColor) layers.colorSpace = SRGBColorSpace
  layers.wrapS = layers.wrapT = RepeatWrapping
  layers.minFilter = LinearMipmapLinearFilter
  layers.magFilter = LinearFilter
  layers.anisotropy = ANISOTROPY
  layers.generateMipmaps = true
  layers.needsUpdate = true
  texture.dispose()
  return layers
}

/** 素材を置いたフォルダ。末尾に / が付く */
export const assetRoot = (baseUrl: string): string => `${baseUrl.replace(/\/$/, '')}/assets/`

/** 使用するモデル、画像、音をすべて読み込む。onProgress には 0 から 1 を渡す */
export async function loadAssets (baseUrl: string, onProgress: (ratio: number) => void): Promise<GameAssets> {
  const root = assetRoot(baseUrl)
  const models = new GLTFLoader()
  const images = new TextureLoader()
  let finished = 0
  let total = 0
  const track = async <T>(task: Promise<T>): Promise<T> => {
    total++
    const result = await task
    onProgress(++finished / total)
    return result
  }
  const model = (name: string) => track(models.loadAsync(`${root}models/${name}.glb`).then((file) => file.scene))
  const part = async (name: string) => {
    const mesh = (await model(name)).getObjectByProperty('isMesh', true)
    if (!(mesh instanceof Mesh)) throw new Error(`モデルにメッシュがありません: ${name}`)
    return mesh
  }
  const image = (name: string, isColor = false, repeat = true) =>
    track(images.loadAsync(`${root}textures/${name}`).then((texture) => {
      if (isColor) texture.colorSpace = SRGBColorSpace
      if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping
      texture.anisotropy = ANISOTROPY
      return texture
    }))
  const motions = (name: string) => track(fetch(`${root}motions/${name}.bin`).then(async (response) => {
    if (!response.ok) throw new Error(`動きを読み込めませんでした: ${name}`)
    return new MotionSet(await response.arrayBuffer())
  }))
  const surface = async (name: string): Promise<Surface> => {
    const [color, detail] = await Promise.all([image(`${name}_color.webp`, true), image(`${name}_detail.jpg`)])
    return { color, detail }
  }
  /** 骨の入ったモデルと、同じ名前の動きの組 */
  const figures = async <K extends string>(names: readonly K[]) => Object.fromEntries(await Promise.all(names.map(async (name) => {
    const [figure, moves] = await Promise.all([model(name), motions(name)])
    return [name, { model: figure, motions: moves }] as const
  }))) as Record<K, { model: Group, motions: MotionSet }>
  /** 木のモデルに貼る画像。glTF の uv は縦の向きが逆なので、読み込み時の反転を止める */
  const pair = async (name: string) => {
    const [color, normal] = await Promise.all([
      image(`${name}_color.webp`, true, name === 'bark'), image(`${name}_normal.jpg`, false, name === 'bark')
    ])
    color.flipY = normal.flipY = false
    return { color, normal }
  }

  const [
    sounds, hero, wolf, heroMotions, wolfMotions, rocks, plants, arms, ruins, trees, groundColor, groundDetail, wall, floor, cloth,
    bark, branch, farTree, grass, sky, skyLight, structures, furnishings, marauder, wraith, beast, marauderMotions, wraithMotions, beastMotions, surfaces, relics, drops, people, heads, outfits, livestock, pauldrons
  ] = await Promise.all([
    SoundBank.load(root, track), model('hero'), model('wolf'), motions('hero'), motions('wolf'), model('rocks'), model('plants'), model('arms'), model('ruins'), model('trees'),
    image('ground_color.webp', true), image('ground_detail.jpg'), surface('wall'), surface('floor'), surface('cloth'),
    pair('bark'), pair('fir_branch'), image('fir_far_color.webp', true, false), image('grass.webp', true, false),
    image('sky.webp', true, false),
    track(new HDRLoader().loadAsync(`${root}textures/sky_light.hdr`)),
    model('structures'), model('furnishings'), model('marauder'), model('wraith'), model('beast'),
    motions('marauder'), motions('wraith'), motions('beast'), Promise.all(SURFACES.map(surface)),
    model('relics'), model('drops'), figures(PEOPLE),
    Promise.all(HEAD_IDS.map(async (id) => [id, await part(`heads/${id}`)] as const)),
    Promise.all(Object.entries(RESIDENTS).flatMap(([id, { outfit }]) =>
      outfit ? [part(`outfits/${outfit}`).then((mesh) => [id, mesh] as const)] : [])),
    figures(LIVESTOCK), model('pauldrons'), detailReady
  ])
  sky.wrapS = RepeatWrapping
  skyLight.wrapS = RepeatWrapping
  const treeParts = only(collectParts(trees))

  return {
    hero, wolf, marauder, wraith, beast, heroMotions, wolfMotions, marauderMotions, wraithMotions, beastMotions,
    surfaces: Object.fromEntries(SURFACES.map((name, i) => [name, surfaces[i]!])) as GameAssets['surfaces'],
    structures: collectParts(structures),
    furnishings: collectParts(furnishings),
    relics: collectParts(relics),
    drops: collectParts(drops),
    people, heads: Object.fromEntries(heads), outfits: Object.fromEntries(outfits), livestock,
    rocks: only(collectParts(rocks)),
    plants: only(collectParts(plants)),
    arms: only(collectParts(arms)),
    pauldrons: only(collectParts(pauldrons)),
    ruins: collectParts(ruins),
    trees: Object.fromEntries(Object.entries(treeParts).map(([name, part]) => [name, part.geometry])),
    groundColor: toLayers(groundColor, true),
    groundDetail: toLayers(groundDetail, false),
    wall: { ...wall, height: new HeightMap(HEIGHT_SAMPLE, readPixels(wall.detail, HEIGHT_SAMPLE, HEIGHT_SAMPLE)) },
    floor, cloth, bark, branch, farTree, grass, sky, skyLight, sounds
  }
}

/** 読み込んだ素材を、入れ子の構造をたどってすべて解放する */
export function disposeAssets (assets: GameAssets): void {
  const { hero, wolf, marauder, wraith, beast, people, heads, outfits, livestock, ...rest } = assets
  for (const model of [hero, wolf, marauder, wraith, beast, ...[...Object.values(people), ...Object.values(livestock)].map((figure) => figure.model), ...Object.values(heads), ...Object.values(outfits)]) disposeObject(model)
  const visit = (value: unknown): void => {
    if (value instanceof Texture || value instanceof BufferGeometry) value.dispose()
    else if (value instanceof Material) {
      Object.values(value).forEach((item) => { if (item instanceof Texture) item.dispose() })
      value.dispose()
    } else if (Array.isArray(value)) value.forEach(visit)
    else if (value && Object.getPrototypeOf(value) === Object.prototype) Object.values(value).forEach(visit)
  }
  visit(rest)
}
