import type { ItemId } from '~~/data/items'

/** 画像のある物。品物のほかに金貨がある */
export type IconId = ItemId | 'gold'

/** 品物ごとの画像。tools/assets/build_item_icons.py が作る */
export const itemImage = (baseURL: string, id: IconId): string => `${baseURL.replace(/\/$/, '')}/assets/icons/${id}.webp`
