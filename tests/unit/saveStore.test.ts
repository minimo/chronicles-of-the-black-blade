import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOCK } from '../../data/daylight'
import { STARTING_GEAR } from '../../data/items'
import { SaveStore } from '../../game/core/SaveStore'
import { SAVE_SLOTS, SAVE_VERSION, type SaveData } from '../../game/systems/saveData'

const KEY = 'chronicles-of-the-black-blade/save'

const journey = (name: string): SaveData => ({
  version: SAVE_VERSION, name, hour: CLOCK.start, county: 'grauen', position: { x: 1, y: 2, z: 3 }, yaw: 0, health: 80, stamina: 60, mana: 40,
  gold: STARTING_GEAR.gold, items: { ...STARTING_GEAR.items }, equipment: { ...STARTING_GEAR.equipment },
  quests: {}, inscriptions: [], balance: 0, openedChests: [], obtainedItems: [], beastSlain: false
})

describe('旅の記録の保存先', () => {
  let stored: Map<string, string>
  let writable: boolean
  const names = (store: SaveStore) => SAVE_SLOTS.map((slot) => store.load(slot)?.name ?? null)

  beforeEach(() => {
    stored = new Map()
    writable = true
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (!writable) throw new Error('QuotaExceededError')
        stored.set(key, value)
      }
    })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('3つの旅を別々に残し、開き直すと最後に遊んだ旅が選ばれる', () => {
    const store = new SaveStore()
    expect(store.current).toBe(1)
    for (const slot of SAVE_SLOTS) {
      store.select(slot)
      expect(store.save(journey(`旅人${slot}`))).toBe(true)
    }
    store.select(2)
    store.save(journey('書き直した旅人'))
    const reopened = new SaveStore()
    expect(names(reopened)).toEqual(['旅人1', '書き直した旅人', '旅人3'])
    expect(reopened.current).toBe(2)
    expect(reopened.load()?.name).toBe('書き直した旅人')
  })

  it('記録が1つだけだった頃の旅は、1つ目の記録として続けられる', () => {
    stored.set(KEY, JSON.stringify(journey('前からの旅人')))
    const store = new SaveStore()
    expect(names(store)).toEqual(['前からの旅人', null, null])
    expect(store.current).toBe(1)
  })

  it('最後に遊んだ記録が読めなければ、読める記録を選ぶ', () => {
    stored.set(`${KEY}-current`, '2')
    stored.set(`${KEY}-2`, '{ 壊れた記録')
    stored.set(`${KEY}-3`, JSON.stringify(journey('残った旅人')))
    const store = new SaveStore()
    expect(names(store)).toEqual([null, null, '残った旅人'])
    expect(store.current).toBe(3)
  })

  it('ブラウザに書けない間は控えを使い、ほかの番号の記録には触れない', () => {
    const store = new SaveStore()
    store.save(journey('旅人'))
    writable = false
    expect(store.save(journey('書けなかった旅人'))).toBe(false)
    store.select(2)
    expect(store.save(journey('もう1人'))).toBe(false)
    expect(names(store)).toEqual(['書けなかった旅人', 'もう1人', null])
    expect(names(new SaveStore())).toEqual(['旅人', null, null])
    // また書けるようになれば、控えではなく書いた記録を使う
    writable = true
    expect(store.save(journey('書けた旅人'))).toBe(true)
    expect(names(new SaveStore())).toEqual(['旅人', '書けた旅人', null])
  })
})
