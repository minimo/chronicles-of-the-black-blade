<script setup lang="ts">
import { computed } from 'vue'
import type { GameAction, MenuCommand } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const store = useGameStore()

const KEYBOARD_CONTROLS = [
  ['W A S D', '移動'],
  ['マウス', 'カメラ旋回'],
  ['ホイール', 'カメラ距離'],
  ['左クリック', '攻撃 (連続で3段)'],
  ['W A S D + 左クリック', '跳躍攻撃 (納刀中)'],
  ['Q', '強攻撃'],
  ['右クリック', 'ガード (直前なら弾く)'],
  ['Shift', '回避'],
  ['E', '調べる、話す、拾う'],
  ['X', '抜刀と納刀'],
  ['R', 'ポーション'],
  ['中クリック', '敵にカメラを向ける'],
  ['Ctrl / C', '全力疾走'],
  ['I / M', '手帳、地図'],
  ['Esc', 'ポーズ'],
  ['L', '計測表示']
] as const

const controls = computed(() => {
  const { device } = store
  if (device === 'keyboardMouse') return KEYBOARD_CONTROLS
  const label = (action: GameAction | MenuCommand) => gamepadLabel(device, action)
  return [
    ['左スティック', '移動'],
    ['右スティック', 'カメラ旋回'],
    ['十字キー上下', 'カメラ距離'],
    [label('drawOrAttack'), '抜刀、攻撃 (3段)'],
    [`左スティック + ${label('drawOrAttack')}`, '跳躍攻撃 (納刀中)'],
    [label('heavy'), '強攻撃'],
    [label('guard'), 'ガード (直前なら弾く)'],
    [label('interactOrDodge'), '回避、話す、調べる、拾う'],
    [label('sheathe'), '納刀、全力疾走'],
    [label('sheatheOrPotion'), '納刀、ポーション'],
    [label('sprint'), '全力疾走の切替'],
    [label('target'), '敵にカメラを向ける'],
    [label('inventory'), '手帳'],
    [label('pause'), 'ポーズ'],
    [label('confirm'), 'メニューの決定']
  ] as const
})
</script>

<template>
  <dl data-testid="control-guide" class="grid grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-1.5 text-sm">
    <template v-for="[key, label] in controls" :key="label">
      <dt class="text-ember"><KeyLabel :text="key" /></dt>
      <!-- 言葉の途中ではなく、読点か空白で折る -->
      <dd class="text-balance break-keep">{{ label }}</dd>
    </template>
  </dl>
</template>
