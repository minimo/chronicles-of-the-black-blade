<script setup lang="ts">
import { itemImage, type IconId } from '~/utils/itemImage'

defineProps<{ id: IconId }>()
const { baseURL } = useRuntimeConfig().app
</script>

<template>
  <!-- 名前は必ず隣に文字で出すか、押す物の名前に付ける -->
  <img :src="itemImage(baseURL, id)" alt="" draggable="false" class="object-contain">
</template>
