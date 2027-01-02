<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import {
  activeWarnings,
  currentDatabaseMeta,
  currentTypeMeta,
  downloadCooldown,
  downloadError,
  effectiveCliCommand,
  effectiveInfraServices,
  form,
  infraServicesMeta,
  isMobileOnly,
  metaState,
  missingSources,
  preview,
  removeModule
} from '@/lib/store'
import { formatBytes, loc } from '@/lib/l10n'
import { joinEnumIds, trackEvent } from '@/lib/analytics'
import { useCooldownView } from '@/lib/cooldown'
import type { DownloadProgress, PreviewWarning } from '@/api'

const props = defineProps<{
  narrow: boolean
  generating: boolean
  slow: boolean
  downloadProgress?: DownloadProgress | null
  invalidCount: number
}>()

const emit = defineEmits<{
  download: []
  inspect: [tab?: 'code' | 'steps' | 'cli']
  closeAlert: []
}>()

const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const cliCopied = ref(false)
let cliTimer: ReturnType<typeof setTimeout> | undefined

async function copyCli() {
  await copy(effectiveCliCommand.value)
  trackEvent('copy_cli', {
    type: form.projectType || 'unknown',
    database: currentTypeMeta.value?.supportsDatabase ? (form.database || 'none') : 'none',
    modules: joinEnumIds(currentTypeMeta.value?.supportsModules ? form.modules : undefined),
    infra: joinEnumIds(effectiveInfraServices.value),
    includeApp: currentTypeMeta.value?.supportsAppAddon && form.includeApp ? 'true' : 'false'
  })
  cliCopied.value = true
  clearTimeout(cliTimer)
  cliTimer = setTimeout(() => (cliCopied.value = false), 1500)
  ElMessage.success(t('studio.copied'))
}

const archiveFilename = computed(() => {
  const base = isMobileOnly.value
    ? form.baseDir.trim() || form.appOptions.appSlug.trim() || 'mugsun-app'
    : form.baseDir.trim() || form.artifactId.trim() || 'mugsun-demo'
  return `${base}.zip`
})

const shortDbName = computed(() => {
  const id = currentDatabaseMeta.value?.id
  if (id && te(`db.names.${id}`)) return t(`db.names.${id}`)
  return loc(currentDatabaseMeta.value?.name, locale.value)
})

const shortTypeName = computed(() => {
  const id = currentTypeMeta.value?.id
  if (id && te(`type.copy.${id}.title`)) return t(`type.copy.${id}.title`)
  return loc(currentTypeMeta.value?.name, locale.value)
})

const fileCountText = computed(() => {
  const n = preview.value?.summary.fileCount
  if (!n) return ''
  return t('dock.filesCount', { n: n.toLocaleString(locale.value === 'en' ? 'en-US' : 'zh-CN') })
})

const extrasSummary = computed(() => {
  const parts: string[] = []
  if (currentTypeMeta.value?.supportsModules) {
    for (const m of form.modules) {
      parts.push(m === 'gis' ? 'GIS' : m === 'ai' ? 'AI' : m === 'track' ? 'Track' : m)
    }
    if (form.includeApp) parts.push('App')
  }
  const enabledInfra = new Set(effectiveInfraServices.value)
  for (const svc of infraServicesMeta.value) {
    if (!enabledInfra.has(svc.id)) continue
    parts.push(svc.id === 'minio' ? 'RustFS' : svc.badge.split(' ')[0])
  }
  return parts.length ? `+${parts.join(' · ')}` : ''
})

const specSegments = computed(() => {
  const segs: string[] = []
  if (fileCountText.value) segs.push(fileCountText.value)
  if (currentTypeMeta.value?.supportsDatabase && shortDbName.value) {
    segs.push(shortDbName.value)
  } else if (shortTypeName.value) {
    segs.push(shortTypeName.value)
  }
  if (extrasSummary.value) segs.push(extrasSummary.value)
  return segs
})

/* ---------- 条件单行提示条（仅在告警/校验错误/冷却/缺源时浮现于底栏正上方） ---------- */
const expanded = ref(false)
const primaryNotice = computed<PreviewWarning | null>(() => {
  const warns = activeWarnings.value.filter((w) => w.severity === 'warning')
  if (warns.length) return warns[0]
  return activeWarnings.value[0] ?? null
})

