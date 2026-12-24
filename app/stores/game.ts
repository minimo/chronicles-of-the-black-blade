import { defineStore } from 'pinia'
import { reactive, ref, shallowRef } from 'vue'
import type { GameSettings, GameSnapshot, GameState, InputDevice } from '~~/game/types'

/** エンジンから受け取った状態のうち、UIの表示に必要なものだけを持つ */
export const useGameStore = defineStore('game', () => {
  const state = ref<GameState>('title')
  const device = ref<InputDevice>('keyboardMouse')
  const ready = ref(false)
  /** 素材の読み込みの進み具合。0 から 1 */
  const progress = ref(0)
  const error = ref<string | null>(null)
  const debug = ref(false)
  // 毎回丸ごと差し替えるため、深いリアクティブ化はしない
  const snapshot = shallowRef<GameSnapshot | null>(null)
  const settings = reactive<GameSettings>({ sensitivity: 1, invertY: false, volume: 0.7, quality: 'high' })

  return { state, device, ready, progress, error, debug, snapshot, settings }
})
