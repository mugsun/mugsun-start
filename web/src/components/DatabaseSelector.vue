<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowUp, DocumentCopy } from '@element-plus/icons-vue'
import type { DatabaseMeta } from '@/api'
import { loc } from '@/lib/l10n'

const props = withDefaults(defineProps<{ databases: DatabaseMeta[]; dimmed?: boolean }>(), { dimmed: false })
const model = defineModel<string>({ required: true })
const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const PRIMARY_ORDER = ['postgresql', 'mysql', 'dameng']

const primaryDbs = computed<DatabaseMeta[]>(() => {
  const byId = new Map(props.databases.map((d) => [d.id, d]))
  const picked: DatabaseMeta[] = []
  for (const id of PRIMARY_ORDER) {
    const hit = byId.get(id)
    if (hit) picked.push(hit)
  }
  if (picked.length < 3) {
    for (const d of props.databases) {
      if (picked.length >= 3) break
      if (!picked.some((p) => p.id === d.id)) picked.push(d)
    }
  }
  return picked
})

const secondaryDbs = computed<DatabaseMeta[]>(() => {
  const primaryIds = new Set(primaryDbs.value.map((d) => d.id))
  return props.databases.filter((d) => !primaryIds.has(d.id))
})

const isSecondarySelected = (id: string) => secondaryDbs.value.some((d) => d.id === id)
const showMore = ref(isSecondarySelected(model.value))

watch(
  [model, secondaryDbs],
  ([val], oldPair) => {
    const prevVal = oldPair?.[0]
    if (isSecondarySelected(val)) {
      showMore.value = true
    } else if (prevVal !== undefined && prevVal !== val) {
      // 切回主推数据库（含点击预设切换回 PG / MySQL / 达梦）时自动收起次级数据库区
      showMore.value = false
    }
  },
  { immediate: true }
)

const selectedDb = computed(() => props.databases.find((d) => d.id === model.value) ?? props.databases[0] ?? null)

function dbName(db: DatabaseMeta): string {
  const key = `db.names.${db.id}`
  return te(key) ? t(key) : loc(db.name, locale.value)
}

function dbShortDesc(db: DatabaseMeta): string {
  const key = `db.shortDesc.${db.id}`
  return te(key) ? t(key) : `:${db.defaultPort}`
}

const secondaryPreviewNames = computed(() => secondaryDbs.value.map((d) => dbName(d)).join(' · '))

async function copyInitHint(text: string) {
  await copy(text)
  ElMessage.success(t('studio.copied'))
}
</script>

