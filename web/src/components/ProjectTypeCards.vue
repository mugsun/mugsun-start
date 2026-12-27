<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Select, ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import type { FutureExtensionMeta, ProjectTypeMeta } from '@/api'
import { loc } from '@/lib/l10n'
import { projectTypeIcon } from './moduleIcons'

const props = defineProps<{
  types: ProjectTypeMeta[]
  plannedTypes: ProjectTypeMeta[]
  futureExtensions: Record<string, FutureExtensionMeta>
  loading: boolean
}>()

const model = defineModel<string>({ required: true })
const { t, te, locale } = useI18n()
const showPlannedDetail = ref(false)

function displayTitle(ty: ProjectTypeMeta): string {
  const key = `type.copy.${ty.id}.title`
  return te(key) ? t(key) : loc(ty.name, locale.value)
}

function displayDesc(ty: ProjectTypeMeta): string {
  const key = `type.copy.${ty.id}.desc`
  return te(key) ? t(key) : loc(ty.description, locale.value)
}

const plannedItems = computed(() =>
  props.plannedTypes.map((pt) => ({
    id: pt.id,
    name: loc(pt.name, locale.value),
    description: loc(pt.description, locale.value),
    ext: props.futureExtensions[pt.id]
  }))
)
</script>

<template>
  <section class="step-block" aria-labelledby="h-type">
    <div class="step-head">
      <span class="step-num" aria-hidden="true">1</span>
      <h2 id="h-type">{{ t('step.s1') }}</h2>
    </div>

    <div v-if="loading && !types.length" class="type-grid">
      <el-skeleton v-for="i in 4" :key="i" :rows="2" animated class="sk-card" />
    </div>

    <el-radio-group v-else v-model="model" class="type-grid" :aria-label="t('step.s1')">
      <el-radio
        v-for="ty in types"
        :key="ty.id"
        :value="ty.id"
        :data-project-type="ty.id"
        class="type-card"
        :class="{ on: model === ty.id }"
      >
        <div class="card-top">
          <el-icon class="type-ico" :size="16" aria-hidden="true"><component :is="projectTypeIcon(ty.id)" /></el-icon>
          <span class="t">{{ displayTitle(ty) }}</span>
          <el-icon v-if="model === ty.id" class="check" aria-hidden="true"><Select /></el-icon>
        </div>
        <span class="d">{{ displayDesc(ty) }}</span>
      </el-radio>
    </el-radio-group>

    <div v-if="plannedItems.length" class="planned-strip">
      <div class="planned-bar">
        <span class="planned-text">{{ t('type.plannedStrip') }}</span>
        <button
          type="button"
          class="planned-toggle"
          :aria-expanded="showPlannedDetail"
          @click="showPlannedDetail = !showPlannedDetail"
        >
          <span>{{ showPlannedDetail ? t('type.plannedCollapse') : t('type.plannedToggle') }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowUp v-if="showPlannedDetail" />
            <ArrowDown v-else />
          </el-icon>
        </button>
      </div>
      <div v-if="showPlannedDetail" class="planned-detail">
        <div v-for="item in plannedItems" :key="item.id" class="planned-row">
          <div class="planned-title">
            <strong>{{ item.name }}</strong>
            <code v-if="item.ext?.targetRepo">{{ item.ext.targetRepo }}</code>
          </div>
          <p class="planned-note">{{ item.ext ? loc(item.ext.notes, locale) : item.description }}</p>
          <p v-if="item.ext?.plannedCapabilities?.length" class="planned-caps">
            <span class="cap-label">{{ t('type.plannedCapabilities') }}：</span>
            <code>{{ item.ext.plannedCapabilities.join(' · ') }}</code>
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.step-block { min-width: 0; }
.step-head { display: flex; align-items: center; gap: 9px; margin-bottom: 12px; }
.step-num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bg-subtle);
  border: 1px solid var(--border-default);
  color: var(--text-regular);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.step-head h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-primary); line-height: 1.4; }
.type-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%; }
@media (max-width: 639px) { .type-grid { grid-template-columns: minmax(0, 1fr); } }
.sk-card { padding: 14px; border-radius: 8px; background: var(--bg-surface); }
.type-card.el-radio {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  height: auto;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-page);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.15s, background-color 0.15s;
}
.type-card.el-radio:hover { border-color: var(--border-strong); }
.type-card.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 11.5px 13.5px;
}
.type-card.on:hover { border-color: var(--sel-border); }
.type-card :deep(.el-radio__input) { position: absolute; opacity: 0; pointer-events: none; }
.type-card :deep(.el-radio__label) {
  padding: 0;
  min-width: 0;
  width: 100%;
  white-space: normal;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.type-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.card-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.type-ico { color: var(--text-secondary); flex: none; }
.type-card.on .type-ico { color: var(--link); }
.t { font-size: 14px; font-weight: 600; color: var(--text-primary); line-height: 1.35; flex: 1; min-width: 0; }
.check { color: var(--link); font-size: 15px; flex: none; }
.d { font-size: 12.5px; color: var(--text-secondary); line-height: 1.45; font-weight: 400; }

.planned-strip { margin-top: 10px; }
.planned-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--text-muted); }
.planned-toggle {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: inherit;
  font-size: 12px;
  color: var(--link);
  cursor: pointer;
}
.planned-toggle:hover { text-decoration: underline; }
.planned-detail {
  margin-top: 8px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 12.5px;
}
.planned-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; color: var(--text-primary); }
.planned-title code { font-family: var(--mono); font-size: 11.5px; color: var(--text-secondary); }
.planned-note { margin: 0 0 6px; color: var(--text-secondary); line-height: 1.5; }
.planned-caps { margin: 0; font-size: 12px; color: var(--text-secondary); }
.planned-caps code { font-family: var(--mono); font-size: 11.5px; color: var(--text-regular); }
</style>
