import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type Material } from 'three'
import { BEDDING } from '../../data/bedding'
import type { PersonModel } from '../../data/people'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { Skeleton } from '../animation/Skeleton'
import { clamp, lerp, moveToward, smoothstep, TAU, valueNoise } from '../core/math'
import { Drape, type Limb } from './Drape'
import type { VillagerPose } from './Villager'

const { surface, drop, cuff, wrinkle, slant } = BEDDING
/** 脇に垂れる布の断面。turn は角を回る角度、fall は下端までの割合 */
const HANG = [...[0.33, 0.67, 1].map((t) => ({ turn: t * Math.PI / 2, fall: 0 })), ...[0.25, 0.5, 0.75, 1].map((fall) => ({ turn: Math.PI / 2, fall }))]

/** 布の網目の1列。x は寝台の幅のどこか、side と hang は脇に垂れた所だけが持つ */
interface Strand {
  x: number
  side: number
  hang: (typeof HANG)[number] | null
}

/** 布の網目の1行。襟元の線から足のほうへの距離と、布の面からの浮き */
interface Weft {
  z: (x: number) => number
  lift: number
}

/** 網目状の布1枚 */
class Sheet {
  readonly mesh: Mesh
  private readonly position: BufferAttribute
  private readonly uv: BufferAttribute
  private readonly color: BufferAttribute

  constructor (private readonly columns: number, rows: number, material: Material) {
    const geometry = new BufferGeometry()
    const count = columns * rows
    this.position = new BufferAttribute(new Float32Array(count * 3), 3)
    this.uv = new BufferAttribute(new Float32Array(count * 2), 2)
    this.color = new BufferAttribute(new Float32Array(count * 3), 3)
    geometry.setAttribute('position', this.position)
    geometry.setAttribute('uv', this.uv)
    geometry.setAttribute('color', this.color)
    geometry.setIndex(Array.from({ length: rows - 1 }, (_, row) => Array.from({ length: columns - 1 }, (_, column) => {
      const i = row * columns + column
      return [i, i + columns, i + 1, i + 1, i + columns, i + columns + 1]
    })).flat(2))
    this.mesh = new Mesh(geometry, material)
    // 屋根と壁の影の中にあるため、影は描かない
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
  }

  set (row: number, column: number, { x, y, z }: Vector3, u: number, shade: number): void {
    const i = row * this.columns + column
    this.position.setXYZ(i, x, y, z)
    this.uv.setXY(i, u / BEDDING.tile, z / BEDDING.tile)
    this.color.setXYZ(i, shade, shade, shade)
  }

  finish (): void {
    for (const attribute of [this.position, this.uv, this.color]) attribute.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }
}

/** 寝姿の骨から、布の下の体の形を作る */
export function limbsOf (motions: MotionSet, model: PersonModel, size: number): Limb[] {
  const skeleton = new Skeleton(motions)
  skeleton.update(motions.sample('sleep', 0, new Pose(motions.bones.length)))
  const { torso, hips, arm, hand, thigh, shin, toe } = BEDDING.limbs
  const at = (bone: string) => skeleton.positions[motions.indexOf(bone)]!.clone().multiplyScalar(size)
  const limb = (from: string, to: string, radius: number): Limb =>
    ({ from: at(from), to: at(to), radius: radius * BEDDING.girth[model] * size + BEDDING.padding })
  return [
    limb('Hips', 'Hips', hips), limb('Hips', 'Spine', torso), limb('Spine', 'neck', torso),
    ...['Left', 'Right'].flatMap((side) => [
      limb(`${side}Arm`, `${side}ForeArm`, arm), limb(`${side}ForeArm`, `${side}Hand`, hand), limb(`${side}Hand`, `${side}Hand`, hand),
      limb(`${side}UpLeg`, `${side}Leg`, thigh), limb(`${side}Leg`, `${side}Foot`, shin), limb(`${side}Foot`, `${side}ToeBase`, toe)
    ])
  ]
}

/** 眠る住人に掛ける布団。体の起伏に沿わせ、縁を寝台の脇へ垂らし、襟元で敷布を折り返す */
export class Blanket {
  readonly object = new Group()
  /** 襟元の線。寝台の中央から足のほうへ測る */
  edge: number = BEDDING.foot
  /** 引き上げた割合 */
  private pulled = 0
  private resting = 0
  private breath = 0
  private readonly drape: Drape
  private readonly collar: number
  private readonly half: number
  private readonly strands: Strand[]
  private readonly cover: Sheet
  private readonly fold: Sheet
  private readonly rows: number
  private readonly hems: Weft[]
  private readonly spot = new Vector3()
  private readonly last = new Vector3()

  /** width は寝台の幅。seed は皺を人ごとに変える */
  constructor (materials: Record<'cloth' | 'linen', Material>, motions: MotionSet, model: PersonModel, size: number, width: number, private readonly seed: number) {
    const { step, sag, foot, overhang } = BEDDING
    const limbs = limbsOf(motions, model, size)
    const neck = limbs[2]!.to.z
    this.half = width / 2 + overhang
    this.collar = neck + BEDDING.collar
    this.drape = new Drape(limbs, { half: this.half, head: this.collar - slant.wave * 2, foot }, { step, surface, sag })
    const across = Math.ceil(this.half * 2 / step)
    const hanging = (side: number) => HANG.map((hang): Strand => ({ x: side * this.half, side, hang }))
    this.strands = [
      ...hanging(-1).reverse(),
      ...Array.from({ length: across + 1 }, (_, i): Strand => ({ x: lerp(-this.half, this.half, i / across), side: 0, hang: null })),
      ...hanging(1)
    ]
    this.rows = Math.ceil((foot - this.collar) / step) + 1
    const { width: band, thick } = cuff
    // 折り返しは、布団の裏から襟元を回って表へ出る
    this.hems = [[0.06, -thick], [0.012, -thick], [0, -thick * 0.4], [0, thick * 0.5], [0.012, thick], [band * 0.4, thick], [band * 0.7, thick], [band, thick], [band + 0.008, 0.001]]
      .map(([ahead, lift]) => ({ z: (x) => this.hemAt(x) + ahead!, lift: lift! }))
    this.cover = new Sheet(this.strands.length, this.rows + 1, materials.cloth)
    this.fold = new Sheet(this.strands.length, this.hems.length, materials.linen)
    this.object.add(this.cover.mesh, this.fold.mesh)
    this.object.visible = false
  }

