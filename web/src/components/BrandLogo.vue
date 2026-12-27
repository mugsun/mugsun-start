<!-- 官方 Mugsun 日出黑金方标（对齐 docs.mugsun.com）+ Saira 600 实时字标 MUGSUN -->
<script setup lang="ts">
import sunriseMark from '@/assets/brand/mugsun-icon-dark.svg'

defineProps<{ dark: boolean }>()
</script>

<template>
  <span class="brand" :class="{ 'on-dark': dark }" role="img" aria-label="Mugsun">
    <span class="mark">
      <img :src="sunriseMark" alt="" width="26" height="26" draggable="false" />
    </span>
    <span class="word" aria-hidden="true">MUGSUN</span>
  </span>
</template>

<style scoped>
@font-face {
  font-family: 'Mugsun Saira';
  font-style: normal;
  font-weight: 600;
  src: url('@/assets/brand/fonts/mugsun-saira-600.woff2') format('woff2');
  font-display: swap;
  unicode-range: U+0047, U+004D, U+004E, U+0053, U+0055;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 26px;
}
.mark {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 3px;
  overflow: hidden;
  flex: none;
}
.mark img {
  display: block;
  width: 26px;
  height: 26px;
}
.on-dark .mark::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
}
.word {
  font-family: 'Mugsun Saira', var(--sans);
  font-weight: 600;
  font-size: 15px;
  letter-spacing: 0.09em;
  line-height: 26px;
  color: var(--ink);
}
</style>
