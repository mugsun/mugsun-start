<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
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
  <section class="spec-sec" :class="{ 'is-dimmed': dimmed }" aria-labelledby="h-db">
    <div class="sec-head">
      <span class="sec-label">
        <span class="sec-num" aria-hidden="true">03</span>
        <h2 id="h-db" class="sec-title">{{ t('db.label') }}</h2>
      </span>
      <span class="sec-meta">
        {{ dimmed ? t('db.metaNeedsStarter') : t('db.metaSeven', { n: databases.length }) }}
      </span>
    </div>

    <p v-if="dimmed" class="dim-note" data-testid="db-dim-note">{{ t('db.dimNote') }}</p>

    <!-- 语法 2：无框发丝线行列表，选中态仅 2px 左侧日出琥珀竖线 + 墨色加粗，零背景色盒 -->
    <el-radio-group v-model="model" class="rule-list" :aria-label="t('db.label')">
      <el-radio
        v-for="db in primaryDbs"
        :key="db.id"
        :value="db.id"
        :data-db-id="db.id"
        class="db-row"
        :class="{ active: model === db.id }"
      >
        <span class="db-name">{{ dbName(db) }}</span>
        <span class="db-note">{{ dbShortDesc(db) }}</span>
      </el-radio>

      <template v-if="showMore && secondaryDbs.length">
        <el-radio
          v-for="db in secondaryDbs"
          :key="db.id"
          :value="db.id"
          :data-db-id="db.id"
          class="db-row secondary"
          :class="{ active: model === db.id }"
          data-secondary-db="true"
        >
          <span class="db-name">{{ dbName(db) }}</span>
          <span class="db-note">{{ dbShortDesc(db) }}</span>
        </el-radio>
      </template>
    </el-radio-group>

    <div v-if="secondaryDbs.length" class="db-more">
      <span v-if="!showMore" class="db-more-preview" :title="secondaryPreviewNames">{{ secondaryPreviewNames }}</span>
      <span v-else class="db-more-preview" />
      <button
        type="button"
        class="inline-trigger"
        data-testid="toggle-more-dbs"
        :aria-expanded="showMore"
        @click="showMore = !showMore"
      >
        <span>{{ showMore ? t('db.moreCollapse') : t('db.moreToggle', { n: secondaryDbs.length }) }}</span>
        <span aria-hidden="true">{{ showMore ? '▾' : '▸' }}</span>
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
          {{ t('studio.copyCmd') }}
        </button>
      </div>
      <div class="hint-code-wrap">
        <code>{{ loc(selectedDb.initCommandHint, locale) }}</code>
      </div>
    </div>
  </section>
</template>

<style scoped>
.spec-sec {
  min-width: 0;
}
.spec-sec.is-dimmed .sec-num {
  color: var(--faint);
}
.spec-sec.is-dimmed .db-row.el-radio {
  border-bottom-color: color-mix(in srgb, var(--line) 60%, transparent);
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

.sec-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.dim-note {
  margin: -4px 0 10px;
  font-size: 12px;
  color: var(--faint);
  line-height: 1.45;
}

.rule-list {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  border-top: 1px solid var(--line);
}

.db-row.el-radio {
  position: relative;
  width: 100%;
  height: auto;
  margin: 0;
  padding: 13px 0 13px 16px;
  border-bottom: 1px solid var(--line);
  background: transparent;
  display: flex;
  align-items: baseline;
  white-space: normal;
}

.db-row.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 8px;
  bottom: 8px;
  width: 2px;
  background: var(--accent-rule);
}

.db-row :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.db-row :deep(.el-radio__label) {
  padding: 0;
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.db-row:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}

.db-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--mute);
  white-space: nowrap;
  transition: color 0.14s;
}

.db-row:hover .db-name {
  color: var(--ink);
}

.db-row.active .db-name {
  color: var(--ink);
  font-weight: 600;
}

.db-note {
  font-size: 12px;
  color: var(--faint);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.db-row.active .db-note {
  color: var(--sun-pale);
  font-weight: 500;
}

.db-more {
  margin-top: 12px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: var(--faint);
}

.db-more-preview {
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

.detail-hint {
  margin-top: 12px;
  padding: 10px 12px;
  border-left: 2px solid var(--sun);
  background: var(--well);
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
  color: var(--sun-pale);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  padding: 0;
}

.copy-mini:hover {
  text-decoration: underline;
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
  color: var(--ink);
}
</style>
