<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { onClickOutside, useEventListener } from '@vueuse/core'
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import type { FutureExtensionMeta, ProjectTypeMeta } from '@/api'
import { metadata } from '@/lib/store'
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
  if (e.key === 'Escape' && showPlannedDetail.value) {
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

const platformMeta = computed(() => {
  const p = metadata.value?.platform
  if (!p) return ''
  return `v${p.mugsunCoreVersion} · JDK ${p.javaVersion}`
})

const segCols = computed(() => Math.min(Math.max(props.types.length, 1), 5))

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
  <section class="rail-group" aria-labelledby="h-type">
    <div class="group-head">
      <h2 id="h-type" class="group-title">{{ t('type.sectionTitle') }}</h2>
      <span v-if="platformMeta" class="group-meta">{{ platformMeta }}</span>
    </div>

    <div v-if="loading && !types.length" class="seg-skeleton">
      <el-skeleton :rows="1" animated />
    </div>

    <el-radio-group
      v-else
      v-model="model"
      class="segmented"
      :style="{ '--seg-cols': segCols }"
      :aria-label="t('type.sectionTitle')"
    >
      <el-radio
        v-for="ty in types"
        :key="ty.id"
        :value="ty.id"
        :data-project-type="ty.id"
        class="seg-item"
        :class="{ active: model === ty.id }"
      >
        {{ displayTitle(ty) }}
      </el-radio>
    </el-radio-group>

    <div class="caption-row">
      <p v-if="activeType" class="rail-caption">{{ displayDesc(activeType) }}</p>
      <button
        v-if="plannedItems.length"
        ref="plannedTriggerRef"
        type="button"
        class="planned-strip"
        data-testid="toggle-planned"
        :aria-expanded="showPlannedDetail"
        @click="showPlannedDetail = !showPlannedDetail"
      >
        <span>{{ t('type.plannedBadge') }}</span>
        <el-icon :size="12" aria-hidden="true">
          <ArrowUp v-if="showPlannedDetail" />
          <ArrowDown v-else />
        </el-icon>
      </button>
    </div>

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
.rail-group {
  min-width: 0;
}

.group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.group-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.02em;
}

.group-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.segmented {
  display: grid;
  grid-template-columns: repeat(var(--seg-cols, 4), minmax(0, 1fr));
  padding: 3px;
  border-radius: 7px;
  background: var(--bg-muted);
  gap: 2px;
  width: 100%;
}

.seg-item.el-radio {
  position: relative;
  width: 100%;
  height: 30px;
  margin: 0;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  transition: background-color 0.14s, color 0.14s, border-color 0.14s;
}

.seg-item.el-radio:hover:not(.active) {
  color: var(--text-1);
}

.seg-item.active {
  background: var(--bg);
  border-color: var(--border);
}

.seg-item :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.seg-item :deep(.el-radio__label) {
  padding: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
}

.seg-item.active :deep(.el-radio__label) {
  color: var(--text-1);
  font-weight: 600;
}

.seg-item:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}

.caption-row {
  margin-top: 7px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rail-caption {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
}

.planned-strip {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--sans);
  font-size: 12px;
  color: var(--text-3);
  cursor: pointer;
  transition: color 0.14s;
}

.planned-strip:hover {
  color: var(--text-1);
}

.planned-detail {
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  font-size: 12px;
}

.planned-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 4px;
  color: var(--text-1);
}

.planned-title code {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
}

.planned-note {
  margin: 0 0 6px;
  color: var(--text-2);
  line-height: 1.5;
}

.planned-caps {
  margin: 0;
  color: var(--text-3);
  line-height: 1.5;
}

.planned-caps code {
  font-family: var(--mono);
  color: var(--text-2);
}
</style>
