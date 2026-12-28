import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ATTACKS, PLAYER_COMBAT } from '../../data/combat'
import { HERO_ANIMATION } from '../../data/heroAnimation'
import { HOUND } from '../../data/hound'
import { HOUND_ANIMATION } from '../../data/houndAnimation'
import { Inertia } from '../../game/animation/Inertia'
import { Locomotion, type Gait } from '../../game/animation/Locomotion'
import type { MotionSet } from '../../game/animation/MotionSet'
import { Pose } from '../../game/animation/Pose'
import { Skeleton } from '../../game/animation/Skeleton'
import { SIMULATION } from '../../data/simulation'
import { Simulation } from '../../game/core/Simulation'
import { HeroMotion } from '../../game/entities/HeroMotion'
import { jawOpening } from '../../game/entities/HoundView'
import type { PlayerPose } from '../../game/entities/Player'
import { loadMotions } from './loadMotions'

const DT = 1 / 60
const GUARD_WALKS = Object.values(HERO_ANIMATION.guardWalk.clips)
const hero = loadMotions('hero')
const wolf = loadMotions('wolf')
const HERO_FEET = ['LeftToeBase', 'RightToeBase']
const WOLF_FEET = ['frontL_paw', 'frontR_paw', 'hindL_paw', 'hindR_paw']

it('野犬は飛びかかりに合わせて口を開け、噛みつきの判定が終わると閉じる', () => {
  const attack = (stateTime: number) => jawOpening({ state: 'attack', stateTime })
  expect(attack(0)).toBe(0)
  expect(attack(HOUND.attack.windup)).toBe(1)
  expect(attack(HOUND.attack.activeTo)).toBe(0)
  expect(jawOpening({ state: 'chase', stateTime: 0 })).toBeGreaterThan(0)
  expect(jawOpening({ state: 'dead', stateTime: 0 })).toBe(0)
})

/** 2つの姿勢の間で、最も大きく回った骨の角度 (rad) */
function largestTurn (a: Pose, b: Pose): number {
  let largest = 0
  for (let i = 0; i < a.rotations.length; i += 4) {
    const angle = new Quaternion().fromArray(a.rotations, i).angleTo(new Quaternion().fromArray(b.rotations, i))
    largest = Math.max(largest, angle)
  }
  return largest
}

function lowestFoot (motions: MotionSet, feet: string[], clip: string): number {
  const skeleton = new Skeleton(motions)
  const pose = new Pose(motions.bones.length)
  const indices = feet.map((foot) => motions.indexOf(foot))
  let lowest = Infinity
  for (let time = 0; time <= motions.clip(clip).duration; time += DT) {
    skeleton.update(motions.sample(clip, time, pose))
    for (const i of indices) lowest = Math.min(lowest, skeleton.positions[i]!.y - skeleton.restPositions[i]!.y)
  }
  return lowest
}

/** 一定の速さで進むとき、接地している足が地面に対して滑る速さの中央値 (m/s) */
function footSlip (motions: MotionSet, gaits: readonly Gait[], legs: [string, string, string, string][], stride: { min: number, max: number, damping: number }, speed: number): number {
  const skeleton = new Skeleton(motions)
  const root = skeleton.restPositions[0]!
  const chains = legs.map(([upper, lower, end]) => {
    const chain = skeleton.chain(upper, lower, end)
    return { ...chain, pivot: motions === wolf ? skeleton.restPositions[chain.end]!.z - root.z : 0 }
  })
  const feet = legs.map(([, , , foot]) => motions.indexOf(foot))
  const locomotion = new Locomotion(motions, skeleton, chains, { stride, speedDamping: 20 })
  const pose = new Pose(motions.bones.length)
  const previous = feet.map(() => new Vector3())
  const slips: number[] = []
  for (let i = 0; i < 300; i++) {
    locomotion.advance(DT, speed)
    skeleton.update(locomotion.sample(DT, gaits, pose))
    feet.forEach((foot, k) => {
      const position = skeleton.positions[foot]!
      const grounded = position.y < skeleton.restPositions[foot]!.y + 0.012 && previous[k]!.y < skeleton.restPositions[foot]!.y + 0.012
      if (i > 60 && grounded) slips.push(Math.abs((position.z - previous[k]!.z) / DT + speed))
      previous[k]!.copy(position)
    })
  }
  expect(slips.length).toBeGreaterThan(20)
  return slips.sort((a, b) => a - b)[Math.floor(slips.length / 2)]!
}

