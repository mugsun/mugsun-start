<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { onClickOutside, useEventListener } from '@vueuse/core'
import type { FutureExtensionMeta, ProjectTypeMeta } from '@/api'
import { loc } from '@/lib/l10n'

const props = defineProps<{
  types: ProjectTypeMeta[]
  plannedTypes: ProjectTypeMeta[]
  futureExtensions: Record<string, FutureExtensionMeta>
  loading: boolean
}>()

const model = defineModel<string>({ required: true })
const { t, te, locale } = useI18n()
const showPlannedDetail = ref(false)
const plannedTriggerRef = ref<HTMLButtonElement | null>(null)
const plannedDetailRef = ref<HTMLElement | null>(null)

onClickOutside(
  plannedDetailRef,
  () => {
    showPlannedDetail.value = false
  },
  { ignore: [plannedTriggerRef] }
)

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape' && showPlannedDetail.value && !document.querySelector('[data-testid="inspector-modal"]')) {
    showPlannedDetail.value = false
    plannedTriggerRef.value?.focus()
  }
})

function displayTitle(ty: ProjectTypeMeta): string {
  const key = `type.copy.${ty.id}.title`
  return te(key) ? t(key) : loc(ty.name, locale.value)
}

function displayDesc(ty: ProjectTypeMeta): string {
  const key = `type.copy.${ty.id}.desc`
  return te(key) ? t(key) : loc(ty.description, locale.value)
}

const activeType = computed(() => props.types.find((ty) => ty.id === model.value) ?? props.types[0] ?? null)

const plannedItems = computed(() =>
  props.plannedTypes.map((pt) => ({
    id: pt.id,
    name: pt.id === 'cloud' ? t('type.plannedTitle') : loc(pt.name, locale.value),
    note: pt.id === 'cloud' ? t('type.plannedNote') : loc(pt.description, locale.value),
    ext: props.futureExtensions[pt.id]
  }))
)
</script>

<template>
  <section class="spec-sec" aria-labelledby="h-type">
    <div class="sec-head">
      <span class="sec-label">
        <span class="sec-num" aria-hidden="true">01</span>
        <h2 id="h-type" class="sec-title">{{ t('type.sectionTitle') }}</h2>
      </span>
      <button
        v-if="plannedItems.length"
        ref="plannedTriggerRef"
        type="button"
        class="sec-meta-btn"
        data-testid="toggle-planned"
        :aria-expanded="showPlannedDetail"
        @click="showPlannedDetail = !showPlannedDetail"
      >
        {{ t('type.plannedBadge') }}
      </button>
    </div>

    <div v-if="loading && !types.length" class="seg-skeleton">
      <el-skeleton :rows="1" animated />
    </div>

    <el-radio-group
      v-else
      v-model="model"
      class="type-tabs"
      :aria-label="t('type.sectionTitle')"
    >
      <el-radio
        v-for="ty in types"
        :key="ty.id"
        :value="ty.id"
        :data-project-type="ty.id"
        class="type-tab"
        :class="{ active: model === ty.id }"
      >
        {{ displayTitle(ty) }}
      </el-radio>
    </el-radio-group>

    <p v-if="activeType" class="type-desc">{{ displayDesc(activeType) }}</p>

    <div
      v-if="showPlannedDetail && plannedItems.length"
      ref="plannedDetailRef"
      class="planned-detail"
      data-testid="planned-detail"
    >
      <div v-for="item in plannedItems" :key="item.id" class="planned-row">
        <div class="planned-title">
          <strong>{{ item.name }}</strong>
          <code v-if="item.ext?.targetRepo">{{ item.ext.targetRepo }}</code>
        </div>
        <p class="planned-note">{{ item.note }}</p>
        <p v-if="item.ext?.plannedCapabilities?.length" class="planned-caps">
          <span>{{ t('type.plannedCapabilitiesLabel') }}</span>
          <code>{{ item.ext.plannedCapabilities.join(' · ') }}</code>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.spec-sec {
  min-width: 0;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.sec-label {
  display: inline-flex;
  align-items: baseline;
  gap: 9px;
}

.sec-num {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--sun-pale);
  font-variant-numeric: tabular-nums;
}

.sec-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.02em;
}

.sec-meta-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  color: var(--faint);
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s;
}

.sec-meta-btn:hover {
  color: var(--ink);
}

.type-tabs {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 28px;
  border-bottom: 1px solid var(--line);
  width: 100%;
}

.type-tab.el-radio {
  position: relative;
  height: auto;
  margin: 0;
  padding: 0 0 10px;
  white-space: nowrap;
  border: 0;
  background: transparent;
}

.type-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--accent-rule);
}

.type-tab :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.type-tab :deep(.el-radio__label) {
  padding: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--mute);
  line-height: 1.4;
  transition: color 0.14s;
}

.type-tab:hover :deep(.el-radio__label) {
  color: var(--ink);
}

.type-tab.active :deep(.el-radio__label) {
  color: var(--ink);
  font-weight: 600;
}

.type-tab:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.type-desc {
  margin: 11px 0 0;
  font-size: 13px;
  color: var(--mute);
  line-height: 1.5;
}

.planned-detail {
  margin-top: 12px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-left: 2px solid var(--accent-rule);
  background: var(--well);
  font-size: 12px;
}

.planned-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 4px;
  color: var(--ink);
}

.planned-title code {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
}

.planned-note {
  margin: 0 0 6px;
  color: var(--mute);
  line-height: 1.5;
}

.planned-caps {
  margin: 0;
  color: var(--faint);
  line-height: 1.5;
}

.planned-caps code {
  font-family: var(--mono);
  color: var(--mute);
}

@media (max-width: 639px) {
  .type-tabs {
    gap: 6px 20px;
  }
}
</style>