  update (dt: number, { activity, position, yaw }: VillagerPose): void {
    const { pull, breath } = BEDDING
    const sleeping = activity === 'sleep'
    this.resting = sleeping ? this.resting + dt : 0
    const before = this.pulled
    if (!sleeping) this.pulled = moveToward(this.pulled, 0, dt / pull.down)
    else if (this.resting > pull.delay) this.pulled = moveToward(this.pulled, 1, dt / pull.up)
    this.object.visible = this.pulled > 0
    if (sleeping) {
      // 起き上がった後も、布団は寝台に残す
      this.object.position.set(position.x, position.y, position.z)
      this.object.rotation.y = yaw
    }
    if (this.pulled !== before) this.shape()
    this.breath = (this.breath + dt / breath.period) % 1
    this.object.scale.y = 1 + Math.sin(this.breath * TAU) * breath.depth
  }

  private hemAt (x: number): number {
    const wave = (valueNoise(x * 4 + this.seed, this.seed * 1.7) - 0.5) * 2 * slant.wave
    return this.edge + wave + slant.side * (x / this.half) ** 2
  }

  private shape (): void {
    const { foot } = BEDDING
    this.edge = lerp(foot, this.collar, smoothstep(0, 1, this.pulled))
    // 襟元の裏に折り返しが重なるので、布団はその下から始める
    const wefts = Array.from({ length: this.rows }, (_, row): Weft => {
      const t = row / (this.rows - 1)
      return { z: (x) => lerp(this.hemAt(x) + 0.014, foot, t), lift: 0 }
    })
    this.weave(this.cover, [...wefts, { z: () => foot + 0.012, lift: -surface * 1.4 }])
    this.weave(this.fold, this.hems)
  }

  private weave (sheet: Sheet, wefts: readonly Weft[]): void {
    const { spot, last, strands } = this
    const middle = strands.length >> 1
    wefts.forEach((weft, row) => {
      // 布目が伸びないよう、中央から面に沿って測った長さで貼る
      for (const direction of [-1, 1]) {
        let along = 0
        for (let column = middle; column >= 0 && column < strands.length; column += direction) {
          const shade = this.place(strands[column]!, weft, spot)
          if (column !== middle) along += Math.hypot(spot.x - last.x, spot.y - last.y) * direction
          last.copy(spot)
          sheet.set(row, column, spot, along, shade)
        }
      }
    })
    sheet.finish()
  }

  /** 布の上の点を求め、その明るさを返す */
  private place ({ x, side, hang }: Strand, weft: Weft, out: Vector3): number {
    const { shade, foot } = BEDDING
    const z = Math.min(weft.z(x), foot + 0.012)
    const top = this.heightAt(x, z)
    const hollow = clamp(shade.base - Math.max(0, this.drape.hollowAt(x, z, 0.07)) * shade.hollow, shade.min, shade.max)
    if (!hang) {
      out.set(x, top + weft.lift, z)
      return hollow + smoothstep(surface, 0.3, top) * (shade.max - shade.base)
    }
    const { round, to, uneven, flute } = drop
    const reach = round + weft.lift
    const start = top - round
    const end = to + (valueNoise(z * 3.1 + this.seed, side * 7.3) - 0.5) * 2 * uneven
    const fluted = (valueNoise(z * 11 + side * 3.7, this.seed) + Math.sin(z * 31 + side) * 0.18) * flute * hang.fall
    out.set(x + side * (Math.sin(hang.turn) * reach + fluted), lerp(start + Math.cos(hang.turn) * reach, end, hang.fall), z)
    return hollow * lerp(1, 0.74, hang.fall)
  }

  /** 皺を含めた布の高さ。引き上げ始めは、まだ体に沿っていない */
  private heightAt (x: number, z: number): number {
    const { drape, seed } = this
    const height = drape.heightAt(x, z)
    const loose = smoothstep(0.004, 0.05, drape.slackAt(x, z)) + smoothstep(0.1, 0, height - surface) * 0.35
    // 体から脇へ流れる皺。山を尖らせ、谷を広く取る
    const bend = valueNoise(x * 3.1 + seed, z * 2.3) * 1.6
    const ridge = 1 - Math.abs(valueNoise(x * 2.2 + seed * 3.1, z * 11 + bend * 2) * 2 - 1)
    const crumple = valueNoise(x * 9 + bend, z * 7 + seed) - 0.5
    const depth = lerp(wrinkle.crest, wrinkle.loose, clamp(loose, 0, 1))
    return lerp(surface, height, smoothstep(0, 0.5, this.pulled)) + (ridge * ridge + crumple * 0.7) * depth
  }

  dispose (): void {
    for (const { mesh } of [this.cover, this.fold]) mesh.geometry.dispose()
    this.object.removeFromParent()
  }
}
