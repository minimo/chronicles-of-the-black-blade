<script setup lang="ts">
import { computed } from 'vue'
import { BOONS } from '~~/data/balance'
import { SPELLS } from '~~/data/magic'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const store = useGameStore()

/** コントローラーで構えている間は、同じボタンが納刀になるため出さない */
const potionKey = computed(() => {
  if (store.device === 'keyboardMouse') return 'R'
  return store.snapshot?.armed ? null : gamepadLabel(store.device, 'sheatheOrPotion')
})
const interactKey = computed(() => store.device === 'keyboardMouse' ? 'E' : gamepadLabel(store.device, 'interactOrDodge'))
const emptyPotion = computed(() => store.snapshot?.potions === 0)

const metrics = computed(() => {
  const s = store.snapshot
  if (!s) return []
  return [
    ['fps', s.fps.toFixed(0)],
    ['hour', s.hour.toFixed(2)],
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
    ['mana', s.magic?.mana.toFixed(0) ?? '-'],
    ['balance', s.balance?.toFixed(1) ?? '-'],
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
      <StatusGauge v-if="store.snapshot.magic" label="魔力" :value="store.snapshot.magic.mana" :max="store.snapshot.magic.maxMana" tone="mana" />
      <DayClock :hour="store.snapshot.hour" :time="store.snapshot.time" class="mt-1" />
      <p v-if="store.snapshot.boon" data-testid="boon" class="relative mt-1 w-fit overflow-hidden bg-iron-950/70 px-3 py-1 text-xs">
        <span class="absolute inset-0 origin-left bg-[#8a6bc4]/30" :style="{ transform: `scaleX(${store.snapshot.boon.ratio})` }" />
        <span class="relative">{{ BOONS[store.snapshot.boon.id].name }}</span>
      </p>
      <p v-if="store.snapshot.magic && store.snapshot.magic.barrier > 0" data-testid="barrier" class="relative mt-1 w-fit overflow-hidden bg-iron-950/70 px-3 py-1 text-xs">
        <span class="absolute inset-0 origin-left bg-[#6f9ccf]/35" :style="{ transform: `scaleX(${store.snapshot.magic.barrier})` }" />
        <span class="relative">{{ SPELLS.barrier.name }}</span>
      </p>
    </div>
    <BalanceScale v-if="store.snapshot && store.snapshot.balance !== null" :value="store.snapshot.balance" class="absolute top-3 left-1/2 w-40 -translate-x-1/2" />
    <NoticeList class="absolute bottom-8 left-5" />
    <p
      v-if="store.snapshot?.hint" data-testid="hint"
      class="absolute inset-x-0 bottom-28 mx-auto flex w-fit items-baseline gap-3 border-y border-iron-500/50 bg-iron-950/75 px-6 py-2"
    >
      <span class="text-ember">{{ interactKey }}</span>
      <span>{{ store.snapshot.hint.label }}</span>
      <span class="text-sm text-parchment-dim">{{ store.snapshot.hint.name }}</span>
    </p>
    <ActionHelp class="absolute top-5 right-6" />
    <div v-if="store.snapshot" class="absolute right-6 bottom-6 grid justify-items-end gap-3">
      <SpellBar v-if="store.snapshot.magic" :magic="store.snapshot.magic" />
      <div class="flex items-baseline gap-5 border border-iron-500/50 bg-iron-950/70 px-4 py-2">
        <p class="flex items-baseline gap-3" :class="{ 'opacity-50': emptyPotion }">
          <span v-if="potionKey" data-testid="potion-key" class="text-xs text-ember">{{ potionKey }}</span>
          <span class="text-sm">ポーション</span>
          <span data-testid="potions" class="text-xl tabular-nums">{{ store.snapshot.potions }}</span>
        </p>
        <p class="flex items-baseline gap-3">
          <span class="text-sm">金貨</span>
          <span data-testid="hud-gold" class="text-xl tabular-nums text-ember">{{ store.snapshot.gold }}</span>
        </p>
      </div>
    </div>
    <p
      v-if="store.device === 'keyboardMouse' && store.snapshot && !store.snapshot.pointerLocked"
      class="absolute inset-x-0 bottom-12 mx-auto w-fit bg-iron-950/75 px-5 py-2 text-sm"
    >
      画面をクリックすると視点を操作できます
    </p>
    <dl
      v-if="store.debug"
      data-testid="debug"
      class="absolute top-46 left-5 grid grid-cols-[auto_auto] gap-x-4 bg-iron-950/75 px-4 py-3 font-mono text-xs"
    >
      <template v-for="[key, value] in metrics" :key="key">
        <dt class="text-parchment-dim">{{ key }}</dt>
        <dd :data-metric="key" class="text-right tabular-nums">{{ value }}</dd>
      </template>
    </dl>
  </div>
</template>
