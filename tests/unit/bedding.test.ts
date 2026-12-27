import { readFileSync } from 'node:fs'
import { Bone, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, ShaderLib, Skeleton, SkinnedMesh, Vector3, type Color, type Vector4 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { BEDDING, EYELIDS } from '../../data/bedding'
import { HEAD_IDS, HEADS } from '../../data/faces'
import { PEOPLE, type PersonId, type PersonModel } from '../../data/people'
import { SIMULATION } from '../../data/simulation'
import type { MotionSet } from '../../game/animation/MotionSet'
import { Blanket, limbsOf } from '../../game/entities/Blanket'
import { Drape } from '../../game/entities/Drape'
import type { VillagerPose } from '../../game/entities/Villager'
import { BODY_MATERIAL, HEAD_MATERIAL, VillagerSkin, wearHead } from '../../game/entities/VillagerSkin'
import { loadMotions } from './loadMotions'
import { createSettlement, type Settlement } from './settlement'

const DT = SIMULATION.fixedStep
const MODELS = ['merchant', 'smith', 'keeper', 'herbalist'] as const
const { surface, step, sag, foot } = BEDDING
const motions = Object.fromEntries(MODELS.map((model) => [model, loadMotions(model)])) as Record<PersonModel, MotionSet>
const materials = { cloth: new MeshStandardMaterial(), linen: new MeshStandardMaterial() }

const poseOf = (activity: VillagerPose['activity'], position = { x: 3, y: 1, z: -2 }, yaw = 0.7): VillagerPose =>
  ({ position, yaw, speed: 0, activity, time: 0, tool: null, errand: 'sleep', bedside: null, look: null })

const sleepOn = (blanket: Blanket, seconds: number, pose = poseOf('sleep')) => {
  for (let time = 0; time < seconds; time += DT) blanket.update(DT, pose)
}
/** 布団のすべての頂点。寝台の中央から見た位置 */
const pointsOf = ({ object }: Blanket): Vector3[] => object.children.flatMap((child) => {
  const { position } = (child as Mesh).geometry.attributes
  return Array.from({ length: position!.count }, (_, i) => new Vector3().fromBufferAttribute(position!, i))
})

interface ModelFile {
  meshes: { primitives: { attributes: Record<string, number>, material: number }[] }[]
  materials: { name: string }[]
  accessors: { min?: number[], max?: number[] }[]
}
/** glb の目次を読む */
const readModel = (name: string): ModelFile => {
  const file = readFileSync(`public/assets/models/${name}.glb`)
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as ModelFile
}

let place: Settlement
beforeAll(async () => { place = await createSettlement() })

describe('寝台の布団', () => {
  it('布は体の上に載り、体から離れた所では寝る面まで降りる', () => {
    const lying = { from: new Vector3(0, 0.1, -0.3), to: new Vector3(0, 0.1, 0.3), radius: 0.12 }
    const drape = new Drape([lying], { half: 0.6, head: -0.5, foot: 0.9 }, { step, surface, sag })
    expect(drape.heightAt(0, 0)).toBeCloseTo(0.22, 2)
    // 体の脇は、体の丸みより外まで張り、離れるほど低くなる
    const across = [0, 0.1, 0.15, 0.2, 0.3, 0.55].map((x) => drape.heightAt(x, 0))
    expect(across).toEqual([...across].sort((a, b) => b - a))
    expect(across[2]).toBeGreaterThan(surface + 0.03)
    expect(across[5]).toBeCloseTo(surface, 2)
    expect(drape.slackAt(0, 0)).toBeCloseTo(0, 3)
    expect(drape.slackAt(0.15, 0)).toBeGreaterThan(0.02)
  })

  it('18人全員の体を首の下から足先まで覆い、不自然に高くならず、縁は寝台の脇へ垂れる', () => {
    expect(place.villagers).toHaveLength(18)
    for (const [i, { id, residence: { bedWidth } }] of place.villagers.entries()) {
      const { model, size = 1 } = PEOPLE[id]
      const blanket = new Blanket(materials, motions[model], model, size, bedWidth, i * 5.3)
      sleepOn(blanket, 4)
      const points = pointsOf(blanket)
      expect(points.every(({ x, y, z }) => Number.isFinite(x + y + z)), id).toBe(true)
      const limbs = limbsOf(motions[model], model, size)
      const joint = (bone: string) => motions[model].indexOf(bone)
      expect(joint('LeftToeBase')).toBeGreaterThanOrEqual(0)
      for (const { from, to, radius } of limbs) {
        for (const { x, y, z } of [from, to]) {
          expect(Math.abs(x) + radius / 2, `${id} 幅`).toBeLessThan(bedWidth / 2 + BEDDING.overhang + 0.02)
          expect(z, `${id} 足元`).toBeLessThan(foot)
          if (z < blanket.edge + 0.1) continue
          const above = points.filter((point) => Math.hypot(point.x - x, point.z - z) < 0.03)
          expect(Math.max(...above.map((point) => point.y)), `${id} 高さ`).toBeGreaterThan(y + radius - 0.015)
        }
      }
      const heights = points.map(({ y }) => y)
      expect(Math.max(...heights), `${id} 最も高い所`).toBeLessThan(0.48)
      const sides = points.filter(({ x }) => Math.abs(x) > bedWidth / 2 + BEDDING.overhang)
      for (const side of [-1, 1]) expect(Math.min(...sides.filter(({ x }) => x * side > 0).map(({ y }) => y)), `${id} 脇`).toBeLessThan(-0.1)
      blanket.dispose()
    }
  })

  it('見えていない間に眠った人は、掛け終えた姿で現れる', () => {
    const [seen, late] = [0, 1].map(() => new Blanket(materials, motions.keeper, 'keeper', 1, 1, 0)) as [Blanket, Blanket]
    sleepOn(seen, 4)
    late.update(60, poseOf('sleep'))
    expect(late.object.visible).toBe(true)
    expect(late.edge).toBe(seen.edge)
    expect(pointsOf(late)).toEqual(pointsOf(seen))
  })

  it('横になると足元から首の下まで引き上げ、起きると足元へ戻って消える', () => {
    const blanket = new Blanket(materials, motions.merchant, 'merchant', 1, 1, 0)
    blanket.update(DT, poseOf('sit'))
    expect(blanket.object.visible).toBe(false)
    const edges: number[] = []
    for (let time = 0; time < 3; time += DT) {
      blanket.update(DT, poseOf('sleep'))
      edges.push(blanket.edge)
    }
    expect(edges[0]).toBe(foot)
    expect(edges).toEqual([...edges].sort((a, b) => b - a))
    const neck = limbsOf(motions.merchant, 'merchant', 1)[2]!.to.z
    expect(blanket.edge - neck).toBeCloseTo(BEDDING.collar, 2)
    // 起きて歩き出しても、布団は寝台を離れない
    const [x, z] = [blanket.object.position.x, blanket.object.position.z]
    sleepOn(blanket, BEDDING.pull.down / 2, poseOf('walk', { x: 9, y: 1, z: 9 }))
    expect(blanket.object.visible).toBe(true)
    expect([blanket.object.position.x, blanket.object.position.z]).toEqual([x, z])
    sleepOn(blanket, BEDDING.pull.down, poseOf('walk'))
    expect(blanket.object.visible).toBe(false)
  })
})

describe('住人の表情と体', () => {
  const wear = (id: PersonId, name = HEAD_MATERIAL) => {
    const shared = Object.assign(new MeshStandardMaterial(), { name })
    const mesh = new Mesh(new BufferGeometry(), shared)
    const skin = new VillagerSkin(new Group().add(mesh), id)
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
    const material = mesh.material as MeshStandardMaterial
    material.onBeforeCompile(shader as never, null as never)
    return { mesh, skin, shader, shared, material }
  }

  it('18人とも発話中は口が動き、表示が終わると閉じる。瞬きは短く、眠ると口元もゆるむ', () => {
    for (const id of Object.keys(PEOPLE) as PersonId[]) {
      const { skin, shader } = wear(id)
      const { uSpeech, uClosed, uRelax, uLips } = shader.uniforms
      expect((uLips!.value as Vector4).z).toBeGreaterThan(0)
      const pose = poseOf('talk')
      const samples = []
      for (let i = 0; i < 30; i++) {
        skin.update(DT, pose, foot, true)
        samples.push(uSpeech!.value as number)
      }
      expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.3)
      skin.update(0.12, pose, foot, false)
      expect(uSpeech!.value).toBe(0)
      let blink = 0
      for (let i = 0; i < 360; i++) {
        skin.update(DT, pose, foot)
        if ((uClosed!.value as number) > 0.5) blink++
      }
      expect(blink).toBeGreaterThan(0)
      expect(blink).toBeLessThan(30)
      skin.update(60, poseOf('sleep'), foot)
      expect(uRelax!.value).toBe(1)
      expect(uClosed!.value).toBe(1)
      skin.dispose()
    }
  })

  it('木こりは運ぶときは右手、割るときは両手で斧を握り、置いたら開く', () => {
    const { skin, shader } = wear('woodcutter', BODY_MATERIAL)
    const grip = shader.uniforms.uGrip!.value as { toArray (): number[] }
    skin.update(1, { ...poseOf('walk'), tool: 'axe' }, foot)
    expect(grip.toArray()).toEqual([0, 1])
    skin.update(1, { ...poseOf('chop'), tool: 'axe' }, foot)
    expect(grip.toArray()).toEqual([1, 1])
    skin.update(1, poseOf('idle'), foot)
    expect(grip.toArray()).toEqual([0, 0])
    expect(shader.vertexShader).toContain('uGrip.x')
    expect(wear('smith', BODY_MATERIAL).shader.vertexShader).not.toContain('uGrip.x')
    skin.dispose()
  })

  it('眠ると目を閉じ、起きると開く。ほかの住人の材質は変えない', () => {
    for (const id of Object.keys(PEOPLE) as PersonId[]) {
      const { skin, shader, shared, material } = wear(id)
      expect(material).not.toBe(shared)
      expect(shader.fragmentShader).toContain('uLidUpper')
      const closed = () => shader.uniforms.uClosed!.value as number
      const live = (activity: VillagerPose['activity'], seconds: number) => {
        for (let time = 0; time < seconds; time += DT) skin.update(DT, poseOf(activity), 0)
      }
      live('chat', 1)
      expect(closed()).toBe(0)
      live('sleep', EYELIDS.delay * 0.9)
      expect(closed()).toBe(0)
      live('sleep', EYELIDS.close + 0.2)
      expect(closed()).toBe(1)
      live('idle', EYELIDS.open + 0.05)
      expect(closed()).toBe(0)
      skin.dispose()
    }
  })

  it('布団の下の体だけを寝る面まで平らにし、影も消す。起きれば元に戻る', () => {
    const { mesh, skin, shader } = wear('gardener', BODY_MATERIAL)
    expect(shader.fragmentShader).toContain('uCloth')
    mesh.castShadow = true
    const pose = poseOf('sleep')
    const { position: { x, y, z }, yaw } = pose
    const tuck = shader.uniforms.uTuck!.value as Vector4
    /** 寝台の中央から足のほうへ along だけ離れた所が、布団の縁より先にあるか */
    const under = (along: number) => (x + Math.sin(yaw) * along) * tuck.x + (z + Math.cos(yaw) * along) * tuck.y - tuck.z > 0
    skin.update(DT, pose, -0.4)
    expect([under(0.5), under(-0.3), under(-0.4), under(-0.7)]).toEqual([true, true, false, false])
    expect(tuck.w).toBe(y)
    expect(mesh.castShadow).toBe(false)
    // 起きて寝台を離れる間も、下がっていく布団の下だけを平らにする
    skin.update(DT, poseOf('idle', { x: 4, y: 0.5, z: -2 }), 0.2)
    expect([under(0.5), under(0.1)]).toEqual([true, false])
    expect(tuck.w).toBe(y)
    expect(mesh.castShadow).toBe(false)
    skin.update(DT, poseOf('idle'), foot)
    expect([under(0.5), under(-0.7), under(3)]).toEqual([false, false, false])
    expect(mesh.castShadow).toBe(true)
  })

  it('体の服と手だけを染め、別に作った頭の色は変えない', () => {
    const body = wear('gardener', BODY_MATERIAL).shader
    expect(body.fragmentShader).toContain('dyed * uSkin')
    expect(body.fragmentShader).not.toContain('lidded')
    const { r, g, b } = body.uniforms.uSkin!.value as Color
    expect([r, g, b]).toEqual(HEADS.gardener.skin)
    expect(wear('gardener').shader.fragmentShader).not.toContain('uCloth')
    expect(wear('merchant', BODY_MATERIAL).shader.fragmentShader).not.toContain('uCloth')
  })

  it('仕事着に着替えても骨と布団の処理を保ち、頂点で色を付けた服を二重に染めない', () => {
    const dressed = (Object.keys(PEOPLE) as PersonId[]).filter((id) => PEOPLE[id].outfit)
    expect(new Set(dressed.map((id) => PEOPLE[id].outfit)).size).toBe(6)
    for (const id of dressed) {
      const file = readModel(`outfits/${PEOPLE[id].outfit}`)
      const [part] = file.meshes[0]!.primitives
      expect(file.materials[part!.material]!.name, id).toBe(BODY_MATERIAL)
      expect(Object.keys(part!.attributes), id).toEqual(expect.arrayContaining(['POSITION', 'COLOR_0', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']))
    }
    const skeleton = new Skeleton([new Bone()])
    const body = new SkinnedMesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial(), { name: BODY_MATERIAL }))
    body.bind(skeleton, new Matrix4())
    const outfit = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ vertexColors: true }))
    const skin = new VillagerSkin(body, 'gardener', outfit)
    expect(body.skeleton).toBe(skeleton)
    expect(body.geometry).toBe(outfit.geometry)
    expect(body.material.vertexColors).toBe(true)
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
    body.material.onBeforeCompile(shader as never, null as never)
    expect(shader.vertexShader).toContain('uTuck')
    expect(shader.fragmentShader).not.toContain('uCloth')
    skin.dispose()
  })

  it('モデルの頭を外し、その人の頭を同じ骨に付ける', () => {
    const skeleton = new Skeleton([new Bone()])
    const bind = new Matrix4().makeTranslation(0, 1, 0)
    const partOf = (name: string) => {
      const mesh = new SkinnedMesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial(), { name }))
      mesh.bind(skeleton, bind)
      mesh.castShadow = true
      mesh.frustumCulled = false
      return mesh
    }
    const [body, former] = [partOf(BODY_MATERIAL), partOf(HEAD_MATERIAL)]
    const figure = new Group().add(new Group().add(body, former))
    const head = new Mesh(new BufferGeometry(), Object.assign(new MeshStandardMaterial(), { name: HEAD_MATERIAL }))
    wearHead(figure, head)
    const worn = body.parent!.children.find((mesh) => mesh !== body) as SkinnedMesh
    expect(body.parent!.children).toHaveLength(2)
    expect(former.parent).toBeNull()
    expect([worn.geometry, worn.material, worn.skeleton]).toEqual([head.geometry, head.material, skeleton])
    expect(worn.bindMatrix).toEqual(bind)
    expect([worn.castShadow, worn.frustumCulled]).toEqual([true, false])
    expect(() => wearHead(new Group().add(body), head)).toThrow('頭')
  })
})

