import { defineStore } from 'pinia'
import { reactive, ref, shallowRef, watch } from 'vue'
import { loadSettings, saveSettings } from '~~/game/core/SettingsStore'
import type { DialogueView } from '~~/game/systems/conversation'
import type { GameSettings, GameSnapshot, GameState, InputDevice, JournalView, Notice, SaveSummary } from '~~/game/types'

/** 知らせを出しておく時間 (ミリ秒) と、同時に出す数 */
const NOTICE_TIME = 4600
const NOTICE_LIMIT = 5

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
  const dialogue = shallowRef<DialogueView & { gold: number } | null>(null)
  const journal = shallowRef<JournalView | null>(null)
  const save = shallowRef<SaveSummary | null>(null)
  const notices = ref<(Notice & { key: number })[]>([])
  let noticeKey = 0

  function notify (notice: Notice): void {
    // 同じ知らせが続くときは、出し直して1つにまとめる
    notices.value = notices.value.filter(({ text }) => text !== notice.text)
    const key = noticeKey++
    notices.value = [...notices.value, { ...notice, key }].slice(-NOTICE_LIMIT)
    setTimeout(() => { notices.value = notices.value.filter((item) => item.key !== key) }, NOTICE_TIME)
  }

  const settings = reactive<GameSettings>(loadSettings())
  watch(settings, saveSettings)

  return { state, device, ready, progress, error, debug, snapshot, dialogue, journal, save, notices, notify, settings }
})
