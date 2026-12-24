import {
  BoxGeometry, CanvasTexture, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry,
  type IUniform, type Material, type Points
} from 'three'
import { CHESTS, INSCRIPTIONS, type ChestId } from '../../data/places'
import { damp, createRandom, smoothstep, valueNoise } from '../core/math'
import type { GameAssets, ModelPart } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { createMotes } from './fire'
import type { PlacedObject, WorldLayout } from './worldLayout'

/** 箱から見た、蓋の蝶番の位置 (m)。素材を作ったときの値 */
const HINGE = { y: 0.4205, z: -0.2571 }
/** 開いた蓋の角度 (rad) と、開く早さ */
const LID = { open: -1.85, speed: 3.2 }
/** 小物を描く距離 (m) */
const RANGE = 95
/** 石板の幅、高さ、厚さ (m)。当たり判定は data/world.ts の solids にある */
const TABLET = { width: 0.92, height: 1.24, depth: 0.2 }
/** 刻文の画像の大きさ */
const INK = { width: 512, height: 640 }
/** 呪われた剣の眠る箱から漂う光 */
const CURSE = { color: 0x7a1f3d, radius: 1.5 }

/** 上端が丸く、角の欠けた石板 */
function createSlab (seed: number): BufferGeometry {
  const { width, height, depth } = TABLET
  const geometry = new BoxGeometry(width, height, depth, 14, 18, 3).translate(0, height / 2, 0)
  const position = geometry.attributes.position!
  const colors: number[] = []
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i)
    let y = position.getY(i)
    let z = position.getZ(i)
    const side = x / (width / 2)
    // 肩を丸め、縁に近いほど大きく欠けさせる
    y *= 1 - 0.13 * Math.abs(side) ** 2.6 * smoothstep(0.55, 1, y / height)
    const rim = Math.max(Math.abs(side), y / height) ** 6
    const chip = (valueNoise(x * 9 + seed * 7, y * 9 + z * 5) - 0.35) * rim * 0.055
    x -= Math.sign(x) * Math.max(0, chip)
    y -= Math.max(0, chip) * smoothstep(0.6, 1, y / height)
    z += (valueNoise(x * 6 + 31, y * 6 + seed) - 0.5) * 0.012 - Math.sign(z) * rim * 0.014
    position.setXYZ(i, x, y, z)
    // 地面に近いほど、湿った土で暗くする
    const shade = 0.52 + 0.48 * smoothstep(0, 0.35, y)
    colors.push(shade, shade, shade * 0.97)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** 失われた王国の文字。縦の幹に枝を付けた形を、石に刻んだ溝として描く */
function carveLetters (seed: number): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = INK.width
  canvas.height = INK.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('刻文の画像を作れませんでした')
  const random = createRandom(seed)
  const strokes: [number, number, number, number][] = []
  const rows = 7
  for (let row = 0; row < rows; row++) {
    const y = 96 + row * 74
    const count = row === rows - 1 ? 5 : 9
    for (let column = 0; column < count; column++) {
      if (random() < 0.1) continue
      const x = 62 + column * 48.5
      const tall = 40 + random() * 8
      strokes.push([x, y, x + (random() - 0.5) * 4, y + tall])
      const branches = 1 + Math.floor(random() * 3)
      for (let i = 0; i < branches; i++) {
        const from = y + tall * (0.1 + random() * 0.75)
        const side = random() < 0.68 ? 1 : -1
        strokes.push([x, from, x + side * (9 + random() * 9), from + (random() - 0.5) * 24])
      }
      if (random() < 0.24) strokes.push([x - 9, y + tall + 7, x + 12, y + tall + 5])
    }
  }
  context.lineCap = 'round'
  // 溝の影と、下の縁に当たる光を重ねて、彫り込みに見せる
  for (const [shift, width, style] of [[2.4, 4.6, 'rgba(226, 220, 204, 0.34)'], [0, 5, 'rgba(12, 11, 10, 0.86)']] as const) {
    context.strokeStyle = style
    context.lineWidth = width
    for (const [x0, y0, x1, y1] of strokes) {
      context.beginPath()
      context.moveTo(x0 + shift, y0 + shift)
      context.lineTo(x1 + shift, y1 + shift)
      context.stroke()
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

interface Chest {
  id: ChestId
  lid: Group
  motes: Points | null
}

/** 宝箱と、刻文の石板 */
export class RelicsView {
  readonly object = new Group()
  private readonly chests: Chest[]
  private readonly places: { object: Group, x: number, z: number }[] = []

  constructor (layout: WorldLayout, private readonly assets: GameAssets, stone: Material, time: IUniform<number>) {
    this.chests = (Object.keys(CHESTS) as ChestId[]).map((id, i) => this.addChest(id, layout.chests[i]!, time))
    Object.keys(INSCRIPTIONS).forEach((_, i) => this.addTablet(layout.tablets[i]!, i, stone))
  }

  update (dt: number, eye: Vec3, opened: ReadonlySet<ChestId>): void {
    for (const { object, x, z } of this.places) object.visible = Math.hypot(x - eye.x, z - eye.z) < RANGE
    for (const { id, lid, motes } of this.chests) {
      const isOpen = opened.has(id)
      lid.rotation.x = damp(lid.rotation.x, isOpen ? LID.open : 0, LID.speed, dt)
      if (motes) motes.visible = !isOpen
    }
  }

  private place ({ position, yaw }: PlacedObject): Group {
    const group = new Group()
    group.position.set(position.x, position.y, position.z)
    group.rotation.y = yaw
    this.object.add(group)
    this.places.push({ object: group, x: position.x, z: position.z })
    return group
  }

  private addParts (parent: Group, parts: readonly ModelPart[]): void {
    for (const { geometry, material } of parts) {
      const mesh = new Mesh(geometry, material)
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
  }

  private addChest (id: ChestId, placed: PlacedObject, time: IUniform<number>): Chest {
    const group = this.place(placed)
    const lid = new Group()
    lid.position.set(0, HINGE.y, HINGE.z)
    group.add(lid)
    this.addParts(group, this.assets.relics.chest!)
    this.addParts(lid, this.assets.relics.chest_lid!)
    const cursed = CHESTS[id].items?.weepingRust !== undefined
    const motes = cursed ? createMotes(time, CURSE.color, CURSE.radius) : null
    if (motes) group.add(motes)
    return { id, lid, motes }
  }

  private addTablet (placed: PlacedObject, index: number, stone: Material): void {
    const group = this.place(placed)
    const slab = new Mesh(createSlab(index + 1), stone)
    slab.castShadow = slab.receiveShadow = true
    const letters = new Mesh(
      new PlaneGeometry(TABLET.width * 0.86, TABLET.width * 0.86 * (INK.height / INK.width)).translate(0, TABLET.height * 0.53, TABLET.depth / 2 + 0.008),
      new MeshStandardMaterial({
        map: carveLetters(index + 71), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2
      })
    )
    letters.receiveShadow = true
    group.add(slab, letters)
  }
}
