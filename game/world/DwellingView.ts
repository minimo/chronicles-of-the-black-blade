import { Group, type BufferGeometry, type IUniform, type Material } from 'three'
import { AUDIO } from '../../data/audio'
import { ABANDONED, ROOM } from '../../data/dwellings'
import type { FireSound } from '../audio/Ambience'
import { localToWorld } from '../core/math'
import type { Door } from '../entities/Door'
import type { ModelPart } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { Fire, type LightSource } from './fire'
import { mergeParts } from './buildingMaterials'
import { transform } from './instancing'
import type { Room, WorldLayout } from './worldLayout'

interface Interior {
  room: Room
  doors: readonly Door[]
  object: Group
  hearth: LightSource | null
}

/** 建物の中の家具と炉、戸。窓は油紙で塞がっているため、家具は中にいる間と、戸の開いている間だけ描く */
export class DwellingView {
  readonly object = new Group()
  /** 炉の燃える音 */
  readonly fireSounds: FireSound[] = []
  private readonly interiors: Interior[]
  private readonly leaves: { door: Door, mesh: Group, yaw: number, swing: number }[]

  constructor (
    layout: WorldLayout, private readonly doors: readonly Door[], private readonly structures: Record<string, ModelPart[]>,
    private readonly materials: Record<string, Material>, private readonly time: IUniform<number>
  ) {
    this.interiors = layout.rooms.map((room, i) => this.furnish(room, i))
    this.leaves = doors.flatMap((door) => door.doorway.leaves.map(({ model, position, yaw, swing }) => {
      const mesh = new Group()
      mesh.add(...mergeParts(this.partsOf(model).map(({ name, geometry }) => ({ name, geometry: geometry.clone() })), this.materials))
      mesh.position.set(position.x, position.y, position.z)
      this.object.add(mesh)
      return { door, mesh, yaw, swing }
    }))
    for (const { object } of this.interiors) this.object.add(object)
    this.update(0, { x: 0, y: 0, z: 0 }, null)
  }

  update (alpha: number, eye: Vec3, inside: Room | null): void {
    for (const { door, mesh, yaw, swing } of this.leaves) mesh.rotation.y = yaw + door.angleAt(alpha) * swing
    for (const { room, doors, object } of this.interiors) {
      const near = Math.hypot(room.center.x - eye.x, room.center.z - eye.z) < ROOM.drawDistance
      object.visible = room === inside || (near && doors.some(({ closed }) => !closed))
    }
  }

  /** 炉の光。壁を通り抜けて外の地面を照らさないよう、中にいる間だけ灯す。share は屋内になじんだ割合 */
  lights (inside: Room | null, share: number): LightSource[] {
    const hearth = inside && this.interiors.find(({ room }) => room === inside)?.hearth
    return hearth ? [{ ...hearth, intensity: hearth.intensity * share }] : []
  }

  private partsOf (model: string): { name: string, geometry: BufferGeometry }[] {
    const parts = this.structures[model]
    if (!parts) throw new Error(`素材がありません: ${model}`)
    return parts.map(({ geometry, material: { name } }) => ({ name, geometry }))
  }

  private furnish (room: Room, index: number): Interior {
    const object = new Group()
    const { furniture: { model, position, yaw, scale } } = room
    const matrix = transform(position, yaw, scale)
    const parts = this.partsOf(model).map(({ name, geometry }) => ({ name, geometry: geometry.clone().applyMatrix4(matrix) }))
    for (const mesh of mergeParts(parts, this.materials)) {
      // 屋根と壁の影の中にあるため、家具の影は描かない
      mesh.castShadow = false
      object.add(mesh)
    }
    const span = Math.hypot(room.width, room.depth) / 2 + 1
    const doors = this.doors.filter(({ doorway: { center } }) => Math.hypot(center.x - room.center.x, center.z - room.center.z) < span)
    if (!room.hearth || ABANDONED.includes(room.house)) return { room, doors, object, hearth: null }
    const { size, forward, color, intensity, distance, flicker, reach, up } = ROOM.hearth
    const fire = new Fire(this.time, 200 + index * 11.3, size)
    const flame = localToWorld([0, 0, forward], room.hearth, room.yaw)
    fire.object.position.set(flame.x, flame.y, flame.z)
    object.add(fire.object)
    this.fireSounds.push({ position: room.hearth, gain: AUDIO.fire.hearth })
    return { room, doors, object, hearth: { position: localToWorld([0, up, reach], room.hearth, room.yaw), color, intensity, distance, flicker } }
  }
}
