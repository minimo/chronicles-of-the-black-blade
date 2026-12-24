import { parseSave, type SaveData } from '../systems/saveData'

const KEY = 'chronicles-of-the-black-blade/save'

/** ブラウザへの保存。使えない環境でも遊び続けられるよう、失敗は戻り値で知らせる */
export class SaveStore {
  /** 保存できない環境で、その回の間だけ使う控え */
  private fallback: SaveData | null = null

  load (): SaveData | null {
    try {
      const text = localStorage.getItem(KEY)
      return text === null ? this.fallback : parseSave(JSON.parse(text))
    } catch {
      return this.fallback
    }
  }

  save (data: SaveData): boolean {
    this.fallback = data
    try {
      localStorage.setItem(KEY, JSON.stringify(data))
      return true
    } catch {
      return false
    }
  }
}
