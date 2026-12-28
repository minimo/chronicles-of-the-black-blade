import { watch, type Ref } from 'vue'
import type { MenuCommand } from '~~/game/types'
import { useGameStore } from '~/stores/game'

/** 移る先がないとき、上下で1回に頁を送る量 (px) */
const SCROLL_STEP = 80

/** コントローラーの操作で、表示中のメニューの項目を移り、値を変え、決定する。手帳ではキーボードの操作も受ける */
export function useMenuNavigation (root: Ref<HTMLElement | null>) {
  const store = useGameStore()

  /** 項目の間を移れる範囲。data-layer を付けた範囲があれば、最も手前に開いた物の中だけを移り、手帳の見出しなどへは出ない */
  const layer = () => [...(root.value?.querySelectorAll<HTMLElement>('[data-layer]') ?? [])].at(-1) ?? root.value
  /** マウスだけで押すボタン (tabindex が -1) は飛ばす */
  const items = () => [...(layer()?.querySelectorAll<HTMLElement>('button:enabled:not([tabindex="-1"]), input, select') ?? [])]
  const currentIndex = () => items().findIndex((item) => item === document.activeElement)
  /** 移れる物を何も選んでいない。項目がない頁で、頁の全体を選んでいるときは含めない */
  const isIdle = () => currentIndex() < 0 && !(items().length === 0 && document.activeElement === layer())

  const focusDefault = () => {
    const target = layer()?.querySelector<HTMLElement>('[data-default]') ?? (items().length === 0 ? layer() : null)
    target?.focus()
  }

  const move = (step: number) => {
    const list = items()
    if (isIdle()) focusDefault()
    else list[(currentIndex() + step + list.length) % list.length]?.focus()
  }

  /**
   * data-spatial を付けた範囲では、並び順ではなく、画面の上でその向きにある項目へ移る。
   * 同じまとまり (data-group) の、横か縦にそろう物、隣のまとまり、同じまとまりの離れた物の順に探す
   */
  const moveToward = (x: -1 | 0 | 1, y: -1 | 0 | 1): boolean => {
    const current = items()[currentIndex()]
    const region = current?.closest('[data-spatial]')
    if (!current || !region) return false
    const here = current.getBoundingClientRect()
    /** 中心同士のずれ */
    const shift = (rect: DOMRect) => ({ x: (rect.left + rect.right - here.left - here.right) / 2, y: (rect.top + rect.bottom - here.top - here.bottom) / 2 })
    /** その向きに離れている距離。後ろにあれば負 */
    const ahead = (rect: DOMRect) => shift(rect).x * x + shift(rect).y * y
    const away = (rect: DOMRect) => Math.hypot(shift(rect).x, shift(rect).y)
    const aligned = (rect: DOMRect) => x !== 0
      ? rect.top < here.bottom && rect.bottom > here.top : rect.left < here.right && rect.right > here.left
    const nearest = <T extends Element>(list: T[], accept: (rect: DOMRect) => boolean) =>
      list.map((element) => ({ element, rect: element.getBoundingClientRect() })).filter(({ rect }) => ahead(rect) > 1 && accept(rect))
        .sort((a, b) => away(a.rect) - away(b.rect))[0]?.element
    const group = current.closest('[data-group]')
    const inside = (parent: Element | null | undefined) => items().filter((item) => parent?.contains(item))
    const others = [...region.querySelectorAll('[data-group]')].filter((other) => other !== group && inside(other).length > 0)
    const beyond = nearest(others, aligned)
    const target = nearest(inside(group), aligned) ??
      (beyond && (beyond.querySelector<HTMLElement>('[data-default]') ?? inside(beyond)[0])) ?? nearest(inside(group), () => true)
    if (target) target.focus()
    // 端まで来ていれば、隠れている所を読めるように頁を送る
    else layer()?.scrollBy({ top: y * SCROLL_STEP })
    return true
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
    const { activeElement } = document
    // キーボードの Tab で、手帳の見出しなどを選んでいるときは、それを押す
    if (isIdle() && store.device === 'keyboardMouse' && activeElement instanceof HTMLButtonElement) activeElement.click()
    else if (isIdle()) focusDefault()
    else if (!item) return
    // 選択肢の一覧はスクリプトから開けないため、次の値へ進める
    else if (item instanceof HTMLSelectElement) select(item, (item.selectedIndex + 1) % item.length)
    else item.click()
  }

  /** 上下に移る。選べる物がない頁では、下まで読めるように送る */
  const moveVertically = (step: 1 | -1) => {
    if (items().length === 0) layer()?.scrollBy({ top: step * SCROLL_STEP })
    else moveToward(0, step) || move(step)
  }

  // メニューが開いたときと、コントローラーに持ち替えたときに、主な項目を選んでおく
  watch(() => [store.state, store.device, store.journal?.page], () => {
    if (store.device !== 'keyboardMouse' && isIdle()) focusDefault()
  }, { flush: 'post' })

  return {
    navigate (command: MenuCommand): void {
      if (command === 'up') moveVertically(-1)
      else if (command === 'down') moveVertically(1)
      else if (command === 'left') moveToward(-1, 0) || adjust(-1)
      else if (command === 'right') moveToward(1, 0) || adjust(1)
      else if (command === 'confirm') confirm()
      else if (command === 'back') root.value?.querySelector<HTMLElement>('[data-close]')?.click()
    }
  }
}
