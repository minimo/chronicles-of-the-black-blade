import { GEAR_KINDS, ITEMS, type EquipSlot, type ItemId } from '../../data/items'
import { SMITHING, type ForgeStep } from '../../data/smithing'

/** 持ち物の見分け。鍛えた武具は「steelSword+2」のように、名前の後ろに段階を付ける。同じ武具でも、段階が違えば別の物として数える */
export type Piece = ItemId | `${ItemId}+${number}`

const pieceOf = (id: ItemId, level: number): Piece => level > 0 ? `${id}+${level}` : id

export const idOf = (piece: Piece): ItemId => piece.split('+')[0] as ItemId

/** 鍛えた段階。鍛えていなければ 0 */
export const levelOf = (piece: Piece): number => Number(piece.split('+')[1] ?? 0)

/** 身に着ける部位。武具でなければ null */
export function slotOf (piece: Piece): EquipSlot | null {
  const { kind } = ITEMS[idOf(piece)]
  return kind === 'sword' || kind === 'shield' || kind === 'armor' ? kind : null
}

export const isGear = (piece: Piece): boolean => GEAR_KINDS.includes(ITEMS[idOf(piece)].kind)

/** 画面に出す名前。段階を後ろに付ける */
export function nameOf (piece: Piece): string {
  const level = levelOf(piece)
  return `${ITEMS[idOf(piece)].name}${level > 0 ? ` +${level}` : ''}`
}

/** 攻撃力か防御力。どちらもない物は 0 */
export function powerOf (piece: Piece): number {
  const slot = slotOf(piece)
  return (ITEMS[idOf(piece)].power ?? 0) + (slot ? levelOf(piece) * SMITHING.gain[slot] : 0)
}

/** 商人が引き取る値段。引き取らない物は、鍛えても引き取らない */
export function valueOf (piece: Piece): number | null {
  const { value } = ITEMS[idOf(piece)]
  return value === undefined ? null : Math.round(value * (1 + SMITHING.markup * levelOf(piece)))
}

/** もう1段鍛えた物と、それに要る物。最高の段階か、鍛えられない物なら null */
export function nextForge (piece: Piece): { piece: Piece, step: ForgeStep } | null {
  const id = idOf(piece)
  const slot = slotOf(piece)
  const level = levelOf(piece)
  const step = slot && level < (SMITHING.limits[id] ?? 0) ? SMITHING.steps[slot][level] : undefined
  return step ? { piece: pieceOf(id, level + 1), step } : null
}

/** 記録に残した見分けを読む。知らない物は null。最高の段階を超えていれば、そこまで下げる */
export function parsePiece (text: string): Piece | null {
  const [, id, level = '0'] = /^(\w+?)(?:\+(\d+))?$/.exec(text) ?? []
  if (id === undefined || !Object.hasOwn(ITEMS, id)) return null
  return pieceOf(id as ItemId, Math.min(Number(level), SMITHING.limits[id as ItemId] ?? 0))
}
