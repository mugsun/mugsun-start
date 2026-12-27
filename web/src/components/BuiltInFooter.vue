<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { onClickOutside, useEventListener } from '@vueuse/core'
import {
  alwaysOnModules,
  currentTypeMeta,
  effectiveInfraServices,
  infraServicesMeta
} from '@/lib/store'
import { loc } from '@/lib/l10n'

const { t, locale } = useI18n()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)

onClickOutside(rootRef, () => {
  open.value = false
})

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape' && open.value && !document.querySelector('[data-testid="inspector-modal"]')) {
    open.value = false
    triggerRef.value?.focus()
  }
})

const showBuiltIn = computed(() => Boolean(currentTypeMeta.value?.supportsModules && alwaysOnModules.value.length))

function builtInTag(id: string): { label: string; kind: 'ready' | 'external' | 'optional' } {
  if (id === 'core-open') return { label: t('modules.builtInTags.external'), kind: 'external' }
  if (id === 'core-ops') return { label: t('modules.builtInTags.optional'), kind: 'optional' }
  return { label: t('modules.builtInTags.ready'), kind: 'ready' }
}

const enabledContainerNames = computed(() => {
  const active = new Set(effectiveInfraServices.value)
  if (active.size === 0) return ''
  return infraServicesMeta.value
    .filter((s) => active.has(s.id))
    .map((s) => s.badge)
    .join('、')
})
</script>

<template>
  <div v-if="showBuiltIn" ref="rootRef" class="builtin-wrap">
    <div class="builtin-line">
      <span class="builtin-summary">{{ t('modules.builtInSummary', { n: alwaysOnModules.length }) }}</span>
      <button
        ref="triggerRef"
        type="button"
        class="inline-trigger"
        data-testid="toggle-always-on"
        :aria-expanded="open"
        aria-controls="always-on-detail"
        @click="open = !open"
      >
        <span>{{ open ? t('modules.builtInCollapse') : t('modules.builtInDetail') }}</span>
        <span aria-hidden="true">{{ open ? '▾' : '▸' }}</span>
      </button>
    </div>

    <div v-if="open" id="always-on-detail" class="builtin-panel" data-testid="always-on-detail">
      <ul class="builtin-list">
        <li v-for="d in alwaysOnModules" :key="d.id" class="builtin-item">
          <div class="bi-head">
            <span class="bi-title">{{ loc(d.name, locale) }}</span>
            <span class="bi-tag" :class="`is-${builtInTag(d.id).kind}`" :data-builtin-tag="d.id">
              {{ builtInTag(d.id).label }}
            </span>
          </div>
          <div class="bi-desc">{{ loc(d.description, locale) }}</div>
          <div
            v-if="d.id === 'core-ops' && enabledContainerNames"
            class="bi-enabled"
            data-testid="builtin-enabled-infra"
          >
            {{ t('modules.enabledContainers', { names: enabledContainerNames }) }}
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.builtin-wrap {
  margin-top: -12px;
}

.builtin-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: var(--faint);
}

.builtin-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inline-trigger {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: color 0.14s;
}

.inline-trigger:hover {
  color: var(--sun-pale);
}

.builtin-panel {
  margin-top: 12px;
  padding: 12px 14px;
  background: var(--well);
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.builtin-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.builtin-item {
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
}

.builtin-item:first-child {
  padding-top: 0;
}

.builtin-item:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.bi-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.bi-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.35;
}

.bi-tag {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  white-space: nowrap;
}

.bi-tag.is-ready {
  color: var(--ok-text);
}

.bi-desc {
  font-size: 12px;
  color: var(--mute);
  line-height: 1.45;
  margin-top: 2px;
}

.bi-enabled {
  margin-top: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--sun-pale);
}
</style>
