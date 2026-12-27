import {
  Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Material, type Object3D
} from 'three'
import { ARMOR_LOOKS, BLADE_LOOKS, UNARMORED_LOOK } from '../../data/heroLooks'
import type { ItemId } from '../../data/items'
import { PALETTE } from '../../data/rendering'
import type { GameAssets } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'
import { patch } from '../rendering/shaderPatch'
import type { Equipment } from '../systems/Inventory'

/** 装備を付ける場所。人物の骨に合わせて毎フレーム動かす */
export interface HeroRig {
  root: Group
  hips: Group
  spine: Group
  chest: Group
  leftArm: Group
  rightArm: Group
  sword: Group
  scabbard: Group
  shield: Group
  flask: Group
}

/** 握った手の、握りの中心、柄の向き、指の付け根の向き。基準姿勢で手首から測った値 */
export const HANDS = {
  left: { grip: new Vector3(-0.0067, -0.0893, 0.0112), handle: new Vector3(0, 0, 1), finger: new Vector3(0.24, -0.96, 0.12).normalize() },
  right: { grip: new Vector3(0.0134, -0.0909, 0.0114), handle: new Vector3(0, 0, 1), finger: new Vector3(-0.24, -0.96, 0.12).normalize() }
}
/** 剣の原点から握りの中心までの高さ (m)。拳が鍔のすぐ下に接する位置。負の側に鍔と刃がある */
export const SWORD_GRIP = -0.015
/** 剣の素材の刃と柄を、当たり判定の長さへ合わせる倍率 */
const BLADE = { length: 0.655, hilt: 0.92, guard: 0.72 }
const SHIELD_SCALE = 0.66

function group (parent: Group, x: number, y: number, z: number): Group {
  const child = new Group()
  child.position.set(x, y, z)
  parent.add(child)
  return child
}

function part (parent: Group, geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

export function createHeroRig (): HeroRig {
  const root = new Group()
  // 腰、腹、胸の基準の高さ。骨の回転に合わせて動かす
  const hips = group(root, 0, 0.938, 0)
  const spine = group(root, 0, 1.088, 0)
  const chest = group(root, 0, 1.248, 0)
  // 剣は刃を -Y、握りの中心を SWORD_GRIP の高さに置く
  const scabbard = group(hips, 0.225, 0.07, 0.03)
  scabbard.rotation.set(0.62, 0, 0.12)
  const flask = group(root, 0, 0, 0)
  flask.visible = false
  const leftArm = group(root, 0, 0, 0)
  const rightArm = group(root, 0, 0, 0)
  rightArm.scale.x = -1
  return { root, hips, spine, chest, leftArm, rightArm, scabbard, sword: group(root, 0, 0, 0), shield: group(root, 0, 0, 0), flask }
}

type Wardrobe = Partial<Record<ItemId, Object3D>>

/** 素材の刺突剣を、幅の違う剣に作り替える */
function addSteelBlade (parent: Group, assets: GameAssets, id: keyof typeof BLADE_LOOKS): Object3D {
  const look = BLADE_LOOKS[id]
  const source = assets.arms.sword!
  const steel = source.material.clone()
  steel.color.set(look.color)
  steel.metalness = 1
  steel.roughness = look.roughness
  steel.envMapIntensity = look.shine
  const blade = source.geometry.clone()
  const position = blade.attributes.position!
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    const isBlade = y > 0.07 && Math.abs(position.getX(i)) < 0.03
    // 素材は細身の刺突剣。刃を短く幅広にし、鍔から下の柄は長さを保つ
    position.setXYZ(
      i, position.getX(i) * (isBlade ? look.width : BLADE.guard), y > 0 ? y * BLADE.length : y * BLADE.hilt,
      position.getZ(i) * (isBlade ? look.thickness : BLADE.guard)
    )
  }
  blade.rotateX(Math.PI)
  blade.computeVertexNormals()
  return part(parent, blade, steel)
}

