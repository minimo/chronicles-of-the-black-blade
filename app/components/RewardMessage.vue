<script setup lang="ts">
import { computed } from 'vue'
import { ITEMS } from '~~/data/items'
import { useGameStore } from '~/stores/game'
import type { IconId } from '~/utils/itemImage'

const store = useGameStore()
const lines = computed((): { id: IconId, name: string, amount: string }[] => {
  const { reward } = store
  if (!reward) return []
  return [
    ...reward.items.map(({ id, count }) => ({ id, name: ITEMS[id].name, amount: count > 1 ? `×${count}` : '' })),
    ...(reward.gold > 0 ? [{ id: 'gold' as const, name: '金貨', amount: `${reward.gold}` }] : [])
  ]
})
</script>

<template>
  <!-- 操作も会話も止めないので、クリックは下の画面へ通す -->
  <div role="status" class="pointer-events-none flex justify-center">
    <Transition
      appear mode="out-in" enter-from-class="translate-y-2 opacity-0" enter-active-class="transition duration-500 ease-out"
      leave-to-class="opacity-0" leave-active-class="transition duration-500"
    >
      <section
        v-if="store.reward" :key="store.reward.key" data-testid="reward"
        class="relative isolate grid justify-items-center gap-3 px-12 py-5 sm:px-24"
      >
        <div class="absolute inset-0 -z-10 border-y border-ember/60 bg-iron-950/85 mask-x-from-55%" />
        <h2 class="text-sm tracking-widest text-parchment">{{ store.reward.title }}</h2>
        <ul class="grid gap-2">
          <li v-for="{ id, name, amount } in lines" :key="id" class="flex items-center gap-3 text-xl">
            <ItemIcon :id="id" class="size-12" />
            <span>{{ name }}</span>
            <span v-if="amount" class="tabular-nums text-ember">{{ amount }}</span>
          </li>
        </ul>
      </section>
    </Transition>
  </div>
</template>