const HERO_LEGS: [string, string, string, string][] = [
  ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase'], ['RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']
]
const WOLF_LEGS = ['frontL', 'frontR', 'hindL', 'hindR']
  .map((leg): [string, string, string, string] => [`${leg}_upper`, `${leg}_lower`, `${leg}_cannon`, `${leg}_paw`])

describe('動きのファイル', () => {
  it('設定が使う動きがすべて入っている', () => {
    const names = [
      ...HERO_ANIMATION.gaits.free, ...HERO_ANIMATION.gaits.armed
    ].map(({ clip }) => clip)
    const actions = [
      ...Object.keys(ATTACKS), 'dodge', 'stop', 'guard', ...GUARD_WALKS, 'guardRaise', 'guardHit', 'guardBreak', 'hurt', 'hurtArmed',
      'dead', 'draw', 'sheathe', 'drink', 'fall', 'land', 'hardLand'
    ]
    for (const name of [...names, ...actions]) expect(hero.clip(name).duration).toBeGreaterThan(0)
    for (const name of [...HOUND_ANIMATION.gaits.map(({ clip }) => clip), 'attack', 'hitLeft', 'hitRight', 'dead']) {
      expect(wolf.clip(name).duration).toBeGreaterThan(0)
    }
  })

  it('演技の長さが、行動の長さより短くない', () => {
    const { draw, sheathe, dodge, potion, guard, hurt, reel } = PLAYER_COMBAT
    const pairs: [string, number][] = [
      ['draw', draw.duration], ['sheathe', sheathe.duration], ['dodge', dodge.duration], ['drink', potion.duration],
      ['guardHit', guard.hitDuration], ['guardBreak', guard.breakDuration], ['hurtArmed', hurt.duration],
      ['guardBreak', reel.duration]
    ]
    for (const [clip, duration] of pairs) expect(hero.clip(clip).duration, clip).toBeGreaterThan(duration - 0.02)
    expect(wolf.clip('attack').duration).toBeCloseTo(HOUND.attack.duration, 2)
    expect(HOUND_ANIMATION.reel.at(-1)![0]).toBeCloseTo(HOUND.reel.duration, 2)
  })

  it.each([['主人公', hero], ['狼', wolf]] as const)('%s の繰り返す動きは、終わりと始まりがつながる', (_, motions) => {
    const gaits = motions === hero ? [...HERO_ANIMATION.gaits.free, ...HERO_ANIMATION.gaits.armed] : HOUND_ANIMATION.gaits
    for (const { clip } of gaits) {
      const { duration } = motions.clip(clip)
      const before = motions.sample(clip, duration - 0.001, new Pose(motions.bones.length))
      const after = motions.sample(clip, duration + 0.001, new Pose(motions.bones.length))
      expect(largestTurn(before, after), clip).toBeLessThan(0.06)
    }
  })

  it('足が地面に埋まらない', () => {
    for (const clip of ['idle', 'walk', 'run', 'sprint', 'armedIdle', 'armedWalk', 'armedRun', 'stop', ...Object.keys(ATTACKS), 'guard', ...GUARD_WALKS, 'dodge', 'dead']) {
      expect(lowestFoot(hero, HERO_FEET, clip), clip).toBeGreaterThan(-0.03)
    }
    for (const clip of ['idle', 'walk', 'trot', 'run', 'attack', 'hitLeft', 'hitRight', 'dead']) {
      expect(lowestFoot(wolf, WOLF_FEET, clip), clip).toBeGreaterThan(-0.01)
    }
  })
})

