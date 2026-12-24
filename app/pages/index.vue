<script setup lang="ts">
import { ref } from 'vue'
import { useGameEngine } from '~/composables/useGameEngine'
import { useMenuNavigation } from '~/composables/useMenuNavigation'
import { useGameStore } from '~/stores/game'

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const store = useGameStore()
const { navigate } = useMenuNavigation(root)
const { play, returnToTitle } = useGameEngine(canvas, navigate)
</script>

<template>
  <main ref="root" class="relative h-full" :data-device="store.device">
    <!-- コントローラーではマウスを固定しないため、操作中はカーソルだけを隠す -->
    <canvas
      ref="canvas" class="block size-full"
      :class="{ 'cursor-none': store.state === 'playing' && store.device !== 'keyboardMouse' }"
    />
    <TitleScreen v-if="store.state === 'title'" @start="play" />
    <PlayHud v-if="store.state === 'playing'" />
    <DefeatScreen v-if="store.state === 'defeated'" @retry="play" @title="returnToTitle" />
    <PauseMenu v-if="store.state === 'paused'" @resume="play" @title="returnToTitle" />
  </main>
</template>
