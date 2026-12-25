<script setup lang="ts">
import type { Notice } from '~~/game/types'
import { useGameStore } from '~/stores/game'

const store = useGameStore()
const TONES: Record<Notice['tone'], string> = {
  gain: 'border-[#c29a4b]', quest: 'border-ember', balance: 'border-[#a57be0]', record: 'border-parchment', time: 'border-[#7f93bd]', warning: 'border-[#b0432f]'
}
</script>

<template>
  <TransitionGroup
    tag="ul" data-testid="notices" aria-live="polite"
    enter-from-class="-translate-x-4 opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-300"
    leave-active-class="absolute transition duration-500" move-class="transition duration-300" class="grid justify-items-start gap-1.5"
  >
    <li
      v-for="{ key, tone, text, detail } in store.notices" :key="key"
      class="max-w-[min(26rem,60vw)] border-l-2 bg-linear-to-r from-iron-950/85 to-iron-950/40 py-1.5 pr-6 pl-3 text-sm"
      :class="TONES[tone]"
    >
      {{ text }}<span v-if="detail" class="ml-3 text-xs text-parchment-dim">{{ detail }}</span>
    </li>
  </TransitionGroup>
</template>