describe('住人の顔', () => {
  it('18人とも別の顔を持つ。モデルの顔のままなのは、モデルごとに1人だけ', () => {
    const faces = (Object.keys(PEOPLE) as PersonId[]).map((id) => (HEAD_IDS as PersonId[]).includes(id) ? id : PEOPLE[id].model)
    expect(new Set(faces).size).toBe(18)
  })

  it('頭のモデルは、体と同じ骨の番号と座標で作られている', () => {
    for (const id of HEAD_IDS) {
      const [head, body] = [readModel(`heads/${id}`), readModel(PEOPLE[id].model)]
      const [part] = head.meshes[0]!.primitives
      expect(head.materials[part!.material]!.name, id).toBe(HEAD_MATERIAL)
      expect(body.meshes[0]!.primitives.map(({ material }) => body.materials[material]!.name).slice(0, 2), id).toEqual([BODY_MATERIAL, HEAD_MATERIAL])
      // 目は頭の範囲にあり、頭は体の高さの上側に収まる
      const { min, max } = head.accessors[part!.attributes.POSITION!]!
      expect(min![1], id).toBeGreaterThan(0.2)
      expect(max![1], id).toBeLessThan(1.25)
      for (const { at: [x, y], half } of HEADS[id].eyes) {
        expect(Math.abs(x) + half[0], id).toBeLessThan(max![0]!)
        expect(y > min![1]! && y < max![1]!, id).toBe(true)
      }
      expect(HEADS[id].skin.every((value) => value > 0.2 && value < 2.5), `${id} 肌`).toBe(true)
    }
  })
})
