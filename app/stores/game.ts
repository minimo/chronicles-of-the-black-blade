import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { ItemId } from '~~/data/items'
import { loadSettings, saveSettings } from '~~/game/core/SettingsStore'
import type { DialogueView } from '~~/game/systems/conversation'
import type { GameSettings, GameSnapshot, GameState, InputDevice, JournalView, Notice, Reward, SaveList } from '~~/game/types'

/** 知らせを出しておく時間 (ミリ秒) と、同時に出す数 */
const NOTICE_TIME = 4600
const NOTICE_LIMIT = 5
/** 受け取った物を画面の中央に出しておく時間 (ミリ秒) */
const REWARD_TIME = 4200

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
  /** 詳細を見せている、初めて手に入れた物 */
  const found = ref<ItemId | null>(null)
  const saves = shallowRef<SaveList>({ current: 1, records: { 1: null, 2: null, 3: null } })
  /** 遊んでいる旅の、最後の記録 */
  const save = computed(() => saves.value.records[saves.value.current])
  const notices = ref<(Notice & { key: number })[]>([])
  let noticeKey = 0

  function notify (notice: Notice): void {
    // 同じ知らせが続くときは、出し直して1つにまとめる
    notices.value = notices.value.filter(({ text }) => text !== notice.text)
    const key = noticeKey++
    notices.value = [...notices.value, { ...notice, key }].slice(-NOTICE_LIMIT)
    setTimeout(() => { notices.value = notices.value.filter((item) => item.key !== key) }, NOTICE_TIME)
  }

  const reward = shallowRef<Reward & { key: number } | null>(null)
  let rewardKey = 0

  /** 続けて受け取ったら、新しい方に替える */
  function showReward (received: Reward): void {
    const key = rewardKey++
    reward.value = { ...received, key }
    setTimeout(() => { if (reward.value?.key === key) reward.value = null }, REWARD_TIME)
  }

  const settings = reactive<GameSettings>(loadSettings())
  watch(settings, saveSettings)

  return { state, device, ready, progress, error, debug, snapshot, dialogue, journal, found, saves, save, notices, notify, reward, showReward, settings }
})