/** 骨の軸まわりのひねり (度)。親の骨と基準姿勢に対する値 */
function twistOf (motions: MotionSet, skeleton: Skeleton, bone: string, child: string): number {
  const index = motions.indexOf(bone)
  const { parent } = motions.bones[index]!
  const axis = skeleton.restPositions[motions.indexOf(child)]!.clone().sub(skeleton.restPositions[index]!).normalize()
  const turn = skeleton.turnOf(parent, new Quaternion()).invert().multiply(skeleton.turnOf(index, new Quaternion()))
  const angle = 2 * Math.atan2(new Vector3(turn.x, turn.y, turn.z).dot(axis), turn.w)
  return Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * (180 / Math.PI)
}

describe('体の形', () => {
  // 手足が付け根から半回転すると、つながる骨盤や肩が絞られてつぶれる
  it.each([['UpLeg', 'Leg', 90], ['Leg', 'Foot', 60], ['Arm', 'ForeArm', 110]] as const)('%s が軸まわりにねじ切れない', (bone, child, limit) => {
    const skeleton = new Skeleton(hero)
    const pose = new Pose(hero.bones.length)
    const gaits = [...HERO_ANIMATION.gaits.free, ...HERO_ANIMATION.gaits.armed].map(({ clip }) => clip)
    const clips = [
      ...gaits, ...Object.keys(ATTACKS), 'dodge', 'stop', 'guard', ...GUARD_WALKS, 'guardHit', 'guardBreak', 'hurt', 'hurtArmed', 'draw', 'sheathe', 'drink'
    ]
    for (const clip of clips) {
      const { duration } = hero.clip(clip)
      const twists: number[] = []
      for (let time = 0; time < duration; time += 0.05) {
        skeleton.update(hero.sample(clip, time, pose))
        for (const side of ['Left', 'Right']) twists.push(twistOf(hero, skeleton, side + bone, side + child))
      }
      twists.sort((a, b) => a - b)
      expect(twists[Math.floor(twists.length * 0.9)], clip).toBeLessThan(limit)
    }
  })
})

describe('立ち止まった姿', () => {
  it('走って止まった後、足が震えず、抜刀した構えの足幅に戻る', async () => {
    const sim = await Simulation.create(() => {})
    const skeleton = new Skeleton(hero)
    const motion = new HeroMotion(hero, skeleton)
    const idle = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }
    const feet = ['LeftFoot', 'RightFoot'].map((name) => hero.indexOf(name))
    const step = (count: number, intent: object, onStep?: () => void) => {
      for (let i = 0; i < count; i++) {
        sim.step(SIMULATION.fixedStep, { ...idle, ...intent }, true)
        motion.update(SIMULATION.fixedStep, sim.player.getPose(1))
        skeleton.update(motion.pose)
        onStep?.()
      }
    }
    sim.player.body.teleport({ x: 0, y: sim.terrain.heightAt(0, 12) + 0.02, z: 12 }, 0)
    sim.player.press('toggleWeapon')
    step(60, {})
    step(60, { y: 1 })
    step(90, {})
    const previous = feet.map((foot) => skeleton.positions[foot]!.clone())
    let moved = 0
    step(120, {}, () => feet.forEach((foot, i) => {
      moved = Math.max(moved, previous[i]!.distanceTo(skeleton.positions[foot]!))
      previous[i]!.copy(skeleton.positions[foot]!)
    }))
    expect(moved).toBeLessThan(0.002)
    skeleton.update(hero.sample('armedIdle', 0, new Pose(hero.bones.length)))
    feet.forEach((foot, i) => {
      const target = skeleton.positions[foot]!.clone()
      target.z += HERO_ANIMATION.armedIdle.footOffsets[i]!
      expect(previous[i]!.distanceTo(target)).toBeLessThan(0.001)
    })
    sim.dispose()
  })
})

