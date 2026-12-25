<script setup lang="ts">
/** 四隅の向き。左上の形を裏返して使う */
const CORNERS = ['top-0 left-0', 'top-0 right-0 -scale-x-100', 'bottom-0 left-0 -scale-y-100', 'right-0 bottom-0 -scale-100']
</script>

<template>
  <!-- 枠の四隅に付ける、棘のある鉄の飾り。大きさは --corner、色は文字の色で決める -->
  <span aria-hidden="true" class="pointer-events-none absolute inset-0">
    <svg v-for="corner in CORNERS" :key="corner" viewBox="0 0 48 48" fill="currentColor" class="absolute size-(--corner,3rem)" :class="corner">
      <path d="M48 1.500 10 0 0 10 1.500 48 4 14 14 4z" />
      <path d="M7 7 19 12 31 31 12 19z" />
      <path d="M20 3.500 27 10 27 3zM3.500 20 10 27 3 27zM33 2.800 38 7 38 2.500zM2.800 33 7 38 2.500 38z" />
    </svg>
  </span>
</template>
