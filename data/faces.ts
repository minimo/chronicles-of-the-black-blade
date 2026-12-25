import { EYELIDS, type Eye } from './bedding'
import { PEOPLE, type PersonId } from './people'
import table from './villagerHeads.json'

/** 顔の、目の位置とまぶたの色。長さと色の決め方は EYELIDS と同じ */
export interface Face {
  eyes: readonly [Eye, Eye]
  front: number
  upper: number
  lower: number
}

/** 体のモデルとは別に作った頭。skin は、手の肌を顔の色に合わせるために掛ける色 */
export interface Head extends Face {
  skin: readonly [number, number, number]
}

/** 自分の頭を持つ住人。ほかの住人の顔は、体のモデルに付いているもの */
export type HeadId = keyof typeof table & PersonId

/** tools/assets/split_people.py が、頭のモデルと一緒に書き出した値 */
export const HEADS = table as unknown as Readonly<Record<HeadId, Head>>
export const HEAD_IDS = Object.keys(table) as HeadId[]

export const headOf = (id: PersonId): Head | undefined => (HEADS as Partial<Record<PersonId, Head>>)[id]
export const faceOf = (id: PersonId): Face => headOf(id) ?? EYELIDS.faces[PEOPLE[id].model]
