<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { DeliveryOptionMeta, DeliveryOptionsRequest } from '@/api'
import { loc } from '@/lib/l10n'

defineProps<{ options: DeliveryOptionMeta[] }>()
const model = defineModel<DeliveryOptionsRequest>({ required: true })
const { locale } = useI18n()
</script>

<template>
  <div class="delivery-list">
    <label v-for="opt in options" :key="opt.id" class="delivery-item" :class="{ on: model[opt.id] }">
      <div class="delivery-text">
        <span class="dn">{{ loc(opt.name, locale) }}</span>
        <span class="dd">{{ loc(opt.description, locale) }}</span>
      </div>
      <el-switch v-model="model[opt.id]" :aria-label="loc(opt.name, locale)" />
    </label>
  </div>
</template>

<style scoped>
.delivery-list { display: flex; flex-direction: column; gap: 8px; }
.delivery-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.delivery-item.on { border-color: var(--el-color-primary-light-5); }
.delivery-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dn { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.dd { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; }
</style>
