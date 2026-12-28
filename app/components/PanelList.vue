<script setup lang="ts">
import { onMounted, ref } from 'vue'

/** 革の板に収める一覧。見出しは板に残し、一覧だけを送る */
const list = ref<HTMLElement | null>(null)

// 確認から戻ったときに、選んでいた行が見える所まで送っておく
onMounted(() => list.value?.querySelector('[data-default]')?.scrollIntoView({ block: 'nearest' }))
</script>

<template>
  <div ref="list" class="panel-list grid content-start gap-2">
    <slot />
  </div>
</template>

<style scoped>
/* バーは板の余白に置き、場所を常に取っておくので、出ても出なくても、行の右端は見出しとそろう */
.panel-list {
  min-height: 0;
  margin-right: -12px;
  padding-right: 4px;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

.panel-list::-webkit-scrollbar {
  width: 8px;
}

.panel-list::-webkit-scrollbar-track {
  border: 1px solid #3a3025;
  background: #0f0c0a;
}

.panel-list::-webkit-scrollbar-thumb {
  border: 1px solid #0f0c0a;
  background: linear-gradient(90deg, #8f7a58, #5a4a34);
}

.panel-list::-webkit-scrollbar-thumb:hover,
.panel-list::-webkit-scrollbar-thumb:active {
  background: var(--color-ember);
}

/* Firefox は上の指定を受けないので、色と太さだけを合わせる */
@supports not selector(::-webkit-scrollbar) {
  .panel-list {
    scrollbar-color: #6a5a43 #0f0c0a;
    scrollbar-width: thin;
  }
}
</style>
