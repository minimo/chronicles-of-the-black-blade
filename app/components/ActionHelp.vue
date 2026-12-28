<script setup lang="ts">
import { computed } from 'vue'
import { ATTACKS, PLAYER_COMBAT } from '~~/data/combat'
import type { GameAction } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel, sheathedLabel } from '~/utils/gamepadLabel'

interface HelpItem {
  key: string
  label: string
  /** スタミナが足りているか。すぐ戻るため、足りない間も消さずに薄くして並びを保つ */
  ready: boolean
}

const store = useGameStore()

/** 今の状態で使える操作。移動やポーズなどの基本的な物は含めない */
const items = computed<HelpItem[]>(() => {
  const { device, snapshot } = store
  if (!snapshot || snapshot.health <= 0) return []
  const { armed, hasSword, hasShield, stamina, exhausted } = snapshot
  const gamepad = device !== 'keyboardMouse'
  const keyOf = (action: GameAction, keyboard: string) => gamepad ? gamepadLabel(device, action) : keyboard
  const item = (key: string, label: string, ready = true): HelpItem => ({ key, label, ready })

  const list: HelpItem[] = []
  const strike = keyOf('drawOrAttack', '左クリック')
  if (!hasSword) {
    // 剣を外している間は、斬ることも抜くこともできない
  } else if (armed) {
    list.push(item(strike, '攻撃 (3段)', stamina >= ATTACKS.light1.stamina))
  } else {
    // コントローラーは抜くだけで止まり、マウスはそのまま斬りかかる
    list.push(item(strike, gamepad ? '抜刀' : '抜刀して攻撃'))
    list.push(item(`${gamepad ? '左スティック' : 'W A S D'} + ${strike}`, '跳躍攻撃', stamina >= ATTACKS.leap.stamina))
  }
  if (hasSword) list.push(item(keyOf('heavy', 'Q'), '強攻撃', stamina >= ATTACKS.heavy.stamina))
  if (hasShield) list.push(item(keyOf('guard', '右クリック'), 'ガード'))
  // コントローラーでは、手の届く物を調べられる間、同じボタンが回避にならない
  const interacting = gamepad && snapshot.hint !== null && !snapshot.hint.dodgeFirst
  list.push(item(keyOf('interactOrDodge', 'Shift'), '回避', stamina >= PLAYER_COMBAT.dodge.stamina && !interacting))
  if (armed) list.push(item(gamepad ? `${keyOf('sheathe', '')} / ${keyOf('sheatheOrPotion', '')}` : 'X', hasSword ? '納刀' : '盾を背負う'))
  else if (!gamepad && hasSword) list.push(item('X', '抜刀'))
  if (armed) list.push(item(keyOf('sprint', 'Ctrl / C'), hasSword ? '納刀して全力疾走' : '盾を背負って全力疾走', !exhausted))
  else list.push(item(gamepad ? sheathedLabel(device, 'sprint') : 'Ctrl / C', '全力疾走', !exhausted))
  list.push(item(keyOf('inventory', 'I / M'), '手帳'))

  // 出たり消えたりする物は最後に置き、ほかの行の位置を変えない
  const drinkable = snapshot.potions > 0 && snapshot.health < snapshot.maxHealth
  if (drinkable && !(gamepad && armed)) list.push(item(keyOf('sheatheOrPotion', 'R'), 'ポーション'))
  if (snapshot.targetLocked) list.push(item(keyOf('target', '中クリック'), 'カメラを敵から外す'))
  else if (snapshot.targetAvailable) list.push(item(keyOf('target', '中クリック'), '敵にカメラを向ける'))
  return list
})
</script>

<template>
  <dl
    v-if="items.length > 0"
    data-testid="action-help"
    class="grid grid-cols-[auto_auto] items-baseline gap-x-4 gap-y-1 border border-iron-500/50 bg-iron-950/70 px-4 py-3 text-sm"
  >
    <div
      v-for="{ key, label, ready } in items" :key="label"
      class="col-span-2 grid grid-cols-subgrid items-baseline transition-opacity"
      :class="{ 'opacity-40': !ready }"
    >
      <dt class="text-right text-ember"><KeyLabel :text="key" /></dt>
      <dd>{{ label }}</dd>
    </div>
  </dl>
</template>
