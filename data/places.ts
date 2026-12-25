import type { AltarId } from './balance'
import type { ItemId } from './items'
import { SITES, type Placement } from './world'

export type ChestId = 'hall' | 'hunter' | 'camp' | 'field' | 'circle' | 'fort' | 'lair'
export type InscriptionId = 'statue' | 'platform' | 'hall'

export interface ChestData {
  x: number
  z: number
  /** 正面 (錠前のある側) の向き */
  yaw: number
  gold?: number
  items?: Partial<Record<ItemId, number>>
}

const near = (site: { x: number, z: number }, dx: number, dz: number) => ({ x: site.x + dx, z: site.z + dz })

export const CHESTS: Record<ChestId, ChestData> = {
  /** 遺跡の広間の奥。王国の兵が残した剣 */
  hall: { x: 0, z: -19.9, yaw: 0, items: { soldierSword: 1 } },
  /** 狩人の小屋の軒下。リウが兄に贈った木彫りの小鳥 */
  hunter: { x: -109.05, z: 53.55, yaw: 1.45, gold: 15, items: { woodenBird: 1 } },
  camp: { ...near(SITES.camp, -1.6, -10.4), yaw: 0.2, gold: 60, items: { potion: 1 } },
  field: { ...near(SITES.field, 11.2, -4.2), yaw: -1.2, items: { bronzeShard: 1, potion: 1 } },
  circle: { x: 84, z: -112, yaw: 2.4, items: { plumbBob: 1, potion: 1 } },
  fort: { ...near(SITES.fort, 8.6, -5.2), yaw: -0.5, gold: 45, items: { starPlate: 1 } },
  lair: { ...near(SITES.lair, -4.5, -21), yaw: 0.35, gold: 120, items: { bronzeFinger: 1 } }
}

/** 王国の石工が残した、刻文の石板。yaw は刻んだ面の向き */
export const INSCRIPTIONS: Record<InscriptionId, { x: number, z: number, yaw: number, title: string, text: string }> = {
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
}

/** 街道の祠。祈ると体を休め、旅を記録する */
export const SHRINES: readonly { name: string, x: number, z: number, yaw: number }[] = [
  { name: '灯守の村の祠', x: -21.5, z: 137.5, yaw: Math.PI / 2 - 0.1 },
  { name: '灰街道の祠', x: 5.5, z: 63, yaw: -1.8 },
  { name: '森の入口の祠', x: -74, z: 84, yaw: 2.9 },
  { name: '風哭き丘の祠', x: 121, z: -53, yaw: 0.6 },
  { name: '見張り塔の祠', x: 141.6, z: -127, yaw: Math.PI / 2 },
  { name: '窪の手前の祠', x: 25.2, z: -147, yaw: -Math.PI / 2 },
  { name: '枯れ木道の祠', x: -146, z: -51, yaw: -1.9 }
]

export const ALTARS: Record<AltarId, { x: number, z: number, height: number, reach: number, name: string }> = {
  law: { ...SITES.law, height: 1.8, reach: 2.7, name: '静律の祭壇' },
  chaos: { ...SITES.chaos, height: 1.3, reach: 2.7, name: '渦動の祭壇' }
}

/** 地図に載せる地名 */
export const PLACE_NAMES: readonly { name: string, x: number, z: number, major?: boolean }[] = [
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

/** 手を触れられる物の配置。見た目と当たり判定の両方に使う */
export const RELICS: Record<'chests' | 'tablets' | 'shrines' | 'idols', readonly Placement[]> = {
  chests: Object.values(CHESTS).map(({ x, z, yaw }) => ({ model: 'chest', x, z, yaw })),
  tablets: Object.values(INSCRIPTIONS).map(({ x, z, yaw }) => ({ model: 'tablet', x, z, yaw, sink: 0.04 })),
  shrines: SHRINES.map(({ x, z, yaw }) => ({ model: 'shrine', x, z, yaw, sink: 0.05 })),
  // 祠の中の小さな女神像。広場の像と同じ形
  idols: SHRINES.map(({ x, z, yaw }) => ({ model: 'statue', x: x + Math.sin(yaw) * 0.03, z: z + Math.cos(yaw) * 0.03, yaw, scale: 0.34, sink: -0.44 }))
}

export const INTERACTION = {
  /** 物に手が届く距離に加える余裕 (m) と、体の向きから外れてよい角度 (rad) */
  reach: { chest: 1.75, tablet: 1.8, shrine: 2.3, campfire: 2.6, person: 2.7 },
  /** 祠で祈る、焚き火で休む、人と話すときに、敵に追われていてはならない距離 (m) */
  calmDistance: 26,
  /** 画面に出す、できることの名前 */
  labels: { chest: '開ける', tablet: '刻文を読む', shrine: '祈る', campfire: '休む', altar: '祈りを捧げる', person: '話す' },
  /** 敵に追われていてできないときの言い方 */
  refusals: { chest: '開けられない', tablet: '刻文を読めない', shrine: '祈れない', campfire: '休めない', altar: '祈りを捧げられない', person: '話せない' },
  halfAngle: 1.35,
  /** 演技の長さと、手が触れる時刻 (秒)、触れる物へ向き直る速さ (rad/s) */
  gestures: { open: { duration: 1.3, touchAt: 0.55 }, touch: { duration: 1.25, touchAt: 0.42 } },
  /** 触れてから、歩き出せるようになるまでの時間 (秒) */
  releaseAfter: 0.3,
  turnRate: 9
} as const
