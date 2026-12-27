<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { WarningFilled, InfoFilled, DocumentCopy, Check, Download } from '@element-plus/icons-vue'
import {
  form,
  metaState,
  currentTypeMeta,
  currentDatabaseMeta,
  isMobileOnly,
  missingSources,
  activeWarnings,
  preview,
  previewState,
  previewError,
  previewCooldown,
  loadPreview,
  downloadCooldown,
  downloadError,
  effectiveNextSteps,
  removeModule
} from '@/lib/store'
import { loc, formatBytes } from '@/lib/l10n'
import { useCooldownView } from '@/lib/cooldown'
import { formDetails } from '@/lib/fieldErrors'
import { formatKeyFileLabels, parseRunStep, selectFeaturedKeyFiles } from '@/lib/slugify'
import type { DownloadProgress, PreviewWarning } from '@/api'

const props = defineProps<{
  compactLayout: boolean
  generating: boolean
  slow: boolean
  downloadProgress?: DownloadProgress | null
  invalidCount: number
  showGuide: boolean
}>()

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') {
    return t('bar.splicing')
  }
  if (p?.phase === 'bundles') {
    if (p.total && p.total > 0) {
      const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
      return t('bar.cachingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total), pct })
    }
    if (p.loaded > 0) {
      return t('bar.cachingLoaded', { loaded: formatBytes(p.loaded) })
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

const emit = defineEmits<{
  download: []
  share: []
  explore: [path?: string]
  guide: []
  closeAlert: []
}>()

const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
const shortcutKey = isMac ? '⌘↵' : 'Ctrl↵'
const shortcutTipKey = isMac ? '⌘' : 'Ctrl'

const projectTitle = computed(() => {
  if (isMobileOnly.value) return form.appOptions.appName || form.appOptions.appSlug || 'mugsun-app'
  return form.name || form.artifactId || 'mugsun-demo'
})

const shortTypeName = computed(() => {
  const id = currentTypeMeta.value?.id
  if (id && te(`type.copy.${id}.title`)) return t(`type.copy.${id}.title`)
  return loc(currentTypeMeta.value?.name, locale.value)
})

const shortDbName = computed(() => {
  const id = currentDatabaseMeta.value?.id
  if (id && te(`db.names.${id}`)) return t(`db.names.${id}`)
  return loc(currentDatabaseMeta.value?.name, locale.value)
})

const specLine = computed(() => {
  if (!currentTypeMeta.value) return ''
  const parts: string[] = [shortTypeName.value]
  if (isMobileOnly.value) {
    if (form.appOptions.appSlug) parts.push(form.appOptions.appSlug)
    const ad = form.appOptions.adapter
    if (ad) parts.push(te(`app.adapterShort.${ad}`) ? t(`app.adapterShort.${ad}`) : ad)
    return parts.join(' · ')
  }
  if (currentTypeMeta.value.supportsDatabase && shortDbName.value) parts.push(shortDbName.value)
  if (currentTypeMeta.value.supportsStarters) {
    parts.push(t('panel.summaryStarters', { n: form.starters.length }))
  } else {
    for (const m of form.modules) {
      const mTitle = te(`modules.copy.${m}.title`) ? t(`modules.copy.${m}.title`) : m
      parts.push(`+${mTitle}`)
    }
    if (form.includeApp) parts.push(t('panel.summaryWithApp'))
  }
  return parts.join(' · ')
})

const fileStats = computed(() => {
  if (!preview.value) return ''
  return t('panel.filesSize', {
    n: preview.value.summary.fileCount.toLocaleString(),
    size: formatBytes(preview.value.summary.estimatedZipBytes)
  })
})

/* ---------- 冲突提醒人话文案（不暴露大写内部错误码，保留 data-warning-code） ---------- */
const warnItems = computed(() => activeWarnings.value.filter((w) => w.severity === 'warning'))
const infoItems = computed(() => activeWarnings.value.filter((w) => w.severity !== 'warning'))

function warningCopy(w: PreviewWarning): string {
  const db = shortDbName.value || form.database
  if (w.code === 'TRACK_UNSUPPORTED_DATABASE') return t('warn.trackDb', { db })
  if (w.code === 'FLYWAY_MANUAL_INIT_REQUIRED') return t('warn.manualInit', { db })
  if (w.code === 'DIALECT_EXTENSION_FALLBACK') {
    const mods = [
      form.modules.includes('gis') ? t('modules.copy.gis.title') : null,
      form.modules.includes('ai') ? t('modules.copy.ai.title') : null
    ]
      .filter(Boolean)
      .join(' / ')
    return t('warn.fallbackInfo', { db, mods: mods || 'GIS / AI' })
  }
  if (w.code === 'STARTER_DATABASE_TEST_H2') return t('warn.starterH2')
  if (w.code === 'STARTER_REDIS_DEV_FALLBACK') return t('warn.starterRedis')
  if (w.code === 'STARTER_CLOUD_OFFLINE_TEST') return t('warn.starterCloud')
  return loc(w.message, locale.value)
}

/* ---------- 下载 429 冷却（桌面端） ---------- */
const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)
const dlLive = ref('')
const { limited: dlLimited, text: dlRateText } = useCooldownView(downloadCooldown, downloadError, dlLive, t)
const dlCoolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))
const dlCooling = downloadCooldown.active
const dlRateMsg = computed(() => dlRateText.value + t('bar.idSep'))
const dlRateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))