/** 黒の剣。刃の割れ目が赤く光る */
function addCursedBlade (parent: Group, assets: GameAssets, wrap: Material): Object3D {
  const materials: Record<string, Material> = {
    blade: new MeshStandardMaterial({ color: 0x1f191c, roughness: 0.38, metalness: 0.85, vertexColors: true, envMapIntensity: 1.1 }),
    curse: new MeshStandardMaterial({ color: 0x120204, emissive: 0xff2433, emissiveIntensity: 2.6, roughness: 1 }),
    wrap
  }
  const sword = new Group()
  // 素材は握りの中心が原点
  sword.position.y = SWORD_GRIP
  for (const { geometry, material } of assets.relics.black_sword!) part(sword, geometry.clone(), materials[material.name]!)
  parent.add(sword)
  return sword
}

/** 門番の丸盾 */
function addWardenShield (parent: Group, assets: GameAssets, wrap: Material): Object3D {
  const { planks, bronze } = assets.surfaces
  const materials: Record<string, Material> = {
    planks: new MeshStandardMaterial({ map: planks.color, color: 0x9a7f62, roughness: 0.82, vertexColors: true }),
    iron: new MeshStandardMaterial({ color: 0x55565a, roughness: 0.5, metalness: 0.9, vertexColors: true }),
    bronze: new MeshStandardMaterial({ map: bronze.color, color: 0xd8c08e, roughness: 0.42, metalness: 0.85, vertexColors: true }),
    wrap
  }
  const shield = new Group()
  for (const { geometry, material } of assets.relics.warden_shield!) {
    part(shield, geometry.clone().rotateY(Math.PI), materials[material.name]!)
  }
  parent.add(shield)
  return shield
}

function addKiteShield (parent: Group, assets: GameAssets): Object3D {
  const shield = new Group()
  for (const name of ['shield_body', 'shield_trim', 'shield_clamps']) {
    const { geometry, material } = assets.arms[name]!
    const worn = material.clone()
    if (name === 'shield_body') worn.color.set(0x8b8580)
    // 盾は表を -Z へ向ける
    part(shield, geometry.clone().scale(SHIELD_SCALE, SHIELD_SCALE, SHIELD_SCALE).rotateY(Math.PI), worn)
  }
  parent.add(shield)
  return shield
}

/** 地面に寝かせた剣と盾。鍔や裏の握りの分だけ浮かせ (m)、刃先や縁が地面に着くよう傾ける (rad)。center は剣の長さの中ほど (m) */
const LYING = { sword: { lift: 0.052, tilt: 0.055, center: 0.33 }, shield: { lift: 0.04, tilt: 0.1 } }

/** 地面に落ちている剣か盾。手に持つ物と同じ形を、中心を原点にして寝かせる。剣でも盾でもなければ null */
export function createLyingGear (id: ItemId, assets: GameAssets): Group | null {
  const lying = new Group()
  const gear = group(lying, 0, 0, 0)
  if (id === 'kiteShield' || id === 'wardenShield') {
    if (id === 'kiteShield') addKiteShield(gear, assets)
    else addWardenShield(gear, assets, createClothMaterial(assets.cloth, { color: PALETTE.leather, roughness: 0.62 }))
    // 盾は表が -Z
    gear.rotation.x = Math.PI / 2 - LYING.shield.tilt
    gear.position.y = LYING.shield.lift
    return lying
  }
  if (id !== 'ironSword' && id !== 'soldierSword' && id !== 'steelSword') return null
  addSteelBlade(gear, assets, id)
  // 剣は刃が -Y で、身幅は X に広がる
  gear.rotation.x = Math.PI / 2 - LYING.sword.tilt
  gear.position.set(0, LYING.sword.lift, LYING.sword.center)
  return lying
}

