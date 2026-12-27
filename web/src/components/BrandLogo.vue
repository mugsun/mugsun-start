<!-- 品牌 logo：方标（随亮暗主题自动切换 2b5ae0 浅/深蓝标）+ Saira 实时字标 MUGSUN；整体高 28px -->
<script setup lang="ts">
import markDark from '@/assets/brand/2b5ae0-A-icon.svg'
import markLight from '@/assets/brand/2b5ae0-B-icon.svg'

defineProps<{ dark: boolean }>()
</script>

<template>
  <span class="brand" :class="{ 'on-dark': dark }" role="img" aria-label="Mugsun">
    <span class="mark">
      <img :src="dark ? markDark : markLight" alt="" width="28" height="28" draggable="false" />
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
.brand { display: inline-flex; align-items: center; gap: 8px; height: 28px; }
.mark { position: relative; width: 28px; height: 28px; border-radius: 6px; overflow: hidden; flex: none; }
.mark img { display: block; width: 28px; height: 28px; }
.on-dark .mark::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14); }
.word { font-family: 'Mugsun Saira', system-ui, -apple-system, 'Segoe UI', sans-serif; font-weight: 600; font-size: 16px; letter-spacing: 0.08em; line-height: 28px; color: var(--el-text-color-primary); }
</style>
