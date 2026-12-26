import type { AltarId } from '../../balance'
import type { County, Point } from '../../county'
import type { AltarData, ChestData, InscriptionData } from '../../places'
import { SITES } from './sites'

const near = (site: Point, dx: number, dz: number) => ({ x: site.x + dx, z: site.z + dz })

export const CHESTS = {
  /** 遺跡の広間の奥。王国の兵が残した剣 */
  hall: { x: 0, z: -19.9, yaw: 0, items: { soldierSword: 1 } },
  /** 狩人の小屋の軒下。リウが兄に贈った木彫りの小鳥 */
  hunter: { x: -109.05, z: 53.55, yaw: 1.45, gold: 15, items: { woodenBird: 1 } },
  camp: { ...near(SITES.camp, -1.6, -10.4), yaw: 0.2, gold: 60, items: { potion: 1 } },
  field: { ...near(SITES.field, 11.2, -4.2), yaw: -1.2, items: { bronzeShard: 1, potion: 1 } },
  circle: { x: 84, z: -112, yaw: 2.4, items: { plumbBob: 1, potion: 1 } },
  fort: { ...near(SITES.fort, 8.6, -5.2), yaw: -0.5, gold: 45, items: { starPlate: 1 } },
  lair: { ...near(SITES.lair, -4.5, -21), yaw: 0.35, gold: 120, items: { bronzeFinger: 1 } }
} satisfies Record<string, ChestData>

/** 王国の石工が残した、刻文の石板 */
export const INSCRIPTIONS = {
  statue: {
    x: -15.35, z: 1.3, yaw: 1.4, title: '石像の前の石板',
    text: '「第一の柱を立てる者、ここに立つ。神々の力を人の手に、と王は言われた」\nその下に、別の手で浅く刻まれている。「人の手には余る」'
  },
  platform: {
    x: 13.22, z: -0.6, yaw: -Math.PI / 2, title: '基壇の下の石板',
    text: '「破片を溶かし、三度鋳て、三度とも炉が割れた。割れるたびに、職人が十人ずつ、同じ夢から覚めなくなった」\n石板の縁に、黒く焦げた指の跡が幾筋も残っている。'
  },
  hall: {
    x: -4.2, z: -20.32, yaw: 0, title: '広間の石板',
    text: '「掘り当てた物は、どれも人の手に余った。最後の炉を落とし、我らはここを去る。兵の剣を一振り、櫃に残す。次に来る者が、身を守れるように」\n広間の奥に、錠の朽ちた櫃が見える。'
  }
} satisfies Record<string, InscriptionData>

export const SHRINES: County['shrines'] = [
  { name: '灯守の村の祠', x: -21.5, z: 137.5, yaw: Math.PI / 2 - 0.1 },
  { name: '灰街道の祠', x: 5.5, z: 63, yaw: -1.8 },
  { name: '森の入口の祠', x: -74, z: 84, yaw: 2.9 },
  { name: '風哭き丘の祠', x: 121, z: -53, yaw: 0.6 },
  { name: '見張り塔の祠', x: 141.6, z: -127, yaw: Math.PI / 2 },
  { name: '窪の手前の祠', x: 25.2, z: -147, yaw: -Math.PI / 2 },
  { name: '枯れ木道の祠', x: -146, z: -51, yaw: -1.9 }
]

export const ALTARS: Record<AltarId, AltarData> = {
  law: {
    name: '静律の祭壇', ...SITES.law, reach: 2.7,
    glow: { height: 2.6, color: 0xd8e6ff, intensity: 22, distance: 16 }, influence: { inner: 8, outer: 34 }
  },
  chaos: {
    name: '渦動の祭壇', ...SITES.chaos, reach: 2.7,
    glow: { height: 1.9, color: 0x9b52ff, intensity: 34, distance: 17 }, influence: { inner: 10, outer: 46 }
  }
}

export const PLACE_NAMES: County['placeNames'] = [
  { name: '灯守の村', ...SITES.village, major: true },
  { name: '神殿跡', x: 0, z: -4, major: true },
  { name: '静律の祭壇', ...SITES.law, major: true },
  { name: '渦動の祭壇', ...SITES.chaos, major: true },
  { name: '青銅喰いの窪', ...SITES.lair, major: true },
  { name: '略奪者の野営地', ...SITES.camp },
  { name: '見張り塔の跡', ...SITES.fort },
  { name: '旗立つ野', ...SITES.field },
  { name: '狩人の小屋', x: -112, z: 55 },
  { name: '立石の丘', x: 84, z: -112 },
  { name: '黒枝の森', x: -150, z: 14 },
  { name: '斧置きの集落', ...SITES.axeRest },
  { name: '轍の集落', ...SITES.wheelRuts },
  { name: '灰街道', x: -48, z: 85 }
]

export const HALLS: County['halls'] = [
  { x: 0, z: -8, radius: 26, echo: 0.3 },
  { ...SITES.fort, radius: 17, echo: 0.16 },
  { ...SITES.lair, radius: 34, echo: 0.24 },
  { ...SITES.chaos, radius: 24, echo: 0.2 }
]
