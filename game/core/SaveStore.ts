import { parseSave, SAVE_SLOTS, type SaveData, type SaveSlot } from '../systems/saveData'

const KEY = 'chronicles-of-the-black-blade/save'
/** 最後に遊んだ記録の番号 */
const CURRENT_KEY = `${KEY}-current`

/** 1つ目は、記録が1つだけだった頃の置き場所をそのまま使い、前からの旅を続けられるようにする */
const keyOf = (slot: SaveSlot): string => slot === 1 ? KEY : `${KEY}-${slot}`

/** ブラウザへの保存。使えない環境でも遊び続けられるよう、失敗は戻り値で知らせる */
export class SaveStore {
  /** ブラウザに書けなかった記録。その回の間だけ使う */
  private readonly unsaved = new Map<SaveSlot, SaveData>()
  private slot: SaveSlot

  constructor () {
    const last = this.lastSlot()
    this.slot = last && this.load(last) ? last : SAVE_SLOTS.find((slot) => this.load(slot)) ?? 1
  }

  /** 遊んでいる旅の記録の番号。タイトルでは、最後に遊んだ物 */
  get current (): SaveSlot {
    return this.slot
  }

  /** 以後に読み書きする記録を選ぶ */
  select (slot: SaveSlot): void {
    this.slot = slot
    try {
      localStorage.setItem(CURRENT_KEY, String(slot))
    } catch {
      // 残せなくても、次に開いたときに選ばれる記録が変わるだけ
    }
  }

  load (slot = this.slot): SaveData | null {
    const unsaved = this.unsaved.get(slot)
    if (unsaved) return unsaved
    try {
      return parseSave(JSON.parse(localStorage.getItem(keyOf(slot)) ?? 'null'))
    } catch {
      return null
    }
  }

  save (data: SaveData): boolean {
    try {
      localStorage.setItem(keyOf(this.slot), JSON.stringify(data))
      this.unsaved.delete(this.slot)
      return true
    } catch {
      this.unsaved.set(this.slot, data)
      return false
    }
  }

  private lastSlot (): SaveSlot | undefined {
    try {
      const stored = localStorage.getItem(CURRENT_KEY)
      return SAVE_SLOTS.find((slot) => String(slot) === stored)
    } catch {
      return undefined
    }
  }
}