const downloadTip = computed(() => {
  if (metaState.value === 'error') return t('bar.disabledMeta')
  if (metaState.value === 'loading') return t('bar.disabledLoading')
  if (missingSources.value.length > 0) return t('bar.disabledSource')
  return t('bar.shortcut', { key: shortcutTipKey })
})

/* ---------- 3 步跑起来命令块 ---------- */
const reqSummary = computed(() => {
  const reqs = currentTypeMeta.value?.requirements ?? []
  return reqs
    .map((r) =>
      r
        .replace(' (Compose v2)', '')
        .replace(' (uni-app x)', '')
        .replace(/Node\.js\s+(\d+)\.\d+\+/i, 'Node $1+')
    )
    .join(' · ')
})

const parsedSteps = computed(() => {
  const ns = effectiveNextSteps.value
  const list = locale.value.toLowerCase().startsWith('zh') ? ns.zh : ns.en
  return list.map(parseRunStep)
})

const copiedIdx = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copyStep(cmd: string, idx: number) {
  await copy(cmd)
  copiedIdx.value = idx
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedIdx.value = null), 1500)
  ElMessage.success(t('drawer.copied'))
}

async function copyAllSteps() {
  const lines = parsedSteps.value.filter((s) => s.copyable).map((s) => s.command)
  await copy((lines.length ? lines : parsedSteps.value.map((s) => s.command)).join('\n'))
  ElMessage.success(t('drawer.copied'))
}

/* ---------- 关键文件精选（最多 4 项）与预览重试 ---------- */
const featuredFiles = computed(() => selectFeaturedKeyFiles(preview.value?.keyFiles ?? [], 4))
const featuredLabels = computed(() => formatKeyFileLabels(featuredFiles.value, 28))
const pvLive = ref('')
const { limited: pvLimited, text: pvRateText, button: pvRetryLabel } = useCooldownView(previewCooldown, previewError, pvLive, t)
const pvRetryIn = previewCooldown.remaining

const previewErrorText = computed(() => {
  if (pvLimited.value) return pvRateText.value
  const code = previewError.value?.code
  if (code === 'INVALID_PARAMETER') {
    return formDetails(previewError.value?.details ?? []).length
      ? t('preview.invalid')
      : t('bar.invalidOther', { id: previewError.value?.requestId || '-' })
  }
  if (code === 'UNSUPPORTED_OPTION') return t('preview.unsupported')
  if (code === 'TEMPLATE_UNAVAILABLE') return t('preview.templateUnavailable')
  return t('preview.error')
})
</script>

