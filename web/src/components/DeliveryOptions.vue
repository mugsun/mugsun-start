<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { DeliveryOptionMeta, DeliveryOptionsRequest } from '@/api'
import { loc } from '@/lib/l10n'

defineProps<{ options: DeliveryOptionMeta[] }>()
const model = defineModel<DeliveryOptionsRequest>({ required: true })
const { t, te, locale } = useI18n()

function optName(opt: DeliveryOptionMeta): string {
  const key = `form.delivery.${opt.id}.name`
  return te(key) ? t(key) : loc(opt.name, locale.value)
}

function optDesc(opt: DeliveryOptionMeta): string {
  const key = `form.delivery.${opt.id}.desc`
  return te(key) ? t(key) : loc(opt.description, locale.value)
}
</script>

<template>
  <div class="delivery-list">
    <el-checkbox
      v-for="opt in options"
      :key="opt.id"
      v-model="model[opt.id]"
      class="delivery-check"
      :data-delivery-id="opt.id"
    >
      <span class="dc-body">
        <span class="dn">{{ optName(opt) }}</span>
        <span class="dd">{{ optDesc(opt) }}</span>
      </span>
    </el-checkbox>
  </div>
</template>

<style scoped>
.delivery-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.delivery-check.el-checkbox {
  height: auto;
  margin: 0;
  padding: 3px 0;
  align-items: flex-start;
  white-space: normal;
}

.delivery-check :deep(.el-checkbox__input) {
  margin-top: 2px;
}

.delivery-check :deep(.el-checkbox__label) {
  padding-left: 8px;
  white-space: normal;
  line-height: 1.4;
}

.dc-body {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}

.dn {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.dd {
  font-size: 12px;
  color: var(--text-3);
  font-weight: 400;
}
</style>