describe('抜刀して立つ姿', () => {
  const { calm } = HERO_ANIMATION.armedIdle
  const standing: PlayerPose = {
    position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, yawRate: 0, verticalSpeed: 0, grounded: true,
    action: 'move', actionTime: 0, attack: 'light1', spell: 'bolt', gesture: 'touch', armed: true, inCombat: false, wantsMove: false, moveAngle: 0
  }
  const reference = new HeroMotion(hero, new Skeleton(hero))
  reference.update(0, standing)
  const rest = reference.pose

  /** seconds 秒立ち続け、inCombat の間だけ戦闘中にする。毎コマの姿勢を check に渡す */
  function stand (seconds: number, inCombat: (time: number) => boolean, check: (pose: Pose, time: number) => void): void {
    const motion = new HeroMotion(hero, new Skeleton(hero))
    for (let time = 0; time < seconds; time += DT) {
      motion.update(DT, { ...standing, inCombat: inCombat(time) })
      check(motion.pose, time)
    }
  }

  it('静かな構えの区間は、終わりが始まりの姿勢につながる', () => {
    const motion = new HeroMotion(hero, new Skeleton(hero))
    motion.update(calm, standing)
    expect(largestTurn(rest, motion.pose)).toBeLessThan(0.01)
  })

  it('見回しや剣を眺める間も、両足を置いたまま膝がつま先の側へ曲がる', () => {
    const skeleton = new Skeleton(hero)
    skeleton.update(rest)
    const legs = ['Left', 'Right'].map((side) => {
      const { upper, lower, end } = skeleton.chain(side + 'UpLeg', side + 'Leg', side + 'Foot')
      const toe = hero.indexOf(side + 'ToeBase')
      const at = skeleton.positions
      return { upper, lower, end, toe, ankle: at[end]!.clone(), tip: at[toe]!.clone() }
    })
    let leastFlex = Math.PI
    let leastForward = Infinity
    let drift = 0
    stand(hero.clip('armedIdle').duration, () => false, (pose) => {
      skeleton.update(pose)
      const at = skeleton.positions
      for (const { upper, lower, end, toe, ankle, tip } of legs) {
        const thigh = at[lower]!.clone().sub(at[upper]!)
        const shin = at[end]!.clone().sub(at[lower]!)
        leastFlex = Math.min(leastFlex, thigh.angleTo(shin))
        // 角度だけでは逆向きの膝も通る。股関節と足首の中点から、靴の前方への張り出しを測る
        const middle = at[upper]!.clone().lerp(at[end]!, 0.5)
        const forward = at[toe]!.clone().sub(at[end]!).setY(0).normalize()
        leastForward = Math.min(leastForward, at[lower]!.clone().sub(middle).dot(forward))
        drift = Math.max(drift, ankle.distanceTo(at[end]!), tip.distanceTo(at[toe]!))
      }
    })
    expect(leastFlex).toBeGreaterThan(Math.PI / 6)
    expect(leastForward).toBeGreaterThan(0.08)
    expect(drift).toBeLessThan(0.001)
  })

  it('足幅を直しても腰と上体、剣と盾を持つ手は元の演技からずれない', () => {
    const source = new Pose(hero.bones.length)
    const raw = new Skeleton(hero)
    const shown = new Skeleton(hero)
    const bones = ['Hips', 'Head', 'LeftHand', 'RightHand'].map((name) => hero.indexOf(name))
    let error = 0
    stand(hero.clip('armedIdle').duration, () => false, (pose, time) => {
      raw.update(hero.sample('armedIdle', time + DT, source))
      shown.update(pose)
      for (const bone of bones) error = Math.max(error, shown.positions[bone]!.distanceTo(raw.positions[bone]!))
    })
    expect(error).toBeLessThan(1e-5)
  })

  it('戦闘中は、立ち続けても見回したり剣を眺めたりしない', () => {
    let largest = 0
    stand(40, () => true, (pose) => { largest = Math.max(largest, largestTurn(rest, pose)) })
    expect(largest).toBeLessThan(0.2)
  })

  it('戦闘中でなければ、見回したり剣を眺めたりする', () => {
    let largest = 0
    stand(17, () => false, (pose) => { largest = Math.max(largest, largestTurn(rest, pose)) })
    expect(largest).toBeGreaterThan(1)
  })

  // 見回している途中と、剣を眺めている途中
  it.each([4.3, 9.5, 13.6])('仕草を始めて %s 秒の所で戦闘が始まると、飛ばずに構えへ戻る', (startAt) => {
    const previous = new Pose(hero.bones.length)
    let fastest = 0
    stand(startAt + 20, (time) => time >= startAt, (pose, time) => {
      if (time >= startAt) fastest = Math.max(fastest, largestTurn(previous, pose))
      if (time > startAt + HERO_ANIMATION.blend.idle + DT) expect(largestTurn(rest, pose)).toBeLessThan(0.2)
      previous.copy(pose)
    })
    expect(fastest).toBeLessThan(0.25)
  })
})

