<script setup lang="ts">
import { computed } from 'vue'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const store = useGameStore()

/** コントローラーで構えている間は、同じボタンが納刀になるため出さない */
const potionKey = computed(() => {
  if (store.device === 'keyboardMouse') return 'R'
  return store.snapshot?.armed ? null : gamepadLabel(store.device, 'sheatheOrPotion')
})
const emptyPotion = computed(() => store.snapshot?.potions === 0)

const metrics = computed(() => {
  const s = store.snapshot
  if (!s) return []
  return [
    ['fps', s.fps.toFixed(0)],
    ['x', s.position.x.toFixed(2)],
    ['y', s.position.y.toFixed(2)],
    ['z', s.position.z.toFixed(2)],
    ['speed', s.speed.toFixed(2)],
    ['grounded', String(s.grounded)],
    ['camera', s.cameraDistance.toFixed(2)],
    ['action', s.action],
    ['armed', String(s.armed)],
    ['health', s.health.toFixed(0)],
    ['stamina', s.stamina.toFixed(0)],
    ['target', String(s.targetLocked)],
    ['kills', String(s.kills)]
  ]
})
</script>

<template>
  <div class="pointer-events-none absolute inset-0">
    <div v-if="store.snapshot" class="absolute top-5 left-5 grid w-[min(20rem,40vw)] gap-1.5">
      <StatusGauge label="体力" :value="store.snapshot.health" :max="store.snapshot.maxHealth" tone="health" />
      <StatusGauge
        label="スタミナ" :value="store.snapshot.stamina" :max="store.snapshot.maxStamina"
        tone="stamina" :dimmed="store.snapshot.exhausted"
      />
    </div>
    <ActionHelp class="absolute top-5 right-6" />
    <p
      v-if="store.snapshot"
      class="absolute right-6 bottom-6 flex items-baseline gap-3 border border-iron-500/50 bg-iron-950/70 px-4 py-2"
      :class="{ 'opacity-50': emptyPotion }"
    >
      <span v-if="potionKey" data-testid="potion-key" class="text-xs text-ember">{{ potionKey }}</span>
      <span class="text-sm">ポーション</span>
      <span data-testid="potions" class="text-xl tabular-nums">{{ store.snapshot.potions }}</span>
    </p>
    <p
      v-if="store.device === 'keyboardMouse' && store.snapshot && !store.snapshot.pointerLocked"
      class="absolute inset-x-0 bottom-12 mx-auto w-fit bg-iron-950/75 px-5 py-2 text-sm"
    >
      画面をクリックすると視点を操作できます
    </p>
    <dl
      v-if="store.debug"
      data-testid="debug"
      class="absolute top-20 left-5 grid grid-cols-[auto_auto] gap-x-4 bg-iron-950/75 px-4 py-3 font-mono text-xs"
    >
      <template v-for="[key, value] in metrics" :key="key">
        <dt class="text-parchment-dim">{{ key }}</dt>
        <dd :data-metric="key" class="text-right tabular-nums">{{ value }}</dd>
      </template>
    </dl>
  </div>
</template>