<template>
  <aside class="workspace-panel" :class="{ sticky: !compactLayout }" aria-label="Project summary and actions">
    <!-- 1. 项目概览 -->
    <div class="sec sec-head">
      <div class="head-row">
        <div class="proj-name" :title="projectTitle">{{ projectTitle }}</div>
        <span class="file-stat">
          <template v-if="preview">{{ fileStats }}</template>
          <template v-else-if="previewState === 'loading' || metaState === 'loading'">{{ t('panel.calculating') }}</template>
        </span>
      </div>
      <div class="spec-line">{{ specLine }}</div>
      <div v-if="missingSources.length" class="source-note" role="status">
        {{ t('sourcesNotReady', { sources: missingSources.join(', ') }) }}
      </div>
    </div>

    <!-- 2. 冲突与配置提醒（贴在 CTA 上方，提供一键化解） -->
    <div v-if="warnItems.length || infoItems.length" class="sec sec-warns" role="region" :aria-label="t('warn.regionLabel')">
      <div
        v-for="w in warnItems"
        :key="w.code"
        class="warn-box is-warn"
        :data-warning-code="w.code"
      >
        <el-icon class="w-ico" :size="15" aria-hidden="true"><WarningFilled /></el-icon>
        <div class="w-body">
          <p class="w-msg">{{ warningCopy(w) }}</p>
          <div v-if="w.code === 'TRACK_UNSUPPORTED_DATABASE'" class="w-actions">
            <button
              type="button"
              class="w-btn"
              data-testid="fix-track-db-btn"
              @click="removeModule('track')"
            >
              {{ t('warn.actionRemoveTrack') }}
            </button>
          </div>
          <div v-else-if="w.code === 'FLYWAY_MANUAL_INIT_REQUIRED'" class="w-actions">
            <button
              type="button"
              class="w-btn"
              data-testid="view-init-cmd-btn"
              @click="emit('guide')"
            >
              {{ t('warn.actionViewInit') }}
            </button>
          </div>
        </div>
      </div>

      <div
        v-for="w in infoItems"
        :key="w.code"
        class="info-line is-info"
        :data-warning-code="w.code"
      >
        <el-icon class="i-ico" :size="13" aria-hidden="true"><InfoFilled /></el-icon>
        <span>{{ warningCopy(w) }}</span>
      </div>
    </div>

    <!-- 3. 核心操作区（桌面端在此渲染；<1024px 由底部固定操作条承接，避免重复按钮与 testid 冲突） -->
    <div v-if="!compactLayout" class="sec sec-cta action-region" role="region" :aria-label="t('panel.downloadBtn')">
      <el-alert
        v-if="invalidCount > 0"
        type="error"
        :title="t('bar.invalid', { n: invalidCount })"
        show-icon
        :closable="true"
        class="err-banner"
        @close="emit('closeAlert')"
      />

      <div v-if="dlLimited" class="rate">
        <span>{{ dlRateMsg }}</span><span class="rid">{{ dlRateId }}</span>
      </div>
      <div v-else-if="slow" class="slow" role="status">{{ t('bar.slow') }}</div>

      <el-tooltip :content="downloadTip" placement="top" :disabled="dlCooling">
        <span class="tipwrap" :tabindex="blocked ? 0 : -1">
          <el-button
            type="primary"
            class="cta-btn"
            :loading="generating"
            :disabled="blocked || dlCooling"
            :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
            data-testid="bar-download-btn"
            @click="emit('download')"
          >
            <span class="cta-inner">
              <el-icon v-if="!generating && !dlCooling" :size="16" aria-hidden="true"><Download /></el-icon>
              <span>{{ generating ? generatingLabel : dlCooling ? dlCoolLabel : t('panel.downloadBtn') }}</span>
              <kbd v-if="!generating && !dlCooling && !blocked" class="kbd" aria-hidden="true">{{ shortcutKey }}</kbd>
            </span>
          </el-button>
        </span>
      </el-tooltip>

      <div class="sec-btns">
        <el-button
          size="small"
          class="sub-btn"
          :disabled="metaState !== 'ready'"
          data-testid="open-explore-btn"
          @click="emit('explore', featuredFiles[0])"
        >
          {{ t('panel.exploreBtn') }}
        </el-button>
        <el-button
          size="small"
          class="sub-btn"
          :disabled="metaState !== 'ready'"
          data-testid="bar-share-btn"
          @click="emit('share')"
        >
          {{ t('panel.shareBtn') }}
        </el-button>
        <el-button
          size="small"
          class="sub-btn"
          data-testid="bar-guide-btn"
          @click="emit('guide')"
        >
          {{ showGuide ? t('bar.guide') : t('panel.cliBtn') }}
        </el-button>
      </div>
      <div class="sr-only" aria-live="polite">{{ dlLive }}</div>
    </div>

    <!-- 4. 下载后 3 步跑起来（新手安全感锚点） -->
    <div class="sec sec-steps" data-testid="run-steps-block">
      <div class="block-head">
        <span class="block-title">{{ t('panel.runTitle', { n: parsedSteps.length }) }}</span>
        <button type="button" class="link-btn" data-testid="copy-all-steps-btn" @click="copyAllSteps">
          {{ t('panel.copyAll') }}
        </button>
      </div>
      <div v-if="reqSummary" class="req-line">
        <span class="req-prefix">{{ t('panel.reqPrefix') }}</span>{{ reqSummary }}
      </div>
      <ol class="cmd-list">
        <li v-for="(step, idx) in parsedSteps" :key="idx" class="cmd-row">
          <span class="cmd-num" aria-hidden="true">{{ idx + 1 }}</span>
          <div class="cmd-body">
            <code class="cmd-text" :class="{ prose: !step.copyable }"><span v-if="step.copyable" class="cmd-prompt" aria-hidden="true">$ </span>{{ step.command }}</code>
            <span v-if="step.note" class="cmd-note">{{ step.note }}</span>
          </div>
          <button
            v-if="step.copyable"
            type="button"
            class="copy-step-btn"
            :aria-label="`${t('panel.copyStep')} ${idx + 1}`"
            :title="t('panel.copyStep')"
            :data-copy-step="idx + 1"
            @click="copyStep(step.command, idx)"
          >
            <el-icon :size="13" aria-hidden="true">
              <Check v-if="copiedIdx === idx" />
              <DocumentCopy v-else />
            </el-icon>
          </button>
        </li>
      </ol>
      <p class="readme-hint">{{ t('panel.readmeHint') }}</p>
    </div>

    <!-- 5. 关键文件快捷入口（取代首页底部 800px 巨型目录树） -->
    <div class="sec sec-files">
      <div class="block-head">
        <span class="block-title">{{ t('panel.keyFilesTitle') }}</span>
        <button
          type="button"
          class="link-btn"
          :disabled="metaState !== 'ready'"
          data-testid="view-all-files-btn"
          @click="emit('explore', featuredFiles[0])"
        >
          {{ preview ? t('panel.viewAllFiles', { n: preview.summary.fileCount.toLocaleString() }) : t('panel.viewFilesFallback') }}
        </button>
      </div>

      <div v-if="previewState === 'error' && !preview" class="perr" :role="pvLimited ? undefined : 'alert'">
        <span class="perr-text">{{ previewErrorText }}</span>
        <span v-if="previewError?.requestId" class="perr-rid">{{ t('preview.requestId', { id: previewError.requestId }) }}</span>
        <el-button size="small" :disabled="pvRetryIn > 0" @click="loadPreview()">
          {{ pvRetryIn > 0 ? pvRetryLabel : t('modules.retry') }}
        </el-button>
      </div>

      <div v-else-if="featuredFiles.length" class="file-chips">
        <button
          v-for="kf in featuredFiles"
          :key="kf"
          type="button"
          class="file-chip"
          :title="kf"
          :data-key-file="kf"
          @click="emit('explore', kf)"
        >
          {{ featuredLabels.get(kf) ?? kf }}
        </button>
      </div>

      <p v-if="previewState === 'error' && preview" class="stale-note" :role="pvLimited ? undefined : 'status'">
        {{ pvLimited ? `${t('preview.stale')} ${pvRateText}` : t('preview.stale') }}
      </p>
      <div class="sr-only" aria-live="polite">{{ pvLive }}</div>
    </div>
  </aside>
