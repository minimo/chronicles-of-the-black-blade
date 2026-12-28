import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import type { GameEngine } from '~~/game/core/GameEngine'
import type { ItemId } from '~~/data/items'
import type { Piece } from '~~/game/systems/gear'
import type { SaveSlot } from '~~/game/systems/saveData'
import type { JournalPage, MenuCommand } from '~~/game/types'
import { useGameStore } from '~/stores/game'

/** エンジンの生成と破棄を画面の寿命に合わせ、イベントをストアへ橋渡しする */
export function useGameEngine (canvas: Ref<HTMLCanvasElement | null>, onMenuCommand: (command: MenuCommand) => void) {
  const store = useGameStore()
  const { baseURL } = useRuntimeConfig().app
  // リアクティブにすると Three.js の内部まで追跡されるため、通常の変数で保持する
  let engine: GameEngine | null = null
  let disposed = false

  const confirmLeave = (event: BeforeUnloadEvent) => {
    if (store.state === 'playing' || store.state === 'talking') event.preventDefault()
  }

  onMounted(async () => {
    window.addEventListener('beforeunload', confirmLeave)
    try {
      const { GameEngine } = await import('~~/game/core/GameEngine')
      if (disposed || !canvas.value) return
      const created = await GameEngine.create(canvas.value, store.settings, {
        baseUrl: baseURL,
        onProgress: (ratio) => { store.progress = ratio }
      })
      if (disposed) {
        created.dispose()
        return
      }
      engine = created
      engine.events.on('stateChanged', (state) => { store.state = state })
      engine.events.on('snapshot', (snapshot) => { store.snapshot = snapshot })
      engine.events.on('debugToggled', () => { store.debug = !store.debug })
      engine.events.on('deviceChanged', (device) => { store.device = device })
      engine.events.on('menuCommand', onMenuCommand)
      engine.events.on('dialogueChanged', (dialogue) => { store.dialogue = dialogue })
      engine.events.on('journalChanged', (journal) => { store.journal = journal })
      engine.events.on('itemFound', (id) => { store.found = id })
      engine.events.on('savesChanged', (saves) => { store.saves = saves })
      engine.events.on('noticed', store.notify)
      engine.events.on('rewarded', store.showReward)
      engine.announceSaves()
      store.ready = true
    } catch (cause) {
      console.error(cause)
      store.error = 'ゲームを起動できませんでした。通信環境を確かめ、WebGL 2 に対応したブラウザで開き直してください。'
    }
  })

  watch(store.settings, (settings) => engine?.updateSettings(settings))

  onBeforeUnmount(() => {
    disposed = true
    window.removeEventListener('beforeunload', confirmLeave)
    engine?.dispose()
    engine = null
    store.ready = false
    store.progress = 0
    store.state = 'title'
    store.device = 'keyboardMouse'
    store.dialogue = null
    store.journal = null
    store.found = null
    store.notices = []
    store.reward = null
  })

  return {
    play: () => engine?.play(),
    startNew: (name: string, slot: SaveSlot) => engine?.startNew(name, slot),
    continueSaved: (slot?: SaveSlot) => engine?.continueSaved(slot),
    returnToTitle: () => engine?.returnToTitle(),
    choose: (index: number) => engine?.choose(index),
    speaking: (active: boolean) => engine?.setSpeaking(active),
    buy: (id: ItemId) => engine?.buy(id),
    offerSale: (piece: Piece) => engine?.offerSale(piece),
    setSaleAmount: (amount: number) => engine?.setSaleAmount(amount),
    offerForge: (row: number) => engine?.offerForge(row),
    openJournal: (page: JournalPage) => engine?.openJournal(page),
    equip: (piece: Piece) => engine?.equip(piece),
    unequip: (piece: Piece) => engine?.unequip(piece),
    use: (id: ItemId) => engine?.use(id),
    discard: (piece: Piece) => engine?.discard(piece),
    drawMap: (canvas: HTMLCanvasElement) => engine?.drawMap(canvas)
  }
}
