import { Texture, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { PLAYER_COMBAT, ATTACKS, type AttackId } from '../../data/combat'
import { Simulation } from '../../game/core/Simulation'
import { AdventurerView } from '../../game/entities/AdventurerView'
import { ClothCape } from '../../game/entities/ClothCape'
import { SWORD_GRIP } from '../../game/entities/heroRig'
import type { PlayerPose } from '../../game/entities/Player'
import { Skeleton } from '../../game/animation/Skeleton'
import { sampleAdvance, sampleAttack } from '../../game/systems/attackMotion'
import { loadMotions } from './loadMotions'

const DT = 1 / 60
const motions = loadMotions('hero')
/** 布の横1列の点の数 */
const HEM_POINTS = 13
const STANDING: PlayerPose = {
  position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, yawRate: 0, verticalSpeed: 0, grounded: true,
  action: 'move', actionTime: 0, attack: 'light1', spell: 'bolt', gesture: 'touch', armed: false, inCombat: false, wantsMove: false, moveAngle: 0
}

/** 主人公を動かし、毎コマの骨の位置と一緒に check を呼ぶ */
function play (
  before: Partial<PlayerPose>, during: Partial<PlayerPose>, seconds: number,
  check: (view: AdventurerView, at: (bone: string) => Vector3) => void
): void {
  const view = new AdventurerView(motions)
  const { skeleton } = view as unknown as { skeleton: Skeleton }
  const at = (bone: string) => skeleton.positions[motions.indexOf(bone)]!
  for (let i = 0; i < 90; i++) view.update(DT, { ...STANDING, ...before })
  for (let time = 0; time < seconds; time += DT) {
    view.update(DT, { ...STANDING, ...before, ...during, actionTime: during.action ? time : 0 })
    check(view, at)
  }
}

/** 盾から見た位置。裏側が +Z */
const inShield = (view: AdventurerView, point: Vector3, out = new Vector3()) =>
  out.copy(point).sub(view.rig.shield.position).applyQuaternion(view.rig.shield.quaternion.clone().invert())

it('剣を抜くときも斬るときも、両肩の防具が上腕と一緒に動く', () => {
  for (const action of ['draw', 'attack'] as const) {
    play({}, { action, armed: true }, 0.55, ({ rig }, at) => {
      expect(rig.leftArm.position.distanceTo(at('LeftArm'))).toBeLessThan(1e-6)
      expect(rig.rightArm.position.distanceTo(at('RightArm'))).toBeLessThan(1e-6)
      expect(rig.rightArm.scale.x).toBe(-1)
    })
  }
})

describe('三連撃のつなぎ', () => {
  function combo (fps: number, delay: number, check: (view: AdventurerView, state: PlayerPose) => void): void {
    const view = new AdventurerView(motions)
    const state: PlayerPose = { ...STANDING, armed: true, inCombat: true }
    const dt = 1 / fps
    for (let i = 0; i < fps; i++) view.update(dt, state)
    state.action = 'attack'
    for (const attack of ['light1', 'light2', 'light3'] as const) {
      const { next, comboFrom, duration } = ATTACKS[attack]
      const end = next ? comboFrom + delay : duration
      const start = state.position.z
      state.attack = attack
      for (let time = 0; time < end - 1e-6; time += dt * PLAYER_COMBAT.attackSpeed) {
        state.position = { x: 0, y: 0, z: start + sampleAdvance(attack, time) }
        state.actionTime = time
        view.update(dt, state)
        check(view, state)
      }
    }
    view.dispose()
  }

  it('最速でつなぐと右足を浮かせて踏み替え、踏み切りで左足や盾が飛ばない', () => {
    let lift = 0
    const left = new Vector3()
    const shield = new Vector3()
    combo(60, 0, (view, { attack, actionTime, position }) => {
      const { skeleton } = view as unknown as { skeleton: Skeleton }
      const foot = skeleton.positions[motions.indexOf('LeftToeBase')]!.clone().add(position)
      const plate = view.rig.shield.position.clone().add(position)
      if (attack === 'light1' && actionTime > 0 && actionTime < ATTACKS.light1.activeFrom) {
        expect(foot.distanceTo(left)).toBeLessThan(0.2)
        expect(plate.distanceTo(shield)).toBeLessThan(0.24)
      }
      if (attack === 'light2' && actionTime < ATTACKS.light2.activeFrom) {
        lift = Math.max(lift, skeleton.positions[motions.indexOf('RightToeBase')]!.y)
        expect(foot.y).toBeLessThan(0.08)
      }
      if (attack === 'light3' && actionTime < ATTACKS.light3.activeFrom) {
        expect(foot.distanceTo(left)).toBeLessThan(0.3)
        expect(plate.distanceTo(shield)).toBeLessThan(0.38)
      }
      left.copy(foot)
      shield.copy(plate)
    })
    expect(lift).toBeGreaterThan(0.12)
  })

  it.each([30, 60, 120])('%i fps で、最速でも遅らせても三段とも切っ先が判定の軌道を通る', (fps) => {
    const { bladeTo } = PLAYER_COMBAT.sword
    for (const delay of [0, 0.24]) {
      combo(fps, delay, ({ rig }, { attack, actionTime }) => {
        const { activeFrom, activeTo } = ATTACKS[attack]
        if (actionTime < activeFrom || actionTime > activeTo) return
        const { grip, blade } = sampleAttack(attack, actionTime)
        const tip = new Vector3(...grip).addScaledVector(new Vector3(...blade), bladeTo)
        const shown = new Vector3(0, SWORD_GRIP - bladeTo, 0).applyQuaternion(rig.sword.quaternion).add(rig.sword.position)
        expect(shown.distanceTo(tip)).toBeLessThan(0.03)
      })
    }
  })
})

describe('手に持った盾', () => {
  const scenes: [string, Partial<PlayerPose>, number][] = [
    ['構え', {}, 6],
    ['走り', { speed: 4.3, wantsMove: true }, 2],
    ['ガード', { action: 'guard' }, 1],
    ['ガードで受ける', { action: 'guardHit' }, PLAYER_COMBAT.guard.hitDuration],
    ['弾く', { action: 'deflect' }, PLAYER_COMBAT.deflect.duration],
    ...(Object.keys(ATTACKS) as AttackId[]).map((attack): [string, Partial<PlayerPose>, number] =>
      [attack, { action: 'attack', attack }, ATTACKS[attack].duration])
  ]

  it.each(scenes)('%s の間、手首が曲がっても前腕に沿って付いている', (_, during, seconds) => {
    play({ armed: true }, during, seconds, (view, at) => {
      const arm = at('LeftHand').clone().sub(at('LeftForeArm')).normalize()
      const face = new Vector3(0, 0, -1).applyQuaternion(view.rig.shield.quaternion)
      expect(Math.abs(Math.asin(arm.dot(face)))).toBeLessThan(0.2)
      expect(view.rig.shield.position.distanceTo(at('LeftHand'))).toBeLessThan(0.1)
    })
  })

  it('ガードで受けても、前に出た膝が盾を突き抜けない', () => {
    play({ armed: true, action: 'guard' }, { action: 'guardHit' }, PLAYER_COMBAT.guard.hitDuration, (view, at) => {
      const knee = inShield(view, at('LeftLeg'))
      if (Math.abs(knee.x) < 0.12 && knee.y > -0.48 && knee.y < 0) expect(knee.z).toBeGreaterThan(0.04)
    })
  })
})

describe('背負った盾', () => {
  it.each([
    ['立ち姿', {}, {}],
    ['走り', { speed: 4.8, wantsMove: true }, {}],
    ['全力疾走', { speed: 7.4, wantsMove: true }, {}],
    ['急停止', { speed: 4.8, wantsMove: true }, { speed: 0, wantsMove: false }]
  ])('%s の間、背中から浮かず、腰にも埋まらない', (_, before, during) => {
    play(before, during, 1.5, (view) => {
      const { hips } = view.rig
      // 腰の後ろの表面
      const waist = new Vector3(0, -0.05, -0.17).applyQuaternion(hips.quaternion).add(hips.position)
      const gap = inShield(view, waist).z
      expect(gap).toBeGreaterThan(0.02)
      expect(gap).toBeLessThan(0.12)
    })
  })
})

describe('背負った盾とマント', () => {
  it.each([4.8, 7.4])('%s m/s で走り続けても、布が盾を突き抜けず、舞い上がらない', (speed) => {
    const texture = new Texture()
    const cape = new ClothCape({ color: texture, detail: texture })
    const view = new AdventurerView(motions)
    // 素材を読み込まずに、布の計算だけを組み込む
    Reflect.set(view, 'cape', cape)
    const { position } = cape.object.geometry.attributes
    const point = new Vector3()
    const frames = 360
    const settled = 90
    let hem = 0
    let crossed = 0
    for (let i = 0; i < frames; i++) {
      view.update(DT, { ...STANDING, position: { x: 0, y: 0, z: i * DT * speed }, speed, wantsMove: true })
      if (i < settled) continue
      let deepest = 0
      for (let n = HEM_POINTS; n < position!.count; n++) {
        point.fromBufferAttribute(position!, n)
        if (n >= position!.count - HEM_POINTS) hem += point.y / HEM_POINTS / (frames - settled)
        inShield(view, view.rig.root.worldToLocal(point), point)
        // 盾の中央の、確実に盾の幅に入る範囲だけを見る
        if (Math.abs(point.x) < 0.05 && point.y > -0.42 && point.y < 0.38) deepest = Math.max(deepest, -point.z)
      }
      if (deepest > 0.03) crossed++
    }
    expect(crossed / (frames - settled)).toBeLessThan(0.03)
    expect(hem).toBeLessThan(0.8)
    view.dispose()
  })
})

describe('抜刀と納刀', () => {
  it.each(['draw', 'sheathe'] as const)('%s で剣が持ち替わる瞬間、右手が柄に届いている', async (action) => {
    const sim = await Simulation.create(() => {}, [])
    const view = new AdventurerView(motions)
    const palm = Reflect.get(view, 'held') as { position: Vector3 }
    const { rig } = view
    const step = () => {
      sim.step(1 / 60, { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 })
      view.update(1 / 60, sim.player.getPose(1))
    }
    sim.player.press('toggleWeapon')
    if (action === 'sheathe') {
      for (let i = 0; i < 90; i++) step()
      sim.player.press('toggleWeapon')
    }
    let nearest = Infinity
    for (let i = 0; i < 45; i++) {
      step()
      Reflect.apply(Reflect.get(view, 'holdSword') as () => void, view, [])
      const hilt = rig.scabbard.position.clone().applyQuaternion(rig.hips.quaternion).add(rig.hips.position)
      nearest = Math.min(nearest, palm.position.distanceTo(hilt))
    }
    expect(nearest).toBeLessThan(0.05)
    sim.dispose()
  })
})