</template>

<style scoped>
.workspace-panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  box-shadow: 0 1px 2px rgba(17, 24, 39, 0.04);
}
.workspace-panel.sticky {
  position: sticky;
  top: 74px;
}
.sec + .sec {
  padding-top: 14px;
  border-top: 1px solid var(--border-subtle);
}

.head-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.proj-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.file-stat {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}
.spec-line {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.45;
}
.source-note {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  color: var(--warn-text);
  font-size: 12px;
  line-height: 1.45;
}

.sec-warns { display: flex; flex-direction: column; gap: 8px; }
.warn-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  color: var(--warn-text);
  font-size: 12.5px;
  line-height: 1.45;
}
.w-ico { margin-top: 2px; flex: none; }
.w-body { flex: 1; min-width: 0; }
.w-msg { margin: 0; }
.w-actions { margin-top: 6px; }
.w-btn {
  appearance: none;
  border: 1px solid var(--warn-border);
  background: var(--surface);
  color: var(--warn-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.w-btn:hover { border-color: var(--warn-text); }
.info-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-secondary);
}
.i-ico { margin-top: 2px; flex: none; color: var(--text-muted); }

.sec-cta { display: flex; flex-direction: column; gap: 8px; }
.err-banner { margin-bottom: 2px; }
.rate { font-size: 12px; line-height: 1.45; color: var(--text-secondary); overflow-wrap: anywhere; }
.rid { display: inline-block; white-space: nowrap; }
.slow { font-size: 12px; color: var(--text-secondary); }
.tipwrap { display: block; width: 100%; }
.tipwrap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
.cta-btn {
  width: 100%;
  height: 42px;
  font-size: 14px;
  font-weight: 600;
  border-radius: 6px;
}
.cta-inner { display: inline-flex; align-items: center; justify-content: center; gap: 7px; font-variant-numeric: tabular-nums; }
.kbd {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 500;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.16);
  color: rgba(255, 255, 255, 0.92);
  margin-left: 2px;
}
.sec-btns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.sec-btns .el-button + .el-button { margin-left: 0; }
.sub-btn {
  width: 100%;
  height: 32px;
  padding: 0 8px;
  font-size: 12.5px;
  background: var(--surface-soft);
  border-color: var(--border-strong);
  color: var(--text-2);
}
.sub-btn:hover { border-color: var(--border-hover); color: var(--text); background: var(--surface); }

