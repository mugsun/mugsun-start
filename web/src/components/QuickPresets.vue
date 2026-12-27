<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { form, metadata } from '@/lib/store'
import { availablePresets, applyPresetToForm, matchesPreset, type QuickPreset } from '@/lib/presets'

const { t } = useI18n()

const presets = computed(() => availablePresets(metadata.value))

function isActive(preset: QuickPreset): boolean {
  return matchesPreset(preset, form, metadata.value)
}

function selectPreset(preset: QuickPreset) {
  applyPresetToForm(preset, form, metadata.value)
}
</script>

<template>
  <section v-if="presets.length" class="presets-wrap" :aria-label="t('presets.label')">
    <div class="presets-label">{{ t('presets.label') }}</div>
    <div class="presets-grid">
      <button
        v-for="p in presets"
        :key="p.id"
        type="button"
        class="preset-btn"
        :class="{ on: isActive(p) }"
        :aria-pressed="isActive(p)"
        :data-preset-id="p.id"
        @click="selectPreset(p)"
      >
        <span class="preset-top">
          <span class="preset-title">{{ t(`presets.${p.id}.title`) }}</span>
          <span v-if="p.recommended" class="preset-rec">{{ t('presets.recommended') }}</span>
        </span>
        <span class="preset-desc">{{ t(`presets.${p.id}.desc`) }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.presets-wrap { margin-bottom: 22px; }
.presets-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
  margin-bottom: 8px;
}
.presets-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 1023px) {
  .presets-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.preset-btn {
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-default);
  background: var(--bg-page);
  color: var(--text-primary);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.preset-btn:hover { border-color: var(--border-strong); background: var(--bg-surface); }
.preset-btn.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 8.5px 11.5px;
}
.preset-btn.on:hover { border-color: var(--sel-border); background: var(--brand-tint); }
.preset-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-width: 0;
}
.preset-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.preset-rec {
  font-size: 11px;
  font-weight: 600;
  color: var(--link);
  flex: none;
}
.preset-desc {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  width: 100%;
}
</style>
