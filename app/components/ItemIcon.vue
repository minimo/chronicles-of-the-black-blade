<script setup lang="ts">
import type { ItemKind } from '~~/data/items'

type IconKind = ItemKind | 'gold'

defineProps<{ kind: IconKind }>()

/** 24×24 の線画 */
const SHAPES: Record<IconKind, string[]> = {
  sword: ['M19.5 3 9 13.5', 'M19.5 3 17 3.6 8 12.6l1 1 1 1 9-9z', 'M5.6 12.4l6 6', 'M8 16l-3.6 3.6', 'M3.6 18.8l1.6 1.6'],
  shield: ['M12 3c2.6 1.4 5 2 7.5 2 .2 7-2 12.4-7.5 16C6.5 17.4 4.3 12 4.5 5 7 5 9.4 4.4 12 3z', 'M12 6.5v11', 'M7.5 10h9'],
  armor: ['M8 3.5 4 6l1.5 5L7 10.5V20h10v-9.5l1.5.5L20 6l-4-2.5c-1 1.7-2.3 2.5-4 2.5s-3-.8-4-2.5z', 'M12 9v11', 'M7 14.5h10'],
  potion: ['M10 3h4', 'M10.5 3v5.5L6.8 15a4 4 0 0 0 3.5 6h3.4a4 4 0 0 0 3.5-6l-3.7-6.5V3', 'M7.3 14.5h9.4'],
  quest: ['M12 3.5v2', 'M12 5.5c-3.5 0-4.5 2.5-4.7 6-.1 2.5-.8 4-2.3 5.5h14c-1.5-1.5-2.2-3-2.3-5.5-.2-3.5-1.2-6-4.7-6z', 'M10.5 17v1.5a1.5 1.5 0 0 0 3 0V17', 'M14 6l-1.5 4 2 2-1 3'],
  relic: ['M5 8l7-5 7 5-1.5 9L12 21l-5.5-4z', 'M12 8.5 9 12l3 3.5 3-3.5z', 'M12 3v5.5', 'M12 15.5V21'],
  gold: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M12 6.3a5.7 5.7 0 1 0 0 11.4 5.7 5.7 0 0 0 0-11.4z', 'M12 9v6', 'M10.2 10.8h3.6']
}
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-for="shape in SHAPES[kind]" :key="shape" :d="shape" />
  </svg>
</template>
