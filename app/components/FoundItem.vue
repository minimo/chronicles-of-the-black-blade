<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ITEMS, type ItemId } from '~~/data/items'
import { KINDS, TINTS } from '~/utils/itemKinds'
import { parchmentImage } from '~/utils/parchmentImage'

const props = defineProps<{ id: ItemId }>()
defineEmits<{ close: [] }>()
const root = ref<HTMLElement | null>(null)
const { baseURL } = useRuntimeConfig().app
const item = computed(() => ITEMS[props.id])

onMounted(() => root.value?.querySelector<HTMLElement>('[data-default]')?.focus())
</script>

<template>
  <!-- 紙の外を押しても、閉じるボタンの選択を外さない。押し続けていた Enter では閉じない -->
  <section
    ref="root" role="dialog" aria-modal="true" aria-labelledby="found-name" aria-describedby="found-description" data-testid="found-item" :data-item="id"
    class="absolute inset-0 grid overflow-auto bg-iron-950/60 p-4 transition-opacity duration-300 starting:opacity-0"
    @mousedown.prevent @keydown.enter="$event.repeat && $event.preventDefault()"
  >
    <!-- 低い画面では、閉じるボタンまで収まるように、余白と絵柄を小さくする -->
    <div
      class="relative isolate m-auto grid min-h-[calc(var(--sheet)/1.6)] w-(--sheet) content-center justify-items-center gap-4 px-[calc(var(--sheet)*0.12)] py-[max(3.5rem,calc(var(--sheet)*0.1))] text-[#2e1f12] [--sheet:min(100vw_-_2rem,42rem,(100dvh_-_2rem)*1.6)] [@media(height<30rem)]:py-9"
    >
      <!-- 影も紙の縁の形に落とす -->
      <img :src="parchmentImage(baseURL)" alt="" draggable="false" class="absolute inset-0 -z-10 size-full drop-shadow-[0_18px_26px_rgb(0_0_0/0.75)]">
      <div class="flex items-center gap-4 justify-self-stretch sm:gap-6">
        <span class="slot-well grid size-24 shrink-0 place-items-center text-[#7d705c] [--corner:1.8rem] [--frame-width:12px] sm:[@media(height>=30rem)]:size-36" :style="{ '--tint': TINTS[item.kind] }">
          <OrnateCorners class="m-2 opacity-70" />
          <ItemIcon :id="id" class="relative size-[72%]" />
        </span>
        <div class="grid gap-1.5">
          <span class="text-sm tracking-widest text-[#6b2412]">{{ KINDS[item.kind] }}</span>
          <h2 id="found-name" class="text-xl tracking-wide sm:text-2xl">{{ item.name }}</h2>
          <p v-if="item.power !== undefined" class="text-sm tabular-nums">{{ item.kind === 'sword' ? '攻撃力' : '防御力' }} {{ item.power }}</p>
        </div>
      </div>
      <div class="ornate-rule justify-self-stretch" />
      <p id="found-description" class="justify-self-stretch leading-relaxed sm:text-lg">{{ item.description }}</p>
      <MenuButton data-testid="found-close" data-default class="mt-1" @click="$emit('close')">閉じる</MenuButton>
    </div>
  </section>
</template>
