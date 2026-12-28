import type { Page } from '@playwright/test'
import { CLOCK } from '../../data/daylight'
import { STARTING_GEAR } from '../../data/items'
import { SAVE_VERSION, type SaveData } from '../../game/systems/saveData'

/** 1つ目の記録の置き場所。記録が1つだけだった頃から変わらない */
export const SAVE_KEY = 'chronicles-of-the-black-blade/save'

/** 離れた場所まで歩かずに確かめられるよう、旅の途中の記録を用意してから開く。読み直したときは上書きしない */
export async function placeSave (page: Page, change: Partial<SaveData> & Pick<SaveData, 'position' | 'yaw'>): Promise<void> {
  const save: SaveData = {
    version: SAVE_VERSION, name: 'ミラ', hour: CLOCK.start, county: 'grauen', health: 100, stamina: 100, mana: 100, gold: STARTING_GEAR.gold, items: { ...STARTING_GEAR.items },
    equipment: { ...STARTING_GEAR.equipment }, quests: {}, inscriptions: [], balance: 0, openedChests: [], obtainedItems: [], beastSlain: false, ...change
  }
  await page.addInitScript(([key, text]) => {
    if (sessionStorage.getItem('placed')) return
    sessionStorage.setItem('placed', 'yes')
    localStorage.setItem(key!, text!)
  }, [SAVE_KEY, JSON.stringify(save)])
}

/** 物や人の正面に、向かい合って立つ位置 */
export function facing (target: { x: number, z: number, yaw: number }, distance: number): Pick<SaveData, 'position' | 'yaw'> {
  const { x, z, yaw } = target
  return { position: { x: x + Math.sin(yaw) * distance, y: 0, z: z + Math.cos(yaw) * distance }, yaw: yaw + Math.PI }
}
