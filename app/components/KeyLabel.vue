<script setup lang="ts">
import { computed } from 'vue'
import { useGameStore } from '~/stores/game'
import { splitGlyphs } from '~/utils/buttonGlyphs'

/** 操作の案内に出すボタン名。コントローラーのボタンは絵に替え、キーボードの A や X は文字のまま出す */
const props = defineProps<{ text: string }>()
const store = useGameStore()
const parts = computed(() => store.device === 'keyboardMouse' ? [{ text: props.text, glyph: false }] : splitGlyphs(props.text))
</script>

<template>
  <span>
    <template v-for="({ text: part, glyph }, index) in parts" :key="index">
      <ButtonGlyph v-if="glyph" :label="part" />
      <template v-else>{{ part }}</template>
    </template>
  </span>
</template>
