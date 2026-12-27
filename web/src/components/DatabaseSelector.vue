<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { Select, ArrowDown, ArrowUp, DocumentCopy } from '@element-plus/icons-vue'
import type { DatabaseMeta } from '@/api'
import { loc } from '@/lib/l10n'

const props = defineProps<{ databases: DatabaseMeta[] }>()
const model = defineModel<string>({ required: true })
const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const PRIMARY_ORDER = ['postgresql', 'mysql']

const primaryDbs = computed<DatabaseMeta[]>(() => {
  const byId = new Map(props.databases.map((d) => [d.id, d]))
  const picked: DatabaseMeta[] = []
  for (const id of PRIMARY_ORDER) {
    const hit = byId.get(id)
    if (hit) picked.push(hit)
  }
  if (picked.length < 2) {
    for (const d of props.databases) {
      if (picked.length >= 2) break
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
  ([val]) => {
    if (isSecondarySelected(val)) showMore.value = true
  },
  { immediate: true }
)

const selectedDb = computed(() => props.databases.find((d) => d.id === model.value) ?? props.databases[0] ?? null)

function dbName(db: DatabaseMeta): string {
  const key = `db.names.${db.id}`
  return te(key) ? t(key) : loc(db.name, locale.value)
}

function dbDesc(db: DatabaseMeta): string {
  const key = `db.desc.${db.id}`
  return te(key) ? t(key) : db.initScriptRequired ? loc(db.warnings, locale.value) : `:${db.defaultPort}`
}

async function copyInitHint(text: string) {
  await copy(text)
  ElMessage.success(t('drawer.copied'))
}
</script>

<template>
  <div class="db-selector">
    <div class="db-label">{{ t('db.label') }}</div>

    <el-radio-group v-model="model" class="db-group" :aria-label="t('db.label')">
      <div class="db-grid">
        <el-radio
          v-for="db in primaryDbs"
          :key="db.id"
          :value="db.id"
          :data-db-id="db.id"
          class="db-card"
          :class="{ on: model === db.id }"
        >
          <div class="db-head">
            <span class="db-title-group">
              <span class="db-name">{{ dbName(db) }}</span>
              <span v-if="db.default" class="db-rec">{{ t('db.recommended') }}</span>
            </span>
            <el-icon v-if="model === db.id" class="check" aria-hidden="true"><Select /></el-icon>
          </div>
          <span class="db-desc">{{ dbDesc(db) }}</span>
        </el-radio>
      </div>

      <div v-if="secondaryDbs.length" class="more-wrap">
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

        <div v-if="showMore" class="db-grid secondary-grid" data-testid="more-dbs-grid">
          <el-radio
            v-for="db in secondaryDbs"
            :key="db.id"
            :value="db.id"
            :data-db-id="db.id"
            class="db-card compact"
            :class="{ on: model === db.id }"
          >
            <div class="db-head">
              <span class="db-name">{{ dbName(db) }}</span>
              <el-icon v-if="model === db.id" class="check" aria-hidden="true"><Select /></el-icon>
            </div>
            <span class="db-desc">{{ dbDesc(db) }}</span>
          </el-radio>
        </div>
      </div>
    </el-radio-group>

    <!-- 仅在所选数据库需要手工建表（openGauss / 金仓）时展示精简建表命令 -->
    <div v-if="selectedDb?.initScriptRequired && selectedDb.initCommandHint" class="detail-hint" role="note">
      <div class="hint-head">
        <strong>{{ t('db.initHintLabel') }}</strong>
        <button
          type="button"
          class="copy-mini"
          :aria-label="t('drawer.copy')"
          @click="copyInitHint(loc(selectedDb.initCommandHint, locale))"
        >
          <el-icon :size="13" aria-hidden="true"><DocumentCopy /></el-icon>
          <span>{{ t('drawer.copy') }}</span>
        </button>
      </div>
      <code>{{ loc(selectedDb.initCommandHint, locale) }}</code>
    </div>
  </div>
</template>

<style scoped>
.db-selector { margin-top: 18px; }
.db-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}
.db-group { display: flex; flex-direction: column; align-items: stretch; gap: 10px; width: 100%; }
.db-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%; }
@media (max-width: 520px) { .db-grid { grid-template-columns: minmax(0, 1fr); } }
.db-card.el-radio {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  height: auto;
  margin: 0;
  padding: 11px 13px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-page);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.15s, background-color 0.15s;
}
.db-card.compact.el-radio { padding: 9px 12px; }
.db-card.el-radio:hover { border-color: var(--border-strong); }
.db-card.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 10.5px 12.5px;
}
.db-card.compact.on { padding: 8.5px 11.5px; }
.db-card.on:hover { border-color: var(--sel-border); }
.db-card :deep(.el-radio__input) { position: absolute; opacity: 0; pointer-events: none; }
.db-card :deep(.el-radio__label) {
  padding: 0;
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  white-space: normal;
}
.db-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.db-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.db-title-group { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; }
.db-name { font-size: 13.5px; font-weight: 600; color: var(--text-primary); line-height: 1.35; }
.db-rec { font-size: 11px; font-weight: 600; color: var(--link); }
.check { color: var(--link); font-size: 15px; flex: none; }
.db-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.4; font-weight: 400; }

.more-wrap { display: flex; flex-direction: column; gap: 8px; }
.more-toggle {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px 0;
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--link);
  cursor: pointer;
}
.more-toggle:hover { text-decoration: underline; }
.secondary-grid { gap: 8px; }

.detail-hint {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--warn-text);
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12px;
}
.hint-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.copy-mini {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--warn-text);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  padding: 1px 4px;
  border-radius: 4px;
}
.copy-mini:hover { background: rgba(0, 0, 0, 0.06); }
.detail-hint code {
  font-family: var(--mono);
  font-size: 11.5px;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.5;
}
</style>
