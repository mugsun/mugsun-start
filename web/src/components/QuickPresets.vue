<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { onClickOutside, useEventListener } from '@vueuse/core'
import { ArrowDown, Check } from '@element-plus/icons-vue'
import { form, metadata } from '@/lib/store'
import { availablePresets, applyPresetToForm, matchesPreset, type QuickPreset } from '@/lib/presets'

defineProps<{ compact?: boolean }>()

const { t } = useI18n()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)

const presets = computed(() => availablePresets(metadata.value))
const activePreset = computed(() => presets.value.find((p) => matchesPreset(p, form, metadata.value)) ?? null)

const triggerText = computed(() => {
  if (activePreset.value) return t(`presets.${activePreset.value.id}.title`)
  return t('header.presetCustom')
})

function isActive(preset: QuickPreset): boolean {
  return matchesPreset(preset, form, metadata.value)
}

function selectPreset(preset: QuickPreset) {
  applyPresetToForm(preset, form, metadata.value)
  open.value = false
}

onClickOutside(rootRef, () => {
  open.value = false
})

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape' && open.value) {
    open.value = false
    triggerRef.value?.focus()
  }
})
</script>

<template>
  <div v-if="presets.length" ref="rootRef" class="preset-dd">
    <button
      ref="triggerRef"
      type="button"
      class="preset-trigger"
      data-testid="preset-trigger"
      :aria-expanded="open"
      aria-haspopup="menu"
      @click="open = !open"
    >
      <span class="dot" :class="{ active: Boolean(activePreset) }" aria-hidden="true" />
      <span class="trigger-label">
        <template v-if="!compact">{{ t('header.presetTrigger', { name: triggerText }) }}</template>
        <template v-else>{{ t('header.presetPrefix') }}</template>
      </span>
      <el-icon class="chev" :class="{ rotated: open }" :size="12" aria-hidden="true"><ArrowDown /></el-icon>
    </button>

    <div v-if="open" class="preset-menu" role="menu" data-testid="preset-menu">
      <button
        v-for="p in presets"
        :key="p.id"
        type="button"
        role="menuitemradio"
        class="preset-item"
        :class="{ on: isActive(p) }"
        :aria-checked="isActive(p)"
        :data-preset-id="p.id"
        @click="selectPreset(p)"
      >
        <span class="item-body">
          <span class="item-top">
            <span class="item-title">{{ t(`presets.${p.id}.title`) }}</span>
            <span v-if="p.recommended" class="item-rec">{{ t('presets.recommended') }}</span>
          </span>
          <span class="item-desc">{{ t(`presets.${p.id}.desc`) }}</span>
        </span>
        <el-icon v-if="isActive(p)" class="item-check" :size="14" aria-hidden="true"><Check /></el-icon>
      </button>
    </div>
  </div>
</template>

<style scoped>
.preset-dd {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.preset-trigger {
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-subtle);
  color: var(--text-1);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s, background-color 0.15s;
}

.preset-trigger:hover {
  border-color: var(--border-hover);
  background: var(--bg);
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--border-hover);
  flex: none;
}

.dot.active {
  background: var(--brand-accent);
}

.trigger-label {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chev {
  color: var(--text-3);
  transition: transform 0.15s;
}

.chev.rotated {
  transform: rotate(180deg);
}

.preset-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 60;
  width: 268px;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid var(--border-input);
  background: var(--bg-popover);
  box-shadow: var(--shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.preset-item {
  appearance: none;
  width: 100%;
  border: 0;
  background: transparent;
  padding: 8px 10px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  font-family: var(--sans);
  cursor: pointer;
  transition: background-color 0.12s;
}

.preset-item:hover {
  background: var(--bg-rail);
}

.preset-item.on {
  background: var(--brand-soft);
}

.item-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.item-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.item-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.35;
}

.item-rec {
  font-size: 12px;
  font-weight: 500;
  color: var(--brand-accent);
}

.item-desc {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.35;
}

.item-check {
  color: var(--brand-accent);
  flex: none;
}
</style>
