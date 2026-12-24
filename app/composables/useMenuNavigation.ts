import { watch, type Ref } from 'vue'
import type { MenuCommand } from '~~/game/types'
import { useGameStore } from '~/stores/game'

/** コントローラーの操作で、表示中のメニューの項目を移り、値を変え、決定する */
export function useMenuNavigation (root: Ref<HTMLElement | null>) {
  const store = useGameStore()

  // 押せない物も、tabindex を付ければ移れる。長い一覧を下まで送るために使う
  const items = () => [...(root.value?.querySelectorAll<HTMLElement>('button:enabled, input, select, [tabindex="0"]') ?? [])]
  const currentIndex = () => items().findIndex((item) => item === document.activeElement)

  const focusDefault = () => root.value?.querySelector<HTMLElement>('[data-default]')?.focus()

  const move = (step: number) => {
    const list = items()
    const index = currentIndex()
    if (index < 0) focusDefault()
    else list[(index + step + list.length) % list.length]?.focus()
  }

  const select = (element: HTMLSelectElement, index: number) => {
    if (!element.options[index] || index === element.selectedIndex) return
    element.selectedIndex = index
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }

  /** 値を持つ項目なら変更し、そうでなければ隣の項目へ移る */
  const adjust = (step: 1 | -1) => {
    const item = items()[currentIndex()]
    if (item instanceof HTMLSelectElement) {
      select(item, item.selectedIndex + step)
    } else if (item instanceof HTMLInputElement && item.type === 'range') {
      if (step > 0) item.stepUp()
      else item.stepDown()
      item.dispatchEvent(new Event('input', { bubbles: true }))
    } else {
      move(step)
    }
  }

  const confirm = () => {
    const item = items()[currentIndex()]
    if (!item) focusDefault()
    // 選択肢の一覧はスクリプトから開けないため、次の値へ進める
    else if (item instanceof HTMLSelectElement) select(item, (item.selectedIndex + 1) % item.length)
    else item.click()
  }

  // メニューが開いたときと、コントローラーに持ち替えたときに、主な項目を選んでおく
  watch(() => [store.state, store.device, store.journal?.page], () => {
    if (store.device !== 'keyboardMouse' && currentIndex() < 0) focusDefault()
  }, { flush: 'post' })

  return {
    navigate (command: MenuCommand): void {
      if (command === 'up') move(-1)
      else if (command === 'down') move(1)
      else if (command === 'left') adjust(-1)
      else if (command === 'right') adjust(1)
      else if (command === 'confirm') confirm()
    }
  }
}