function warningCopy(w: PreviewWarning): string {
  const db = shortDbName.value || form.database
  if (w.code === 'TRACK_UNSUPPORTED_DATABASE') return t('warn.trackDb', { db })
  if (w.code === 'FLYWAY_MANUAL_INIT_REQUIRED') return t('warn.manualInit', { db })
  if (w.code === 'STARTER_DATABASE_TEST_H2') return t('warn.starterH2')
  if (w.code === 'STARTER_REDIS_DEV_FALLBACK') return t('warn.starterRedis')
  if (w.code === 'STARTER_CLOUD_OFFLINE_TEST') return t('warn.starterCloud')
  if (w.code === 'MINIO_ADMIN_ENABLE_REQUIRED') return t('warn.minioAdmin')
  if (w.code === 'POWERJOB_APP_INIT_REQUIRED') return t('warn.powerjobInit')
  if (w.code === 'OBSERVABILITY_MEMORY_NOTICE') return t('warn.obsMemory')
  return loc(w.message, locale.value)
}

/* ---------- 下载状态、进度与 429 冷却 ---------- */
const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)

const blockedTitle = computed(() => {
  if (metaState.value === 'error') return t('bar.disabledMeta')
  if (metaState.value === 'loading') return t('bar.disabledLoading')
  if (missingSources.value.length > 0) return t('bar.disabledSource')
  return undefined
})

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') return t('bar.splicing')
  if (p?.phase === 'bundles') {
    if (p.total && p.total > 0) {
      const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
      return props.narrow
        ? t('bar.cachingCompactPct', { pct })
        : t('bar.cachingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total), pct })
    }
    if (p.loaded > 0) {
      return props.narrow
        ? t('bar.cachingCompactLoaded', { loaded: formatBytes(p.loaded) })
        : t('bar.cachingLoaded', { loaded: formatBytes(p.loaded) })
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

const live = ref('')
const { limited, text: rateText } = useCooldownView(downloadCooldown, downloadError, live, t)
const coolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))
const cooling = downloadCooldown.active
const rateMsg = computed(() => rateText.value + t('bar.idSep'))
const rateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))
</script>

<template>
  <div class="dock-wrap action-region" role="region" :aria-label="t('bar.download')">
    <!-- 条件单行提示条：仅存在校验错误 / 429 冷却 / 缺源 / 配置提醒时显示，默认零占位 -->
    <div v-if="invalidCount > 0" class="notice-outer">
      <div class="notice-strip is-error" role="alert" data-testid="validation-notice">
        <span class="notice-text">{{ t('bar.invalid', { n: invalidCount }) }}</span>
        <button type="button" class="notice-action" @click="emit('closeAlert')">×</button>
      </div>
    </div>

    <div v-else-if="limited" class="notice-outer">
      <div class="notice-strip rate" role="status">
        <span class="notice-text">
          <span>{{ rateMsg }}</span><span class="rid">{{ rateId }}</span>
        </span>
      </div>
    </div>

    <div v-else-if="slow" class="notice-outer">
      <div class="notice-strip" role="status">
        <span class="notice-text">{{ t('bar.slow') }}</span>
      </div>
    </div>

    <div v-else-if="missingSources.length > 0" class="notice-outer">
      <div class="notice-strip" role="status">
        <span class="notice-text">{{ t('sourcesNotReady', { sources: missingSources.join(', ') }) }}</span>
      </div>
    </div>

    <div v-if="primaryNotice" class="notice-outer business" @keydown.esc="expanded = false">
      <div
        class="notice-strip"
        :class="{ 'is-warn': primaryNotice.severity === 'warning' }"
        :role="primaryNotice.severity === 'warning' ? 'status' : 'note'"
        :data-warning-code="primaryNotice.code"
      >
        <span class="notice-text">{{ warningCopy(primaryNotice) }}</span>
        <button
          v-if="activeWarnings.length > 1"
          class="notice-action notice-count"
          type="button"
          data-testid="warning-count"
          aria-controls="all-impacts"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          {{ t(expanded ? 'guide.collapse' : 'guide.impacts', { count: activeWarnings.length }) }}
        </button>
        <button
          v-if="primaryNotice.code === 'TRACK_UNSUPPORTED_DATABASE'"
          type="button"
          class="notice-action"
          data-testid="fix-track-db-btn"
          @click="removeModule('track')"
        >
          {{ t('warn.actionRemoveTrack') }}
        </button>
        <button
          v-else-if="primaryNotice.code === 'FLYWAY_MANUAL_INIT_REQUIRED'"
          type="button"
          class="notice-action"
          data-testid="view-init-cmd-btn"
          @click="emit('inspect', 'steps')"
        >
          {{ t('warn.actionViewInit') }}
        </button>
      </div>
      <ul v-if="activeWarnings.length > 1" v-show="expanded" id="all-impacts" tabindex="0">
        <li v-for="item in activeWarnings" :key="item.code">{{ loc(item.message, locale) }}</li>
      </ul>
    </div>

    <!-- 沉稳暖石 / 曜石黑底部操作坞（64px，零圆点、零 kbd 胶囊） -->
    <footer class="dock" data-testid="action-dock">
      <div class="dock-in">
        <div v-if="!narrow" class="dock-spec" data-testid="dock-spec">
          <span class="dock-file" data-clarity-mask="true">{{ archiveFilename }}</span>
          <template v-for="(seg, i) in specSegments" :key="i">
            <span class="dock-sep" aria-hidden="true">·</span>
            <span class="dock-seg">{{ seg }}</span>
          </template>
        </div>

        <div class="dock-actions">
          <button
            v-if="!narrow"
            type="button"
            class="btn-line"
            :disabled="metaState !== 'ready'"
            data-testid="dock-copy-cli-btn"
            @click="copyCli"
          >
            {{ cliCopied ? t('studio.copied') : t('dock.copyCli') }}
          </button>

          <button
            type="button"
            class="btn-line"
            :disabled="metaState !== 'ready'"
            data-testid="open-inspector-btn"
            @click="emit('inspect', 'code')"
          >
            {{ narrow ? t('dock.inspectShort') : t('dock.inspect') }}
          </button>

          <button
            type="button"
            class="btn-solid"
            :disabled="blocked || cooling || generating"
            :title="blockedTitle"
            :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
            :aria-busy="generating ? 'true' : undefined"
            data-testid="bar-download-btn"
            @click="emit('download')"
          >
            {{ generating ? generatingLabel : cooling ? coolLabel : narrow ? t('dock.downloadShort') : t('dock.downloadFull') }}
          </button>
        </div>
      </div>

      <div class="sr-only" aria-live="polite">{{ live }}</div>
    </footer>
  </div>