.block-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.block-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.link-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  color: var(--link);
  cursor: pointer;
}
.link-btn:hover:not(:disabled) { text-decoration: underline; }
.link-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.req-line { font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px; line-height: 1.45; }
.req-prefix { font-weight: 500; }

.cmd-list {
  list-style: none;
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-code);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.cmd-row { display: flex; align-items: flex-start; gap: 8px; }
.cmd-row + .cmd-row {
  padding-top: 7px;
  border-top: 1px solid var(--border);
}
.cmd-num {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--link);
  width: 14px;
  text-align: center;
  flex: none;
  margin-top: 2px;
  font-variant-numeric: tabular-nums;
}
.cmd-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cmd-text {
  font-family: var(--mono);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text);
  word-break: break-word;
}
.cmd-prompt {
  color: var(--text-3);
  user-select: none;
  -webkit-user-select: none;
}
.cmd-text.prose { font-family: var(--el-font-family); color: var(--text-2); }
.cmd-note { font-size: 11px; color: var(--text-muted); line-height: 1.4; }
.copy-step-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  width: 22px;
  height: 22px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}
.copy-step-btn:hover { background: var(--bg-subtle); color: var(--text-primary); }
.readme-hint { margin: 7px 0 0; font-size: 11.5px; color: var(--text-muted); line-height: 1.45; }

.file-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.file-chip {
  appearance: none;
  font-family: var(--mono);
  font-size: 11.5px;
  line-height: 1.4;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--surface-soft);
  color: var(--text-2);
  cursor: pointer;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}
.file-chip:hover { border-color: var(--sel-border); color: var(--link); background: var(--brand-tint); }
.perr {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--surface-soft);
  border: 1px solid var(--border-strong);
  font-size: 12px;
  color: var(--text-2);
}
.perr-rid { font-size: 11.5px; color: var(--text-muted); }
.stale-note { margin: 6px 0 0; font-size: 11.5px; color: var(--text-muted); }
</style>