describe('走っている間の乱れ', () => {
  const running: PlayerPose = {
    position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 4.8, yawRate: 0, verticalSpeed: 0, grounded: true,
    action: 'move', actionTime: 0, attack: 'light1', spell: 'bolt', gesture: 'touch', armed: false, inCombat: false, wantsMove: true, moveAngle: 0
  }

  /** 走り続けている主人公に、frames コマ分の変化を与え、その後も含めて毎コマ check を呼ぶ */
  function disturb (base: Partial<PlayerPose>, frames: number, change: Partial<PlayerPose>, startAt: number, check: (skeleton: Skeleton) => void): void {
    const skeleton = new Skeleton(hero)
    const motion = new HeroMotion(hero, skeleton)
    for (let i = 0; i < startAt + frames + 30; i++) {
      const disturbed = i >= startAt && i < startAt + frames
      motion.update(DT, { ...running, ...base, ...(disturbed ? change : {}) })
      skeleton.update(motion.pose)
      if (i >= startAt) check(skeleton)
    }
  }

  /** すねが腿に対して後ろへ曲がる角度 (rad)。負なら膝が逆に折れている */
  function kneeBend (skeleton: Skeleton, side: 'Left' | 'Right'): number {
    const [hip, knee, ankle] = ['UpLeg', 'Leg', 'Foot'].map((name) => hero.indexOf(side + name)) as [number, number, number]
    const thigh = new Vector3().subVectors(skeleton.positions[knee]!, skeleton.positions[hip]!).normalize()
    const shin = new Vector3().subVectors(skeleton.positions[ankle]!, skeleton.positions[knee]!).normalize()
    const across = new Vector3(1, 0, 0).applyQuaternion(skeleton.turnOf(hip, new Quaternion()))
    return Math.atan2(new Vector3().crossVectors(thigh, shin).dot(across), thigh.dot(shin))
  }

  const phases = Array.from({ length: 12 }, (_, i) => 60 + i * 4)

  it.each([
    ['走り', { speed: 4.8 }], ['全力疾走', { speed: 7.4 }], ['構えた走り', { speed: 4.3, armed: true }]
  ])('%s の途中で障害物に当たって急に遅くなっても、膝が逆に折れない', (_, base) => {
    for (const startAt of phases) {
      disturb(base, 20, { speed: 0.4 }, startAt, (skeleton) => {
        expect(Math.min(kneeBend(skeleton, 'Left'), kneeBend(skeleton, 'Right'))).toBeGreaterThan(-0.07)
      })
    }
  })

  it.each([
    ['方向キーを持ち替える間、入力が一瞬途切れても', 5, { wantsMove: false }],
    ['地面の凹凸で一瞬浮いても', 4, { grounded: false, verticalSpeed: -1 }]
  ])('%s、走りの演技が変わらない', (_, frames, change) => {
    for (const startAt of phases) {
      const undisturbed: Vector3[] = []
      const collect = (into: Vector3[]) => (skeleton: Skeleton) => { into.push(skeleton.positions[hero.indexOf('LeftFoot')]!.clone()) }
      const disturbed: Vector3[] = []
      disturb({}, frames, {}, startAt, collect(undisturbed))
      disturb({}, frames, change, startAt, collect(disturbed))
      undisturbed.forEach((foot, i) => expect(foot.distanceTo(disturbed[i]!)).toBeLessThan(0.01))
    }
  })

  it('走りながら低い段差を降りても、腰を落とさずに走り続ける', () => {
    for (const startAt of phases) {
      disturb({}, 20, { grounded: false, verticalSpeed: -4 }, startAt, (skeleton) => {
        expect(skeleton.positions[0]!.y).toBeGreaterThan(0.84)
      })
    }
  })
})

