<script setup lang="ts">
import { computed } from 'vue'
import { SPELLS, type SpellId } from '~~/data/magic'
import type { MagicSnapshot } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

defineProps<{ magic: MagicSnapshot }>()

const store = useGameStore()
const castKey = computed(() => store.device === 'keyboardMouse' ? 'F' : gamepadLabel(store.device, 'cast'))
const ICONS: Record<SpellId, string> = {
  bolt: 'M4 14.5 13 4l-1.5 7H20L10 21l2-7.5z',
  barrier: 'M12 3.5a8.5 8.5 0 0 1 8.5 8.5v7h-17v-7A8.5 8.5 0 0 1 12 3.5zM7.5 19v-6.5a4.5 4.5 0 0 1 9 0V19',
  heal: 'M12 20.5c-5-3.2-7.5-6.2-7.5-9.7A4 4 0 0 1 12 8.5a4 4 0 0 1 7.5 2.3c0 3.5-2.5 6.5-7.5 9.7zM12 11v5M9.5 13.5h5'
}
</script>

<template>
  <div class="grid justify-items-end gap-1">
    <ul class="flex gap-1.5">
      <li
        v-for="({ id, cooldown, affordable }, index) in magic.spells" :key="id" :data-testid="`spell-${id}`"
        :data-selected="id === magic.spell"
        class="relative grid size-11 place-items-center overflow-hidden border bg-iron-950/75"
        :class="[id === magic.spell ? 'border-ember text-parchment' : 'border-iron-500/50 text-parchment-dim', { 'opacity-45': !affordable }]"
      >
        <svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
          <path :d="ICONS[id]" />
        </svg>
        <span v-if="store.device === 'keyboardMouse'" class="absolute top-0 left-1 text-[10px] text-ember">{{ index + 1 }}</span>
        <span class="absolute inset-0 origin-bottom bg-iron-950/80" :style="{ transform: `scaleY(${cooldown})` }" />
      </li>
    </ul>
    <p class="text-sm drop-shadow-[0_1px_2px_#000]" data-testid="spell-name">
      <span class="mr-2 text-xs text-ember">{{ castKey }}</span>{{ SPELLS[magic.spell].name }}
    </p>
    <!-- キーボードでは、枠の数字が切り替えの案内になる -->
    <p v-if="store.device !== 'keyboardMouse'" class="text-xs drop-shadow-[0_1px_2px_#000]" data-testid="spell-switch">
      <span class="mr-2 text-ember">十字キー左右</span>切り替え
    </p>
  </div>
</template>