</template>

<style scoped>
.dock-wrap {
  position: sticky;
  bottom: 0;
  z-index: 35;
  flex: none;
  width: 100%;
  background: var(--bg);
}

.notice-outer {
  border-top: 1px solid var(--line);
  background: var(--well);
  display: flex;
  justify-content: center;
  padding: 0 32px;
}

.notice-strip {
  width: 100%;
  max-width: 1080px;
  padding: 8px 0 8px 12px;
  border-left: 2px solid var(--sun);
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--warn-text);
}

.business {
  flex-direction: column;
  align-items: center;
  max-height: 42dvh;
  overflow: auto;
  justify-content: flex-start;
}
.business .notice-strip {
  flex-wrap: wrap;
  gap: 6px 14px;
}
.business .notice-text {
  flex: 1 1 200px;
}
.business .notice-count {
  border: 1px solid var(--warn-border);
  color: var(--warn-text);
  padding: 3px 8px;
}
#all-impacts {
  width: 100%;
  max-width: 1080px;
  color: var(--ink);
  padding: 0 12px 12px 28px;
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
#all-impacts li + li { margin-top: 6px; }
.notice-strip.is-error {
  border-left-color: var(--danger);
  color: var(--danger);
}

.notice-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.rid {
  display: inline-block;
  max-width: 100%;
  white-space: nowrap;
}

@media (max-width: 320px) {
  .rid {
    white-space: normal;
  }
}

.notice-action {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 600;
  color: var(--sun-pale);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.notice-action:hover {
  text-decoration: underline;
}

.dock {
  min-height: 64px;
  background: var(--well);
  border-top: 1px solid var(--line-2);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 32px;
}

.dock-in {
  width: 100%;
  max-width: 1080px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}

.dock-spec {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.dock-file {
  color: var(--ink);
  font-weight: 600;
  font-size: 13px;
  flex: none;
}

.dock-sep {
  color: var(--line-2);
  flex: none;
}

.dock-seg {
  overflow: hidden;
  text-overflow: ellipsis;
}

.dock-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.btn-line,
.btn-solid {
  appearance: none;
  height: 36px;
  border-radius: 3px;
  font-family: var(--sans);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
  transition: background-color 0.14s, border-color 0.14s, color 0.14s;
}

.btn-line {
  padding: 0 14px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--ink);
  font-weight: 500;
}

.btn-line:hover:not(:disabled) {
  border-color: var(--ink);
}

.btn-line:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-solid {
  padding: 0 20px;
  border: 1px solid var(--btn-bg);
  background: var(--btn-bg);
  color: var(--btn-fg);
  font-weight: 600;
  letter-spacing: 0.01em;
}

.btn-solid:hover:not(:disabled) {
  background: var(--btn-hover);
  border-color: var(--btn-hover);
}

.btn-solid:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (max-width: 639px) {
  .notice-outer {
    padding: 0 16px;
  }
  .dock {
    min-height: 58px;
    padding: 10px 16px;
  }
  .dock-in {
    gap: 10px;
  }
  .dock-actions {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
  }
  .btn-line,
  .btn-solid {
    width: 100%;
    height: 38px;
    padding: 0 12px;
  }
}
</style>
