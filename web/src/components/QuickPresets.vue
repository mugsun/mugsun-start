<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { form, metadata } from '@/lib/store'
import { availablePresets, applyPresetToForm, matchesPreset, type QuickPreset } from '@/lib/presets'
import { trackEvent } from '@/lib/analytics'

const { t } = useI18n()

const presets = computed(() => availablePresets(metadata.value))

function isActive(preset: QuickPreset): boolean {
  return matchesPreset(preset, form, metadata.value)
}

function selectPreset(preset: QuickPreset) {
  applyPresetToForm(preset, form, metadata.value)
  trackEvent('preset_select', { preset: preset.id })
}
</script>

<template>
  <nav v-if="presets.length" class="preset-bar" :aria-label="t('header.presetPrefix')" data-testid="preset-bar">
    <span class="preset-kicker">{{ t('header.presetPrefix') }}</span>
    <template v-for="(p, idx) in presets" :key="p.id">
      <span v-if="idx > 0" class="preset-slash" aria-hidden="true">/</span>
      <button
        type="button"
        class="preset-link"
        :class="{ active: isActive(p) }"
        :aria-pressed="isActive(p)"
        :data-preset-id="p.id"
        @click="selectPreset(p)"
      >
        {{ t(`presets.${p.id}.title`) }}
      </button>
    </template>
  </nav>
</template>

<style scoped>
.preset-bar {
  margin-top: 14px;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: 13px;
}

.preset-kicker {
  font-size: 12px;
  font-weight: 500;
  color: var(--faint);
  letter-spacing: 0.04em;
  margin-right: 4px;
}

.preset-link {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0 0 5px;
  border-bottom: 2px solid transparent;
  color: var(--mute);
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 400;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s, border-color 0.14s;
}

.preset-link:hover:not(.active) {
  color: var(--ink);
}

.preset-link.active {
  color: var(--ink);
  font-weight: 600;
  border-bottom-color: var(--sun-pale);
}

.preset-slash {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--line-2);
  user-select: none;
}
</style>
