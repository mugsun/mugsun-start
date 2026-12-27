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

function toggle(id: DeliveryOptionMeta['id']) {
  model.value = { ...model.value, [id]: !model.value[id] }
}
</script>

<template>
  <div class="delivery-list">
    <label
      v-for="opt in options"
      :key="opt.id"
      class="delivery-row"
      :class="{ checked: model[opt.id] }"
      :data-delivery-id="opt.id"
    >
      <input
        type="checkbox"
        class="sr-only"
        :checked="Boolean(model[opt.id])"
        @change="toggle(opt.id)"
      />
      <span class="sq-check" :class="{ checked: model[opt.id] }" aria-hidden="true">
        <svg v-if="model[opt.id]" width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square">
          <polyline points="2 6.5 4.8 9.2 10 3" />
        </svg>
      </span>
      <span class="dc-body">
        <span class="dn">{{ optName(opt) }}</span>
        <span class="dd">{{ optDesc(opt) }}</span>
      </span>
    </label>
  </div>
</template>

<style scoped>
.delivery-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.delivery-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.delivery-row:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.sq-check {
  width: 14px;
  height: 14px;
  border-radius: 1px;
  border: 1.5px solid var(--line-2);
  background: transparent;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.12s, border-color 0.12s;
}

.sq-check.checked {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--bg);
}

.dc-body {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}

.dn {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.dd {
  font-size: 12px;
  color: var(--faint);
}
</style>
