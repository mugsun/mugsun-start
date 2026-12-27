<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Select, InfoFilled } from '@element-plus/icons-vue'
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
const { t, locale } = useI18n()
const showPlannedDetail = ref(false)

function capabilityBadges(ty: ProjectTypeMeta): string[] {
  const out: string[] = []
  if (ty.sourcesRequired.includes('boot') && ty.sourcesRequired.includes('pc')) out.push(t('type.badgeBootPc'))
  else if (ty.sourcesRequired.includes('boot')) out.push(t('type.badgeBoot'))
  else if (ty.supportsStarters) out.push(t('type.badgeStarters'))
  else if (ty.sourcesRequired.includes('app')) out.push(t('type.badgeApp'))
  if (ty.supportsDatabase) out.push(t('type.badgeDb7'))
  if (ty.supportsAppAddon) out.push(t('type.badgeAppAddon'))
  return out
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
  <section class="type-section" aria-labelledby="h-type">
    <div class="section-head">
      <h2 id="h-type">{{ t('type.title') }}</h2>
    </div>

    <div v-if="loading && !types.length" class="type-grid">
      <el-skeleton v-for="i in 4" :key="i" :rows="2" animated class="sk-card" />
    </div>

    <el-radio-group v-else v-model="model" class="type-grid" :aria-label="t('type.title')">
      <el-radio
        v-for="ty in types"
        :key="ty.id"
        :value="ty.id"
        :data-project-type="ty.id"
        class="type-card"
        :class="{ on: model === ty.id }"
      >
        <div class="card-top">
          <span class="icon-wrap" aria-hidden="true">
            <el-icon :size="18"><component :is="projectTypeIcon(ty.id)" /></el-icon>
          </span>
          <span class="t">{{ loc(ty.name, locale) }}</span>
        </div>
        <span class="d">{{ loc(ty.description, locale) }}</span>
        <div class="badges">
          <span v-for="b in capabilityBadges(ty)" :key="b" class="badge">{{ b }}</span>
        </div>
        <el-icon v-if="model === ty.id" class="check" aria-hidden="true"><Select /></el-icon>
      </el-radio>
    </el-radio-group>

    <div v-if="plannedItems.length" class="planned-strip">
      <button
        type="button"
        class="planned-trigger"
        :aria-expanded="showPlannedDetail"
        @click="showPlannedDetail = !showPlannedDetail"
      >
        <el-icon :size="14" aria-hidden="true"><InfoFilled /></el-icon>
        <span class="planned-tag">{{ t('type.plannedPrefix') }}</span>
        <span class="planned-names">{{ plannedItems.map((p) => p.name).join(' · ') }}</span>
      </button>
      <div v-if="showPlannedDetail" class="planned-detail">
        <div v-for="item in plannedItems" :key="item.id" class="planned-row">
          <div class="planned-title">
            <strong>{{ item.name }}</strong>
            <code v-if="item.ext?.targetRepo">{{ item.ext.targetRepo }}</code>
          </div>
          <p class="planned-note">{{ item.ext ? loc(item.ext.notes, locale) : item.description }}</p>
          <div v-if="item.ext?.plannedCapabilities?.length" class="planned-caps">
            <span class="cap-label">{{ t('type.plannedCapabilities') }}:</span>
            <code v-for="cap in item.ext.plannedCapabilities" :key="cap" class="cap-chip">{{ cap }}</code>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.type-section { margin-bottom: 24px; }
.section-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 12px; }
.section-head h2 { font-size: 18px; font-weight: 600; margin: 0; }
.type-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; width: 100%; }
@media (max-width: 1023px) { .type-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 639px) { .type-grid { grid-template-columns: minmax(0, 1fr); } }
.sk-card { padding: 16px; border-radius: 12px; background: var(--card-bg); }
.type-card.el-radio {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  height: auto;
  margin: 0;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  background: var(--card-bg);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.15s, background-color 0.15s;
}
.type-card.el-radio:hover { border-color: var(--el-border-color-darker); }
.type-card.on { border: 1.5px solid var(--sel-border); background: var(--brand-tint); padding: 13.5px 15.5px; }
.type-card.on:hover { border-color: var(--sel-border); }
.type-card :deep(.el-radio__input) { position: absolute; opacity: 0; pointer-events: none; }
.type-card :deep(.el-radio__label) { padding: 0; min-width: 0; width: 100%; white-space: normal; display: flex; flex-direction: column; gap: 8px; }
.type-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.card-top { display: flex; align-items: center; gap: 8px; padding-right: 22px; }
.icon-wrap {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--link);
  flex: none;
}
.t { font-size: 15px; font-weight: 600; color: var(--el-text-color-primary); line-height: 1.35; }
.d { font-size: 13px; color: var(--el-text-color-secondary); line-height: 1.55; font-weight: 400; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
.badge {
  font-size: 11px;
  line-height: 18px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
}
.type-card.on .badge { border-color: var(--el-color-primary-light-5); color: var(--link); }
.check { position: absolute; top: 12px; right: 12px; color: var(--link); font-size: 18px; }
.planned-strip { margin-top: 10px; }
.planned-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px dashed var(--el-border-color);
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
  font-family: inherit;
}
.planned-trigger:hover { color: var(--el-text-color-primary); border-color: var(--el-border-color-darker); }
.planned-tag { font-weight: 600; color: var(--link); }
.planned-detail {
  margin-top: 8px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  font-size: 13px;
}
.planned-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.planned-title code { font-family: var(--mono); font-size: 12px; color: var(--el-text-color-secondary); }
.planned-note { margin: 0 0 8px; color: var(--el-text-color-secondary); line-height: 1.5; }
.planned-caps { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.cap-label { font-size: 12px; color: var(--el-text-color-secondary); }
.cap-chip {
  font-family: var(--mono);
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-regular);
}
</style>
