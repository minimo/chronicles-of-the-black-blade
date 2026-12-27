import type { PersonId } from './people'

/** 頭の基準姿勢で測った唇。横位置、目の中央から下への距離、口幅の半分、口角の高さ (モデル座標の千分の一) */
export const LIPS: Record<PersonId, [number, number, number, number]> = {
  merchant: [-2, 72, 42, 9], smith: [-3, 73, 25, -2],
  keeper: [-1, 76, 25, 2], herbalist: [-1, 78, 22, 4],
  farmer: [0, 92, 22, 1], gardener: [-1, 81, 32, 1],
  shepherd: [-2, 82, 36, 3], cowherd: [0, 84, 32, 1],
  washer: [-2, 69, 33, 7], baker: [0, 99, 36, -2],
  woodcutter: [0, 84, 38, 0], charcoalBurner: [0, 74, 33, 4],
  sawyer: [-3, 87, 34, 0], goatherd: [0, 73, 30, 8],
  wheelwright: [-2, 79, 29, -4], innkeeper: [1, 71, 34, 4],
  maid: [0, 79, 35, 10], drover: [0, 95, 46, 14]
}

export const EXPRESSION = {
  blink: { first: 2.3, spread: 2.8, duration: 0.165 },
  speech: { rate: 4.7, open: 0.05, close: 0.09 },
  gripTime: 0.22
} as const