describe('盾を構えたままの移動', () => {
  const guarding: PlayerPose = {
    position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, yawRate: 0, verticalSpeed: 0, grounded: true,
    action: 'guard', actionTime: 0, attack: 'light1', spell: 'bolt', gesture: 'touch', armed: true, inCombat: false, wantsMove: false, moveAngle: 0
  }
  const feet = ['LeftFoot', 'RightFoot'].map((name) => hero.indexOf(name))
  const toes = HERO_FEET.map((name) => hero.indexOf(name))

  /** 構えてから毎コマ change の状態を与え、姿勢を skeleton に反映して check を呼ぶ */
  function play (frames: number, change: (frame: number) => Partial<PlayerPose>, check: (skeleton: Skeleton, frame: number) => void): void {
    const skeleton = new Skeleton(hero)
    const motion = new HeroMotion(hero, skeleton)
    for (let i = 0; i < frames; i++) {
      motion.update(DT, { ...guarding, actionTime: i * DT, ...change(i) })
      skeleton.update(motion.pose)
      check(skeleton, i)
    }
  }

  it.each([0, 45, 90, 135, 180, 225, 270, 315])('体から見て %s 度へ進むとき、接地した足が滑らず、両足が重ならない', (degrees) => {
    const moveAngle = (degrees * Math.PI) / 180
    const speed = 1.5
    const step = new Vector3(Math.sin(moveAngle), 0, Math.cos(moveAngle)).multiplyScalar(speed * DT)
    const previous = toes.map(() => new Vector3())
    const slips: number[] = []
    play(240, (i) => (i < 40 ? {} : { speed, moveAngle, wantsMove: true }), (skeleton, i) => {
      toes.forEach((toe, k) => {
        const position = skeleton.positions[toe]!
        const ground = skeleton.restPositions[toe]!.y + 0.012
        const grounded = position.y < ground && previous[k]!.y < ground
        if (i > 90 && grounded) slips.push(position.clone().sub(previous[k]!).add(step).setY(0).length() / DT)
        previous[k]!.copy(position)
      })
      if (i <= 90) return
      expect(skeleton.positions[feet[0]!]!.distanceTo(skeleton.positions[feet[1]!]!)).toBeGreaterThan(0.12)
      // 盾を持つ手は、常に体の前にある
      expect(skeleton.positions[hero.indexOf('LeftHand')]!.z).toBeGreaterThan(0.3)
    })
    slips.sort((a, b) => a - b)
    expect(slips.length).toBeGreaterThan(60)
    expect(slips[Math.floor(slips.length * 0.8)]).toBeLessThan(0.45)
  })

  it.each([0.6, 1.5, -1.5])('構えて立ったまま毎秒 %s rad で向きを変えるとき、地面に着いた足が滑らない', (rate) => {
    const slips: number[] = []
    const previous = toes.map(() => new Vector3())
    const up = new Vector3(0, 1, 0)
    let steps = 0
    let lifted = false
    play(300, (i) => ({ yaw: Math.max(0, Math.min(i, 240) - 60) * rate * DT }), (skeleton, i) => {
      const yaw = Math.max(0, Math.min(i, 240) - 60) * rate * DT
      const heights = toes.map((toe, k) => {
        const position = skeleton.positions[toe]!.clone().applyAxisAngle(up, yaw)
        const height = position.y - skeleton.restPositions[toe]!.y
        if (i > 60 && height < 0.012) slips.push(position.clone().sub(previous[k]!).setY(0).length() / DT)
        previous[k]!.copy(position)
        return height
      })
      const airborne = Math.max(...heights) > 0.025
      if (airborne && !lifted) steps++
      lifted = airborne
    })
    slips.sort((a, b) => a - b)
    expect(slips.length).toBeGreaterThan(200)
    expect(slips[Math.floor(slips.length * 0.9)]).toBeLessThan(0.1)
    expect(steps).toBeGreaterThan(3)
  })

  it('ジャストガードでは、足を動かさずに盾を外へ大きく払い、構えに戻る', () => {
    const { duration } = PLAYER_COMBAT.deflect
    const hand = hero.indexOf('LeftHand')
    const last = 60 + Math.round(duration / DT)
    const start = new Vector3()
    const stance = feet.map(() => new Vector3())
    let widest = 0
    play(last + 30, (i) => {
      if (i < 60) return {}
      return i < last ? { action: 'deflect', actionTime: (i - 60) * DT } : { actionTime: PLAYER_COMBAT.guard.raiseTime + (i - last) * DT }
    }, (skeleton, i) => {
      const position = skeleton.positions[hand]!
      if (i === 59) {
        start.copy(position)
        feet.forEach((foot, k) => stance[k]!.copy(skeleton.positions[foot]!))
      }
      if (i < 60) return
      // 左が正
      widest = Math.max(widest, position.x - start.x)
      feet.forEach((foot, k) => expect(skeleton.positions[foot]!.distanceTo(stance[k]!)).toBeLessThan(0.03))
      if (i === last + 29) expect(position.distanceTo(start)).toBeLessThan(0.05)
    })
    expect(widest).toBeGreaterThan(0.2)
  })

  it('立ったまま構えるとき、体が前後へ飛ばない', () => {
    const hips = new Vector3()
    play(60, (i) => (i < 20 ? { action: 'move', actionTime: 0 } : { actionTime: (i - 20) * DT }), (skeleton, i) => {
      if (i > 0) expect(skeleton.positions[0]!.distanceTo(hips)).toBeLessThan(0.05)
      hips.copy(skeleton.positions[0]!)
    })
  })

  it('左右へ切り返しても、足が一瞬で飛ばない', () => {
    for (let at = 80; at < 140; at += 5) {
      const previous = feet.map(() => new Vector3())
      play(at + 40, (i) => {
        if (i < 30) return {}
        const velocity = Math.max(-1.6, 1.6 - Math.max(0, i - at) * 14 * DT)
        return { speed: Math.abs(velocity), moveAngle: Math.sign(velocity) * (Math.PI / 2), wantsMove: true }
      }, (skeleton, i) => feet.forEach((foot, k) => {
        if (i >= at) expect(skeleton.positions[foot]!.distanceTo(previous[k]!) / DT).toBeLessThan(9)
        previous[k]!.copy(skeleton.positions[foot]!)
      }))
    }
  })
})

