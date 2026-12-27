import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { CAMERA } from '../../data/camera'
import { ROOM } from '../../data/dwellings'
import { PEOPLE } from '../../data/people'
import { SIMULATION } from '../../data/simulation'
import { Pose } from '../../game/animation/Pose'
import { Skeleton } from '../../game/animation/Skeleton'
import { VillagerView } from '../../game/entities/VillagerView'
import { FollowCamera } from '../../game/systems/FollowCamera'
import { loadMotions } from './loadMotions'
import { createSettlement, type Settlement } from './settlement'

const DT = SIMULATION.fixedStep
const { min, max, initial } = CAMERA.distance
/** 遮る物のない高さ */
const HERO = { x: 0, y: 200, z: 0 }

let place: Settlement
beforeAll(async () => { place = await createSettlement() })

describe('会話のカメラ', () => {
  /** ズームで distance まで寄せるか離すかして、落ち着かせたカメラ */
  function cameraAt (distance: number, indoors = false): FollowCamera {
    const camera = new FollowCamera(place.physics, () => 0)
    camera.snapTo(HERO, 0.7)
    camera.zoom((distance - initial) / CAMERA.distance.zoomStep)
    for (let time = 0; time < 3; time += DT) camera.update(DT, HERO, indoors)
    return camera
  }

  it.each([initial, max])('%s m 離れていても、向きを変えずに、通常時に最も寄った所まで滑らかに寄り、話し終えると戻る', (distance) => {
    const camera = cameraAt(distance)
    const before = { ...camera.position }
    const closest = cameraAt(min)
    const move = (talking: boolean) => {
      for (let time = 0; time < 2; time += DT) {
        const { x, y, z } = camera.position
        camera.update(DT, HERO, false, talking)
        expect(Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z) / DT).toBeLessThan(15)
      }
    }
    move(true)
    expect(camera.distanceTo(HERO)).toBeCloseTo(min, 2)
    for (const axis of ['x', 'y', 'z'] as const) expect(camera.position[axis]).toBeCloseTo(closest.position[axis], 2)
    move(false)
    for (const axis of ['x', 'y', 'z'] as const) expect(camera.position[axis]).toBeCloseTo(before[axis], 2)
    expect([camera.yaw, camera.pitch]).toEqual([0.7, CAMERA.pitch.initial])
  })

  it.each([['屋外で最も寄っている', min, false, min], ['家の中にいる', max, true, ROOM.cameraDistance]] as const)('%sときは、話しかけても動かない', (_, distance, indoors, expected) => {
    const camera = cameraAt(distance, indoors)
    const { x, y, z } = camera.position
    expect(camera.distanceTo(HERO)).toBeCloseTo(expected, 3)
    for (const talking of [true, false]) {
      for (let time = 0; time < 2; time += DT) {
        camera.update(DT, HERO, indoors, talking)
        expect(Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z)).toBeLessThan(0.001)
      }
    }
  })
})

it('立ち話と腕組みでは、普段の足幅と腰の高さを保って腕を動かす', () => {
  for (const { model, outfit } of Object.values(PEOPLE)) {
    const motions = loadMotions(model)
    const idle = outfit ? `idle_${outfit}` : 'idle'
    const stand = new Skeleton(motions)
    const pose = new Pose(motions.bones.length)
    for (const activity of ['talk', 'wait'] as const) {
      const view = new VillagerView(motions, undefined, undefined, 1, idle)
      for (let i = 0; i < 60; i++) {
        view.update(DT, { position: HERO, yaw: 0, speed: 0, activity, time: i * DT, tool: null, errand: 'idle', bedside: null, look: null })
      }
      stand.update(motions.sample(idle, 60 * DT, pose))
      const difference = (bone: string) => {
        const i = motions.indexOf(bone)
        return view.skeleton.positions[i]!.distanceTo(stand.positions[i]!)
      }
      for (const bone of ['Hips', 'LeftFoot', 'RightFoot']) expect(difference(bone), `${model} ${activity} ${bone}`).toBeLessThan(0.001)
      expect(Math.max(difference('LeftHand'), difference('RightHand'))).toBeGreaterThan(0.025)
    }
  }
})

it('腰掛けたままでも、立っていても、話す相手の顔は主人公のほうを向く', () => {
  const motions = loadMotions('keeper')
  const head = motions.indexOf('Head')
  const upright = new Skeleton(motions)
  upright.update(motions.sample('idle', 0, new Pose(motions.bones.length)))
  const rest = upright.rotations[head]!.clone().invert()
  const position = { x: 0, y: 0, z: 0 }
  for (const [activity, bedside] of [['chat', position], ['talk', null]] as const) {
    for (const angle of [-0.6, 0, 0.6]) {
      const view = new VillagerView(motions)
      const look = { x: Math.sin(angle) * 1.6, y: 0, z: Math.cos(angle) * 1.6 }
      for (let time = 0; time < 2; time += DT) view.update(DT, { position, yaw: 0, speed: 0, activity, time, tool: null, errand: 'idle', bedside, look })
      const gaze = new Vector3(0, 0, 1).applyQuaternion(rest.clone().premultiply(view.skeleton.rotations[head]!))
      expect(Math.abs(Math.atan2(gaze.x, gaze.z) - angle), `${activity} ${angle}`).toBeLessThan(0.15)
    }
  }
})
