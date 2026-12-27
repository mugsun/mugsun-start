<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  form,
  currentTypeMeta,
  currentDatabaseMeta,
  isMobileOnly,
  metaState,
  missingSources,
  downloadCooldown,
  downloadError
} from '@/lib/store'
import { loc, formatBytes } from '@/lib/l10n'
import { useCooldownView } from '@/lib/cooldown'
import type { DownloadProgress } from '@/api'

const props = defineProps<{
  generating: boolean
  slow: boolean
  downloadProgress?: DownloadProgress | null
  invalidCount: number
  showGuide: boolean
}>()
const emit = defineEmits<{ download: []; share: []; explore: []; guide: []; closeAlert: [] }>()
const { t, te, locale } = useI18n()

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') {
    return t('bar.splicing')
  }
  if (p?.phase === 'bundles') {
    if (p.total && p.total > 0) {
      const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
      return t('bar.cachingCompactPct', { pct })
    }
    if (p.loaded > 0) {
      return t('bar.cachingCompactLoaded', { loaded: formatBytes(p.loaded) })
    }
  }
  if (p && p.total && p.total > 0) {
    return t('bar.downloadingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total) })
  }
  if (p && p.loaded > 0) {
    return t('bar.downloadingLoaded', { loaded: formatBytes(p.loaded) })
  }
  return t('bar.generating')
})

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
const key = isMac ? '⌘' : 'Ctrl'

const typeName = computed(() => {
  const id = currentTypeMeta.value?.id
  if (id && te(`type.copy.${id}.title`)) return t(`type.copy.${id}.title`)
  return loc(currentTypeMeta.value?.name, locale.value)
})
const dbName = computed(() => {
  const id = currentDatabaseMeta.value?.id
  if (id && te(`db.names.${id}`)) return t(`db.names.${id}`)
  return loc(currentDatabaseMeta.value?.name, locale.value)
})

const summary = computed(() => {
  if (!currentTypeMeta.value) return ''
  if (isMobileOnly.value) {
    return t('bar.summaryMobile', {
      type: typeName.value,
      slug: form.appOptions.appSlug || '-'
    })
  }
  if (currentTypeMeta.value.supportsStarters) {
    return t('bar.summaryStarter', {
      type: typeName.value,
      db: dbName.value,
      starters: form.starters.length
    })
  }
  const extras: string[] = []
  if (form.modules.length) extras.push(`+${form.modules.length}`)
  if (form.includeApp) extras.push(t('panel.summaryWithApp'))
  return t('bar.summaryFullstack', {
    type: typeName.value,
    db: dbName.value,
    extras: extras.length ? ` · ${extras.join(' · ')}` : ''
  })
})

const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)

const live = ref('')
const { limited, text: rateText } = useCooldownView(downloadCooldown, downloadError, live, t)
const coolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))
const cooling = downloadCooldown.active
const rateHint = computed(() => limited.value)
const rateMsg = computed(() => rateText.value + t('bar.idSep'))
const rateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))

const downloadTip = computed(() => {
  if (metaState.value === 'error') return t('bar.disabledMeta')
  if (metaState.value === 'loading') return t('bar.disabledLoading')
  if (missingSources.value.length > 0) return t('bar.disabledSource')
  return t('bar.shortcut', { key })
})
</script>

<template>
  <div class="bar-wrap">
    <div v-if="invalidCount > 0" class="alert-row">
      <el-alert type="error" :title="t('bar.invalid', { n: invalidCount })" show-icon :closable="true" @close="emit('closeAlert')" />
    </div>
    <div class="bar action-region" role="region" :aria-label="t('bar.download')">
      <div class="inner">
        <div class="summary" :title="summary">{{ summary }}</div>
        <div v-if="rateHint" class="rate">
          <span>{{ rateMsg }}</span><span class="rid">{{ rateId }}</span>
        </div>
        <div class="btns">
          <el-button class="b share-btn" :disabled="metaState !== 'ready'" data-testid="bar-share-btn" @click="emit('share')">
            {{ t('bar.share') }}
          </el-button>
          <el-tooltip :content="downloadTip" placement="top" :disabled="cooling">
            <span class="tipwrap" :tabindex="blocked ? 0 : -1">
              <el-button
                class="b"
                type="primary"
                :loading="generating"
                :disabled="blocked || cooling"
                :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
                data-testid="bar-download-btn"
                @click="emit('download')"
              >
                {{ generating ? generatingLabel : cooling ? coolLabel : t('bar.download') }}
              </el-button>
            </span>
          </el-tooltip>
        </div>
      </div>
      <div class="sub">
        <span v-if="slow" role="status">{{ t('bar.slow') }}</span>
        <div v-else class="sub-links">
          <el-button link type="primary" :disabled="metaState !== 'ready'" data-testid="open-explore-btn" @click="emit('explore')">
            {{ t('bar.explore') }}
          </el-button>
          <span class="sub-sep">·</span>
          <el-button link type="primary" data-testid="bar-guide-btn" @click="emit('guide')">
            {{ showGuide ? t('bar.guide') : t('bar.cliGuide') }}
          </el-button>
        </div>
      </div>
      <div class="sr-only" aria-live="polite">{{ live }}</div>
    </div>
  </div>
</template>

<style scoped>
.bar-wrap { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; }
.alert-row { max-width: var(--page-max); margin: 0 auto 8px; padding: 0 var(--gutter); }
.bar {
  background: var(--surface);
  border-top: 1px solid var(--border);
  box-shadow: 0 -4px 16px rgba(17, 24, 39, 0.06);
}
.inner {
  max-width: var(--page-max);
  margin: 0 auto;
  padding: 8px var(--gutter) 6px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}
.summary {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-secondary);
  font-size: 12px;
}
.rate { font-size: 12px; line-height: 18px; color: var(--text-secondary); white-space: normal; overflow-wrap: anywhere; }
.rid { display: inline-block; max-width: 100%; white-space: nowrap; }
@media (max-width: 320px) { .rid { white-space: normal; } }
.btns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
.btns .el-button + .el-button, .btns > * { margin: 0; }
.b, .tipwrap, .tipwrap .el-button { width: 100%; min-width: 0; height: 40px; box-sizing: border-box; font-variant-numeric: tabular-nums; }
.tipwrap { display: inline-flex; }
.tipwrap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
.sub {
  text-align: center;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 var(--gutter) 8px;
}
.sub-links { display: inline-flex; align-items: center; gap: 8px; }
.sub-sep { color: var(--border-strong); }
</style>