describe('歩行', () => {
  it.each([1.7, 3.2, 4.8, 7.4])('主人公が %s m/s で進むとき、接地した足がほとんど滑らない', (speed) => {
    expect(footSlip(hero, HERO_ANIMATION.gaits.free, HERO_LEGS, HERO_ANIMATION.stride, speed)).toBeLessThan(0.3 + speed * 0.12)
  })

  it.each([1.45, 4.3])('武器を構えて %s m/s で進むとき、接地した足がほとんど滑らない', (speed) => {
    expect(footSlip(hero, HERO_ANIMATION.gaits.armed, HERO_LEGS, HERO_ANIMATION.stride, speed)).toBeLessThan(0.3 + speed * 0.12)
  })

  it.each([HOUND.patrol.speed, HOUND.circle.speed, HOUND.chase.speed])('狼が %s m/s で進むとき、接地した足がほとんど滑らない', (speed) => {
    expect(footSlip(wolf, HOUND_ANIMATION.gaits, WOLF_LEGS, HOUND_ANIMATION.stride, speed)).toBeLessThan(0.4 + speed * 0.15)
  })
})

describe('Inertia', () => {
  it('動きを切り替えても姿勢が飛ばず、決めた時間で新しい動きに一致する', () => {
    const count = hero.bones.length
    const inertia = new Inertia(count)
    const pose = new Pose(count)
    const previous = new Pose(count)
    const target = new Pose(count)
    for (let i = 0; i < 30; i++) {
      inertia.apply(hero.sample('armedRun', i * DT, pose), DT)
      previous.copy(pose)
    }
    const jump = largestTurn(previous, hero.sample('light1', 0, target))
    expect(jump).toBeGreaterThan(0.5)
    for (let i = 0; i < 30; i++) {
      hero.sample('light1', 0, pose)
      if (i === 0) inertia.begin(pose, 0.15, 9)
      inertia.apply(pose, DT)
      expect(largestTurn(previous, pose)).toBeLessThan(jump * 0.45)
      previous.copy(pose)
    }
    expect(largestTurn(pose, target)).toBeLessThan(0.001)
  })
})