/** 鎧の金属の部分を、着ている鎧に合わせて染め直せるようにする */
function createArmorDye (body: Object3D): (id: ItemId | null) => void {
  const uniforms = {
    uPlate: { value: new Color() }, uCover: { value: 0 }, uShade: { value: 1 }, uPlateMetal: { value: 1 }, uPlateRough: { value: 0.5 }
  }
  body.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const material = node.material as MeshStandardMaterial
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
        uniform vec3 uPlate;
        uniform float uCover;
        uniform float uShade;
        uniform float uPlateMetal;
        uniform float uPlateRough;`)
      shader.fragmentShader = patch(shader.fragmentShader, '#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        {
          // 黄みのある縁取りは、真鍮のまま残す
          float trim = smoothstep(0.015, 0.06, diffuseColor.r - diffuseColor.b);
          float plate = smoothstep(0.25, 0.6, metalnessFactor) * (1.0 - trim) * uCover;
          float shade = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * uShade;
          diffuseColor.rgb = mix(diffuseColor.rgb, uPlate * clamp(shade + 0.08, 0.0, 1.3), plate);
          metalnessFactor = mix(metalnessFactor, uPlateMetal, plate);
          roughnessFactor = mix(roughnessFactor, clamp(uPlateRough + (roughnessFactor - 0.45) * 0.4, 0.08, 1.0), plate);
        }`)
    }
    material.customProgramCacheKey = () => 'hero-armor'
  })
  return (id) => {
    const look = id ? ARMOR_LOOKS[id] : UNARMORED_LOOK
    uniforms.uCover.value = look?.cover ?? 0
    if (!look) return
    uniforms.uPlate.value.set(look.color)
    uniforms.uShade.value = look.shade
    uniforms.uPlateMetal.value = look.metalness
    uniforms.uPlateRough.value = look.roughness
  }
}

/** 剣、鞘、盾、小瓶の見た目を付け、身に着けている物へ替える関数を返す。body は人物のモデル */
export function attachEquipment (rig: HeroRig, assets: GameAssets, body: Object3D): (equipment: Equipment) => void {
  const { cloth } = assets
  const leather = createClothMaterial(cloth, { color: PALETTE.leather, roughness: 0.62 })
  const brass = new MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.42, metalness: 0.9 })
  part(rig.scabbard, new CylinderGeometry(0.043, 0.024, 0.84, 18).scale(1, 1, 0.42).translate(0, -0.45, 0), leather)
  part(rig.scabbard, new CylinderGeometry(0.047, 0.046, 0.07, 18).scale(1, 1, 0.46).translate(0, -0.055, 0), brass)
  part(rig.scabbard, new CylinderGeometry(0.041, 0.04, 0.025, 18).scale(1, 1, 0.48).translate(0, -0.3, 0), brass)
  part(rig.scabbard, new CylinderGeometry(0.028, 0.011, 0.11, 18).scale(1, 1, 0.5).translate(0, -0.84, 0), brass)

  const swords: Wardrobe = {
    ironSword: addSteelBlade(rig.sword, assets, 'ironSword'), soldierSword: addSteelBlade(rig.sword, assets, 'soldierSword'),
    steelSword: addSteelBlade(rig.sword, assets, 'steelSword'), blackSword: addCursedBlade(rig.sword, assets, leather)
  }
  const shields: Wardrobe = { kiteShield: addKiteShield(rig.shield, assets), wardenShield: addWardenShield(rig.shield, assets, leather) }
  const dye = createArmorDye(body)
  const shoulders = [rig.leftArm, rig.rightArm].map(arm => {
    const wardrobe: Wardrobe = {}
    for (const id of Object.keys(ARMOR_LOOKS) as ItemId[]) {
      const { geometry, material } = assets.pauldrons[id]!
      wardrobe[id] = part(arm, geometry, material)
    }
    return wardrobe
  })

  const glass = new MeshStandardMaterial({
    color: PALETTE.potion, roughness: 0.12, emissive: PALETTE.potion, emissiveIntensity: 0.5
  })
  part(rig.flask, new SphereGeometry(0.036, 16, 12), glass)
  part(rig.flask, new CylinderGeometry(0.012, 0.016, 0.05, 12).translate(0, 0.05, 0), glass)
  part(rig.flask, new TorusGeometry(0.014, 0.004, 6, 14).rotateX(Math.PI / 2).translate(0, 0.075, 0), brass)

  const show = (wardrobe: Wardrobe, worn: ItemId | null) => {
    for (const [id, object] of Object.entries(wardrobe)) object.visible = id === worn
  }
  return ({ sword, shield, armor }) => {
    show(swords, sword)
    rig.scabbard.visible = sword !== null
    show(shields, shield)
    for (const wardrobe of shoulders) show(wardrobe, armor)
    dye(armor)
  }
}