<template>
  <section class="rail-group" :class="{ 'is-dimmed': dimmed }" aria-labelledby="h-db">
    <div class="group-head">
      <h2 id="h-db" class="group-title">{{ t('db.label') }}</h2>
      <span class="group-meta">
        {{ dimmed ? t('db.metaNeedsStarter') : t('db.metaSeven', { n: databases.length }) }}
      </span>
    </div>

    <p v-if="dimmed" class="dim-note" data-testid="db-dim-note">{{ t('db.dimNote') }}</p>

    <el-radio-group v-model="model" class="db-group" :aria-label="t('db.label')">
      <div class="db-grid primary-grid">
        <el-radio
          v-for="db in primaryDbs"
          :key="db.id"
          :value="db.id"
          :data-db-id="db.id"
          class="db-opt"
          :class="{ active: model === db.id }"
        >
          <span class="db-opt-name">
            <span class="db-name-text">{{ dbName(db) }}</span>
            <span v-if="model === db.id" class="active-dot" aria-hidden="true" />
          </span>
          <span class="db-opt-sub">{{ dbShortDesc(db) }}</span>
        </el-radio>
      </div>

      <!-- 展开的其余 4 种方言，紧贴主网格下方；切换按钮严格位于网格下方 -->
      <div v-if="showMore && secondaryDbs.length" class="db-grid secondary-grid" data-testid="more-dbs-grid">
        <el-radio
          v-for="db in secondaryDbs"
          :key="db.id"
          :value="db.id"
          :data-db-id="db.id"
          class="db-opt"
          :class="{ active: model === db.id }"
        >
          <span class="db-opt-name">
            <span class="db-name-text">{{ dbName(db) }}</span>
            <span v-if="model === db.id" class="active-dot" aria-hidden="true" />
          </span>
          <span class="db-opt-sub">{{ dbShortDesc(db) }}</span>
        </el-radio>
      </div>
    </el-radio-group>

    <div v-if="secondaryDbs.length" class="db-more-bar">
      <span v-if="!showMore" class="db-more-preview" :title="secondaryPreviewNames">{{ secondaryPreviewNames }}</span>
      <span v-else class="db-more-preview" />
      <button
        type="button"
        class="more-toggle"
        data-testid="toggle-more-dbs"
        :aria-expanded="showMore"
        @click="showMore = !showMore"
      >
        <span>{{ showMore ? t('db.moreCollapse') : t('db.moreToggle', { n: secondaryDbs.length }) }}</span>
        <el-icon :size="12" aria-hidden="true">
          <ArrowUp v-if="showMore" />
          <ArrowDown v-else />
        </el-icon>
      </button>
    </div>

    <!-- openGauss / 金仓首次手工建表命令提示 -->
    <div v-if="!dimmed && selectedDb?.initScriptRequired && selectedDb.initCommandHint" class="detail-hint" role="note">
      <div class="hint-head">
        <strong>{{ t('db.initHintLabel') }}</strong>
        <button
          type="button"
          class="copy-mini"
          :aria-label="t('studio.copyCmd')"
          @click="copyInitHint(loc(selectedDb.initCommandHint, locale))"
        >
          <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
          <span>{{ t('studio.copyCmd') }}</span>
        </button>
      </div>
      <div class="hint-code-wrap">
        <code>{{ loc(selectedDb.initCommandHint, locale) }}</code>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rail-group {
  min-width: 0;
  transition: opacity 0.16s;
}

.rail-group.is-dimmed {
  opacity: 0.65;
}

.rail-group.is-dimmed:hover,
.rail-group.is-dimmed:focus-within {
  opacity: 1;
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

.dim-note {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
}

.db-group {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: 100%;
}

.db-grid {
  display: grid;
  gap: 8px;
  width: 100%;
}

.primary-grid {
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr) minmax(0, 1.00fr);
  gap: 6px;
}

.secondary-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.db-opt.el-radio {
  position: relative;
  width: 100%;
  height: auto;
  margin: 0;
  padding: 8px 7px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.14s, box-shadow 0.14s;
}

.db-opt.el-radio:hover:not(.active) {
  border-color: var(--border-hover);
}

.db-opt.active {
  border-color: var(--brand-accent);
  box-shadow: inset 0 0 0 0.5px var(--brand-accent);
}

.db-opt :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.db-opt :deep(.el-radio__label) {
  padding: 0;
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  white-space: normal;
}

.db-opt:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.db-opt-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  line-height: 1.35;
}

.db-opt.active .db-opt-name {
  color: var(--text-1);
  font-weight: 600;
}

.db-name-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.active-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-accent);
  flex: none;
}

.db-opt-sub {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.db-more-bar {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
}

.db-more-preview {
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.more-toggle {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.more-toggle:hover {
  color: var(--text-1);
}

.detail-hint {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  color: var(--warn-text);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hint-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.copy-mini {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--warn-text);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  padding: 1px 4px;
  border-radius: 4px;
}

.copy-mini:hover {
  background: rgba(133, 77, 14, 0.1);
}

.hint-code-wrap {
  overflow-x: auto;
  scrollbar-width: thin;
}

.detail-hint code {
  font-family: var(--mono);
  font-size: 12px;
  white-space: pre;
  line-height: 1.5;
}
</style>
