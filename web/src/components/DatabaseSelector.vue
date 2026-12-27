<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Select } from '@element-plus/icons-vue'
import type { DatabaseMeta } from '@/api'
import { loc } from '@/lib/l10n'

const props = defineProps<{ databases: DatabaseMeta[] }>()
const model = defineModel<string>({ required: true })
const { t, locale } = useI18n()

const selectedDb = computed(() => props.databases.find((d) => d.id === model.value) ?? props.databases[0] ?? null)
</script>

<template>
  <div class="db-selector">
    <el-radio-group v-model="model" class="db-grid" :aria-label="t('info.database')">
      <el-radio
        v-for="db in databases"
        :key="db.id"
        :value="db.id"
        :data-db-id="db.id"
        class="db-card"
        :class="{ on: model === db.id }"
      >
        <div class="db-head">
          <span class="db-name">{{ loc(db.name, locale) }}</span>
          <el-icon v-if="model === db.id" class="check" aria-hidden="true"><Select /></el-icon>
        </div>
        <div class="db-meta">
          <span class="port-chip">:{{ db.defaultPort }}</span>
          <span class="meta-pill" :class="{ warn: db.initScriptRequired }">
            {{ db.initScriptRequired ? t('form.flywayManual') : t('form.flywayAuto') }}
          </span>
        </div>
      </el-radio>
    </el-radio-group>

    <div v-if="selectedDb" class="db-detail">
      <div class="detail-row">
        <span class="k">{{ t('form.defaultPort') }}</span>
        <code>{{ selectedDb.defaultPort }}</code>
        <span class="sep">·</span>
        <span class="k">{{ selectedDb.trackSupported ? t('form.trackOk') : t('form.trackSeparate') }}</span>
      </div>
      <div class="detail-row jdbc-row">
        <span class="k">{{ t('form.jdbcPreview') }}:</span>
        <code class="jdbc">{{ selectedDb.defaultJdbcUrl }}</code>
      </div>
      <div v-if="selectedDb.initCommandHint" class="detail-hint">
        <strong>{{ t('form.initHint') }}:</strong>
        <code>{{ loc(selectedDb.initCommandHint, locale) }}</code>
      </div>
      <p v-if="selectedDb.warnings" class="detail-warn">{{ loc(selectedDb.warnings, locale) }}</p>
    </div>
  </div>
</template>

<style scoped>
.db-selector { display: flex; flex-direction: column; gap: 10px; }
.db-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; width: 100%; }
@media (max-width: 480px) { .db-grid { grid-template-columns: minmax(0, 1fr); } }
.db-card.el-radio {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  height: auto;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  background: var(--card-bg);
  align-items: flex-start;
  white-space: normal;
}
.db-card.el-radio:hover { border-color: var(--el-border-color-darker); }
.db-card.on { border: 1.5px solid var(--sel-border); background: var(--brand-tint); padding: 9.5px 11.5px; }
.db-card :deep(.el-radio__input) { position: absolute; opacity: 0; pointer-events: none; }
.db-card :deep(.el-radio__label) { padding: 0; width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 5px; white-space: normal; }
.db-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.db-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.db-name { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); line-height: 1.35; }
.check { color: var(--link); font-size: 15px; flex: none; }
.db-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.port-chip { font-family: var(--mono); font-size: 11px; color: var(--el-text-color-secondary); }
.meta-pill {
  font-size: 11px;
  line-height: 16px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
}
.meta-pill.warn { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-text); }
.db-detail {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.detail-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--el-text-color-secondary); }
.jdbc-row { align-items: flex-start; }
.jdbc { font-family: var(--mono); font-size: 11px; color: var(--el-text-color-regular); word-break: break-all; }
.sep { color: var(--el-border-color-darker); }
.detail-hint { display: flex; flex-direction: column; gap: 4px; color: var(--warn-text); background: var(--warn-bg); border: 1px solid var(--warn-border); padding: 8px 10px; border-radius: 8px; }
.detail-hint code { font-family: var(--mono); font-size: 11px; white-space: pre-wrap; word-break: break-word; }
.detail-warn { margin: 0; color: var(--el-text-color-secondary); line-height: 1.5; }
</style>
