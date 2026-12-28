<script setup lang="ts">
import { ref } from 'vue'
import { REST } from '~~/data/rest'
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
    <DialoguePanel
      v-if="store.state === 'talking'" @choose="engine.choose" @buy="engine.buy" @offer="engine.offerSale" @amount="engine.setSaleAmount" @forge="engine.offerForge"
      @speaking="engine.speaking"
    />
    <JournalScreen
      v-if="store.state === 'journal'" :draw-map="engine.drawMap" @close="engine.play" @page="engine.openJournal"
      @equip="engine.equip" @unequip="engine.unequip" @use="engine.use" @discard="engine.discard"
    />
    <NoticeList v-if="store.state === 'talking' || store.state === 'prologue'" class="absolute top-6 left-5" />
    <!-- 会話で受け取り、話し終えて操作に戻っても、同じ物を出し続ける -->
    <RewardMessage v-if="store.state === 'playing' || store.state === 'talking'" class="absolute inset-x-0 top-[28%] -translate-y-1/2 sm:top-1/2" />
    <DefeatScreen v-if="store.state === 'defeated'" @retry="engine.continueSaved" @title="engine.returnToTitle" />
    <FoundItem v-if="store.state === 'examining' && store.found" :id="store.found" :key="store.found" @close="engine.play" />
    <PauseMenu v-if="store.state === 'paused'" @resume="engine.play" @title="engine.returnToTitle" />
    <!-- 焚き火のそばで過ごす間の暗転。操作に戻るのと同時に明るくなり始める -->
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0">
      <div
        v-if="store.state === 'resting'" data-testid="rest-veil" class="pointer-events-none absolute inset-0 bg-black transition-opacity ease-in-out"
        :style="{ transitionDuration: `${REST.fade}s` }"
      />
    </Transition>
  </main>
</template>
