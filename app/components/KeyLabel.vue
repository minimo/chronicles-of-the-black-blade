<script setup lang="ts">
import { computed } from 'vue'
import { useGameStore } from '~/stores/game'
import { splitGlyphs } from '~/utils/buttonGlyphs'

/** 操作の案内に出すボタン名。ボタン、キー、マウスを絵に替える */
const props = defineProps<{ text: string }>()
const store = useGameStore()
const parts = computed(() => splitGlyphs(props.text, store.device))
</script>

<template>
  <span>
    <template v-for="({ text: part, shape }, index) in parts" :key="index">
      <ButtonGlyph v-if="shape" :label="part" :shape="shape" />
      <template v-else>{{ part }}</template>
    </template>
  </span>
</template>
