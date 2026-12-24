import {
  CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, type BufferGeometry, type Material
} from 'three'
import { PALETTE } from '../../data/rendering'
import type { GameAssets } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'

/** 装備を付ける場所。人物の骨に合わせて毎フレーム動かす */
export interface HeroRig {
  root: Group
  hips: Group
  spine: Group
  chest: Group
  sword: Group
  scabbard: Group
  shield: Group
  flask: Group
}

/** 剣の原点から握りの中心までの高さ (m)。拳が鍔のすぐ下に接する位置。負の側に鍔と刃がある */
export const SWORD_GRIP = -0.015
/** 剣の素材の刃と柄を、当たり判定の長さへ合わせる倍率 */
const BLADE = { length: 0.655, width: 1.15, hilt: 0.92, guard: 0.72 }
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
  return { root, hips, spine, chest, scabbard, sword: group(root, 0, 0, 0), shield: group(root, 0, 0, 0), flask }
}

/** 剣、鞘、盾、小瓶の見た目を付ける */
export function attachEquipment (rig: HeroRig, assets: GameAssets): void {
  const { arms, cloth } = assets
  const steel = arms.sword!.material.clone()
  steel.metalness = 1
  steel.roughness = 0.85
  steel.envMapIntensity = 1.5
  const blade = arms.sword!.geometry.clone()
  const position = blade.attributes.position!
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    const isBlade = y > 0.07 && Math.abs(position.getX(i)) < 0.03
    // 素材は細身の刺突剣。刃を短く幅広にし、鍔から下の柄は長さを保つ
    position.setXYZ(
      i, position.getX(i) * (isBlade ? BLADE.width : BLADE.guard), y > 0 ? y * BLADE.length : y * BLADE.hilt,
      position.getZ(i) * (isBlade ? 1.1 : BLADE.guard)
    )
  }
  blade.rotateX(Math.PI)
  blade.computeVertexNormals()
  part(rig.sword, blade, steel)

  const leather = createClothMaterial(cloth, { color: PALETTE.leather, roughness: 0.62 })
  const brass = new MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.42, metalness: 0.9 })
  part(rig.scabbard, new CylinderGeometry(0.043, 0.024, 0.84, 18).scale(1, 1, 0.42).translate(0, -0.45, 0), leather)
  part(rig.scabbard, new CylinderGeometry(0.047, 0.046, 0.07, 18).scale(1, 1, 0.46).translate(0, -0.055, 0), brass)
  part(rig.scabbard, new CylinderGeometry(0.041, 0.04, 0.025, 18).scale(1, 1, 0.48).translate(0, -0.3, 0), brass)
  part(rig.scabbard, new CylinderGeometry(0.028, 0.011, 0.11, 18).scale(1, 1, 0.5).translate(0, -0.84, 0), brass)

  // 盾は表を -Z へ向ける
  for (const name of ['shield_body', 'shield_trim', 'shield_clamps']) {
    const { geometry, material } = arms[name]!
    const worn = material.clone()
    if (name === 'shield_body') worn.color.set(0x8b8580)
    part(rig.shield, geometry.clone().scale(SHIELD_SCALE, SHIELD_SCALE, SHIELD_SCALE).rotateY(Math.PI), worn)
  }

  const glass = new MeshStandardMaterial({
    color: PALETTE.potion, roughness: 0.12, emissive: PALETTE.potion, emissiveIntensity: 0.5
  })
  part(rig.flask, new SphereGeometry(0.036, 16, 12), glass)
  part(rig.flask, new CylinderGeometry(0.012, 0.016, 0.05, 12).translate(0, 0.05, 0), glass)
  part(rig.flask, new TorusGeometry(0.014, 0.004, 6, 14).rotateX(Math.PI / 2).translate(0, 0.075, 0), brass)
}
