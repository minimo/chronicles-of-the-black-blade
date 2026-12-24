<script setup lang="ts">
import { ref } from 'vue'
import { useGameEngine } from '~/composables/useGameEngine'
import { useMenuNavigation } from '~/composables/useMenuNavigation'
import { useGameStore } from '~/stores/game'

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const store = useGameStore()
const { navigate } = useMenuNavigation(root)
const engine = useGameEngine(canvas, navigate)
</script>

<template>
  <main ref="root" class="relative h-full" :data-device="store.device">
    <!-- コントローラーではマウスを固定しないため、操作中はカーソルだけを隠す -->
    <canvas
      ref="canvas" class="block size-full"
      :class="{ 'cursor-none': store.state === 'playing' && store.device !== 'keyboardMouse' }"
    />
    <TitleScreen v-if="store.state === 'title'" @start="engine.startNew" @continue="engine.continueSaved" />
    <PrologueScreen v-if="store.state === 'prologue'" @close="engine.play" />
    <PlayHud v-if="store.state === 'playing'" />
    <DialoguePanel v-if="store.state === 'talking'" @choose="engine.choose" @buy="engine.buy" @sell="engine.sell" />
    <JournalScreen
      v-if="store.state === 'journal'" :draw-map="engine.drawMap" @close="engine.play" @page="engine.openJournal" @equip="engine.equip"
    />
    <NoticeList v-if="store.state === 'talking' || store.state === 'prologue'" class="absolute top-6 left-5" />
    <DefeatScreen v-if="store.state === 'defeated'" @retry="engine.continueSaved" @title="engine.returnToTitle" />
    <PauseMenu v-if="store.state === 'paused'" @resume="engine.play" @title="engine.returnToTitle" />
  </main>
</template>
