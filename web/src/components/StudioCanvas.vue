<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard, useMediaQuery } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { Check, DocumentCopy, Folder, InfoFilled, WarningFilled } from '@element-plus/icons-vue'
import {
  activeWarnings,
  currentDatabaseMeta,
  currentTypeMeta,
  downloadCooldown,
  downloadError,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveInfraServices,
  form,
  isMobileOnly,
  loadPreview,
  loadPreviewFile,
  metaState,
  metadata,
  missingSources,
  preview,
  previewCooldown,
  previewError,
  previewFileCooldown,
  previewFileData,
  previewFileError,
  previewFilePath,
  previewFileState,
  previewState,
  removeModule,
  toRequest
} from '@/lib/store'
import { useCooldownView } from '@/lib/cooldown'
import { formatBytes, loc } from '@/lib/l10n'
import { formDetails } from '@/lib/fieldErrors'
import { formatStudioTabLabels, selectStudioKeyFiles } from '@/lib/slugify'
import { computeChangedLines } from '@/lib/diff'
import { splitNormalizedLines } from '@/lib/highlight'
import { sortPreviewTree, treeContainsFile } from '@/lib/treeSort'
import { hasClientValidationErrors } from '@/lib/validate'
import type { PreviewNode, PreviewWarning } from '@/api'
import CodeViewer from './CodeViewer.vue'
import FileTreePanel from './FileTreePanel.vue'
import RunStepsPanel from './RunStepsPanel.vue'

defineProps<{
  compactLayout: boolean
  slow: boolean
  invalidCount: number
}>()

const emit = defineEmits<{ closeAlert: [] }>()

const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })
const narrow = useMediaQuery('(max-width: 767px)')

const cmdMode = ref<'cli' | 'curl'>('cli')
const cmdCopied = ref(false)
const codeCopied = ref(false)
const treeOpen = ref(false)
const activeTab = ref<string>('steps')
const changedLines = ref<Set<number>>(new Set())

let cmdCopyTimer: ReturnType<typeof setTimeout> | undefined
let codeCopyTimer: ReturnType<typeof setTimeout> | undefined

const lastContentByPath = new Map<string, string>()
let pendingDiff: { path: string; prev: string } | null = null

/* ---------- 命令行条 ---------- */
const activeCommand = computed(() => (cmdMode.value === 'cli' ? effectiveCliCommand.value : effectiveCurlCommand.value))

async function copyCommand() {
  await copy(activeCommand.value)
  cmdCopied.value = true
  clearTimeout(cmdCopyTimer)
  cmdCopyTimer = setTimeout(() => (cmdCopied.value = false), 1500)
  ElMessage.success(t('studio.copied'))
}

/* ---------- 警告与提示 ---------- */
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
  if (w.code === 'MINIO_ADMIN_ENABLE_REQUIRED') return t('warn.minioAdmin')
  if (w.code === 'POWERJOB_APP_INIT_REQUIRED') return t('warn.powerjobInit')
  if (w.code === 'OBSERVABILITY_MEMORY_NOTICE') return t('warn.obsMemory')
  return loc(w.message, locale.value)
}

/* ---------- 桌面端下载 429 冷却提示与 aria-live ---------- */
const dlLive = ref('')
const { limited: dlLimited, text: dlRateText } = useCooldownView(downloadCooldown, downloadError, dlLive, t)
const dlRateMsg = computed(() => dlRateText.value + t('bar.idSep'))
const dlRateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))

/* ---------- 精选文件标签与目录树同步 ---------- */
const hasInfraSelected = computed(() => effectiveInfraServices.value.length > 0)
const featuredFiles = computed(() =>
  selectStudioKeyFiles(preview.value?.keyFiles ?? [], 4, { hasInfra: hasInfraSelected.value })
)

// 切换本地容器服务药丸时，若当前停留在无关代码文件（如 pom.xml / package.json），自动聚焦 docker-compose.yml 展示实时 Diff；
// 若用户已在查看 .env.example、mugsun-dialect.yml 或启动步骤，则尊重当前视角不强行抢焦点。
let pendingAutoFocusCompose = false
function isInfraRelatedTab(tab: string): boolean {
  return (
    tab === 'steps' ||
    tab === 'docker-compose.yml' ||
    tab === '.env.example' ||
    tab.endsWith('mugsun-dialect.yml')
  )
}

watch(
  () => effectiveInfraServices.value.join(','),
  (next, prev) => {
    if (prev === undefined || next === prev) return
    if (initializedTab && !isInfraRelatedTab(activeTab.value)) {
      pendingAutoFocusCompose = true
    }
  }
)

const displayFileTabs = computed<string[]>(() => {
  const base = [...featuredFiles.value]
  if (activeTab.value && activeTab.value !== 'steps' && !base.includes(activeTab.value)) {
    base.push(activeTab.value)
  }
  return base
})

const tabLabels = computed(() => formatStudioTabLabels(displayFileTabs.value))

function firstPreviewableInTree(nodes: readonly PreviewNode[]): string | null {
  for (const n of nodes) {
    if (n.type === 'file' && n.previewable !== false) return n.path
    if (n.children) {
      const hit = firstPreviewableInTree(n.children)
      if (hit) return hit
    }
  }
  return null
}

function selectFile(path: string, recordDiff = false) {
  activeTab.value = path
  if (narrow.value) treeOpen.value = false
  if (recordDiff) {
    const prev = lastContentByPath.get(path)
    pendingDiff = prev !== undefined ? { path, prev } : null
  } else {
    pendingDiff = null
    changedLines.value = new Set()
  }
  if (hasClientValidationErrors(toRequest(), metadata.value)) return
  void loadPreviewFile(path)
}

function selectStepsTab() {
  activeTab.value = 'steps'
  treeOpen.value = false
}

// 预览快照更新后：自动加载首选文件或无闪烁刷新当前查看文件（触发 Diff 高亮）
let initializedTab = false
watch(
  () => preview.value?.requestId,
  (reqId) => {
    if (!reqId || !preview.value) return
    if (initializedTab && activeTab.value === 'steps') {
      pendingAutoFocusCompose = false
      return
    }
    const tree = sortPreviewTree(preview.value.tree)
    const hasCompose =
      treeContainsFile(tree, 'docker-compose.yml') || preview.value.keyFiles.includes('docker-compose.yml')
    if (pendingAutoFocusCompose && hasCompose) {
      pendingAutoFocusCompose = false
      const alreadyHadCompose = lastContentByPath.has('docker-compose.yml')
      initializedTab = true
      selectFile('docker-compose.yml', alreadyHadCompose)
      return
    }
    pendingAutoFocusCompose = false
    const keepCurrent =
      initializedTab &&
      activeTab.value !== 'steps' &&
      (treeContainsFile(tree, activeTab.value) || preview.value.keyFiles.includes(activeTab.value))
    const target = keepCurrent ? activeTab.value : featuredFiles.value[0] || firstPreviewableInTree(tree)
    if (target) {
      initializedTab = true
      selectFile(target, keepCurrent)
    }
  },
  { immediate: true }
)

watch(previewFileData, (data) => {
  if (!data) return
  if (pendingDiff && pendingDiff.path === data.path) {
    changedLines.value = computeChangedLines(pendingDiff.prev, data.content)
    pendingDiff = null
  } else if (data.path !== activeTab.value) {
    changedLines.value = new Set()
  }
  lastContentByPath.set(data.path, data.content)
})

/* ---------- 预览与文件 429 冷却视图 ---------- */
const pvLive = ref('')
const { limited: pvLimited, text: pvRateText, button: pvRetryLabel } = useCooldownView(previewCooldown, previewError, pvLive, t)
const pvRetryIn = previewCooldown.remaining

const pfLive = ref('')
const { limited: pfLimited, text: pfRateText, button: pfRetryLabel } = useCooldownView(previewFileCooldown, previewFileError, pfLive, t)
const pfRetryIn = previewFileCooldown.remaining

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

/* ---------- 复制源码与状态栏元信息 ---------- */
async function copySource() {
  if (!previewFileData.value) return
  await copy(previewFileData.value.content)
  codeCopied.value = true
  clearTimeout(codeCopyTimer)
  codeCopyTimer = setTimeout(() => (codeCopied.value = false), 1500)
  ElMessage.success(t('studio.copied'))
}

const activeLineCount = computed(() => (previewFileData.value ? splitNormalizedLines(previewFileData.value.content).length : 0))

const statusLeft = computed(() => {
  if (activeTab.value === 'steps') {
    if (!preview.value) return t('studio.calculating')
    return t('studio.filesSize', {
      n: preview.value.summary.fileCount.toLocaleString(),
      size: formatBytes(preview.value.summary.estimatedZipBytes)
    })
  }
  if (previewFileData.value) {
    const lang = (previewFileData.value.language || 'TEXT').toUpperCase()
    const parts = [
      previewFileData.value.path,
      lang,
      t('studio.lines', { n: activeLineCount.value }),
      formatBytes(previewFileData.value.sizeBytes)
    ]
    return parts.join(' · ')
  }
  if (preview.value) {
    return t('studio.filesSize', {
      n: preview.value.summary.fileCount.toLocaleString(),
      size: formatBytes(preview.value.summary.estimatedZipBytes)
    })
  }
  return t('studio.calculating')
})

const syncSummary = computed(() => {
  if (!currentTypeMeta.value) return ''
  if (isMobileOnly.value) return `${shortTypeName.value} · ${form.appOptions.appSlug || 'mugsun-app'}`
  if (currentTypeMeta.value.supportsDatabase && shortDbName.value) {
    return `${shortTypeName.value} · ${shortDbName.value}`
  }
  return shortTypeName.value
})

const isSyncing = computed(() => previewState.value === 'loading' || previewFileState.value === 'loading')

const treeButtonText = computed(() =>
  preview.value
    ? t('studio.treeBtnCount', { n: preview.value.summary.fileCount.toLocaleString() })
    : t('studio.treeBtn')
)

defineExpose({ selectStepsTab })
</script>

<template>
  <section class="artifact" aria-label="Live artifact preview">
    <!-- 桌面端下载状态 / 校验报错 / 429 冷却条（不阻塞 52px 顶栏，不发生 Tooltip 遮挡） -->
    <div v-if="!compactLayout" class="action-region">
      <div v-if="invalidCount > 0" class="status-strip is-err">
        <el-alert
          type="error"
          :title="t('bar.invalid', { n: invalidCount })"
          show-icon
          :closable="true"
          class="inline-alert"
          @close="emit('closeAlert')"
        />
      </div>
      <div v-if="dlLimited" class="status-strip is-warn rate">
        <span>{{ dlRateMsg }}</span><span class="rid">{{ dlRateId }}</span>
      </div>
      <div v-else-if="slow" class="status-strip is-info" role="status">{{ t('bar.slow') }}</div>
      <div v-if="missingSources.length" class="status-strip is-warn" role="status">
        {{ t('sourcesNotReady', { sources: missingSources.join(', ') }) }}
      </div>
      <div class="sr-only" aria-live="polite">{{ dlLive }}</div>
    </div>

    <!-- 条件 1 行琥珀色告警条（置顶于右侧画布，冲突可一键化解） -->
    <div v-if="warnItems.length" class="warn-stack" role="region" :aria-label="t('warn.regionLabel')">
      <div v-for="w in warnItems" :key="w.code" class="amber-bar" :data-warning-code="w.code">
        <span class="amber-left">
          <el-icon :size="14" class="amber-ico" aria-hidden="true"><WarningFilled /></el-icon>
          <span class="amber-msg">{{ warningCopy(w) }}</span>
        </span>
        <button
          v-if="w.code === 'TRACK_UNSUPPORTED_DATABASE'"
          type="button"
          class="amber-btn"
          data-testid="fix-track-db-btn"
          @click="removeModule('track')"
        >
          {{ t('warn.actionRemoveTrack') }}
        </button>
        <button
          v-else-if="w.code === 'FLYWAY_MANUAL_INIT_REQUIRED'"
          type="button"
          class="amber-btn"
          data-testid="view-init-cmd-btn"
          @click="selectStepsTab"
        >
          {{ t('warn.actionViewInit') }}
        </button>
      </div>
    </div>

    <!-- 条件 1 行柔和提示条（方言降级 / Starter H2 / Redis Mock / Cloud 离线测试） -->
    <div v-if="infoItems.length" class="info-stack">
      <div v-for="w in infoItems" :key="w.code" class="info-bar" :data-warning-code="w.code">
        <el-icon :size="13" class="info-ico" aria-hidden="true"><InfoFilled /></el-icon>
        <span>{{ warningCopy(w) }}</span>
      </div>
    </div>

    <!-- 置顶 1 行 CLI | cURL 命令条（overflow-x: auto; white-space: pre，永不断词） -->
    <div class="cli-bar">
      <div class="cli-left">
        <div class="cli-mode" role="tablist" aria-label="Command mode">
          <button
            type="button"
            role="tab"
            class="mode-btn"
            :class="{ active: cmdMode === 'cli' }"
            :aria-selected="cmdMode === 'cli'"
            data-testid="studio-cmd-cli"
            @click="cmdMode = 'cli'"
          >
            {{ t('studio.cliTab') }}
          </button>
          <button
            type="button"
            role="tab"
            class="mode-btn"
            :class="{ active: cmdMode === 'curl' }"
            :aria-selected="cmdMode === 'curl'"
            data-testid="studio-cmd-curl"
            @click="cmdMode = 'curl'"
          >
            {{ t('studio.curlTab') }}
          </button>
        </div>

        <div class="cli-scroll">
          <code class="cli-cmd" data-testid="studio-cli-code"><span class="cmd-prompt" aria-hidden="true">$ </span>{{ activeCommand }}</code>
        </div>
      </div>

      <button type="button" class="mini-btn" data-testid="studio-copy-cmd-btn" @click="copyCommand">
        <el-icon :size="12" aria-hidden="true">
          <Check v-if="cmdCopied" />
          <DocumentCopy v-else />
        </el-icon>
        <span>{{ cmdCopied ? t('studio.copied') : t('studio.copyCmd') }}</span>
      </button>
    </div>

    <!-- 精选文件标签栏 + 启动步骤 Tab + 目录树切换 + 复制源码 -->
    <div class="file-tabs-bar">
      <div class="file-tabs" role="tablist">
        <button
          v-for="kf in displayFileTabs"
          :key="kf"
          type="button"
          role="tab"
          class="file-tab"
          :class="{ active: activeTab === kf }"
          :aria-selected="activeTab === kf"
          :title="kf"
          :data-key-file="kf"
          @click="selectFile(kf, false)"
        >
          {{ tabLabels.get(kf) ?? kf }}
        </button>

        <button
          type="button"
          role="tab"
          class="file-tab zh"
          :class="{ active: activeTab === 'steps' }"
          :aria-selected="activeTab === 'steps'"
          data-testid="tab-run-steps"
          @click="selectStepsTab"
        >
          {{ t('studio.tabSteps') }}
        </button>
      </div>

      <div class="file-actions">
        <button
          type="button"
          class="mini-btn tree-btn"
          :class="{ active: treeOpen }"
          :disabled="metaState !== 'ready' || !preview"
          :aria-expanded="treeOpen"
          data-testid="open-explore-btn"
          @click="treeOpen = !treeOpen"
        >
          <el-icon :size="13" aria-hidden="true"><Folder /></el-icon>
          <span>{{ treeButtonText }}</span>
        </button>

        <button
          v-if="activeTab !== 'steps'"
          type="button"
          class="mini-btn"
          :disabled="!previewFileData"
          data-testid="copy-code-btn"
          @click="copySource"
        >
          <el-icon :size="12" aria-hidden="true">
            <Check v-if="codeCopied" />
            <DocumentCopy v-else />
          </el-icon>
          <span>{{ codeCopied ? t('studio.copied') : t('studio.copyCode') }}</span>
        </button>
      </div>
    </div>

    <!-- 主内容区：可选内联目录树 + 语法高亮代码画布 或 启动步骤面板 -->
    <div class="canvas-body">
      <FileTreePanel
        v-if="treeOpen && preview"
        :tree="preview.tree"
        :selected-path="activeTab !== 'steps' ? activeTab : null"
        :request-id="preview.requestId"
        @select="(p) => selectFile(p, false)"
        @close="treeOpen = false"
      />

      <div v-if="!treeOpen || !narrow" class="canvas-main">
        <div v-if="previewState === 'error' && !preview && activeTab !== 'steps'" class="perr" :role="pvLimited ? undefined : 'alert'">
          <el-icon :size="24" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
          <p class="perr-text">{{ previewErrorText }}</p>
          <span v-if="previewError?.requestId" class="perr-rid">{{ t('preview.requestId', { id: previewError.requestId }) }}</span>
          <el-button size="small" :disabled="pvRetryIn > 0" @click="loadPreview()">
            {{ pvRetryIn > 0 ? pvRetryLabel : t('modules.retry') }}
          </el-button>
        </div>

        <div v-else-if="activeTab === 'steps'" class="steps-scroll">
          <RunStepsPanel />
        </div>

        <CodeViewer
          v-else
          :file-path="previewFilePath"
          :file-data="previewFileData"
          :state="previewFileState"
          :error="previewFileError"
          :changed-lines="changedLines"
          :limited="pfLimited"
          :rate-text="pfRateText"
          :retry-in="pfRetryIn"
          :retry-label="pfRetryLabel"
          @retry="previewFilePath && loadPreviewFile(previewFilePath)"
        />
      </div>
    </div>

    <!-- 底部 IDE 状态栏（30px） -->
    <div class="status-bar">
      <div class="status-left">
        <span class="status-path" :title="statusLeft" data-testid="studio-status-path">{{ statusLeft }}</span>
        <span v-if="activeTab !== 'steps' && changedLines.size > 0" class="diff-badge" data-testid="diff-badge">
          {{ t('studio.diffBadge', { n: changedLines.size }) }}
        </span>
      </div>
      <div class="status-right">
        <span v-if="previewState === 'error' && preview" class="stale-ind">
          {{ pvLimited ? `${t('preview.stale')} ${pvRateText}` : t('preview.stale') }}
        </span>
        <span v-else class="live-ind">
          <span class="live-dot" :class="{ syncing: isSyncing }" aria-hidden="true" />
          <span>{{ isSyncing ? t('studio.syncing') : t('studio.synced', { summary: syncSummary }) }}</span>
        </span>
      </div>
    </div>

    <div class="sr-only" aria-live="polite">{{ pvLive }} {{ pfLive }}</div>
  </section>
</template>

<style scoped>
.artifact {
  background: var(--bg);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

/* 状态与校验条 */
.action-region {
  flex: none;
}

.status-strip {
  padding: 7px 20px;
  font-size: 12px;
  line-height: 1.45;
  border-bottom: 1px solid var(--border);
}

.status-strip.is-err {
  padding: 6px 16px;
}

.inline-alert {
  padding: 6px 10px;
}

.status-strip.is-warn {
  background: var(--warn-bg);
  border-bottom-color: var(--warn-border);
  color: var(--warn-text);
}

.status-strip.is-info {
  background: var(--info-bg);
  border-bottom-color: var(--info-border);
  color: var(--info-text);
}

.rid {
  display: inline-block;
  white-space: nowrap;
}

/* 1 行琥珀色告警条 */
.warn-stack,
.info-stack {
  flex: none;
}

.amber-bar {
  padding: 7px 20px;
  background: var(--warn-bg);
  border-bottom: 1px solid var(--warn-border);
  color: var(--warn-text);
  font-size: 12px;
  line-height: 1.45;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.amber-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.amber-ico {
  flex: none;
}

.amber-msg {
  min-width: 0;
}

.amber-btn {
  appearance: none;
  border: 1px solid var(--warn-border);
  background: var(--bg);
  color: var(--warn-text);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.amber-btn:hover {
  border-color: var(--warn-text);
}

.info-bar {
  padding: 6px 20px;
  background: var(--info-bg);
  border-bottom: 1px solid var(--info-border);
  color: var(--info-text);
  font-size: 12px;
  line-height: 1.45;
  display: flex;
  align-items: center;
  gap: 7px;
}

.info-ico {
  flex: none;
}

/* 置顶 1 行 CLI | cURL 命令条 */
.cli-bar {
  height: 44px;
  flex: none;
  padding: 0 20px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.cli-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.cli-mode {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 5px;
  overflow: hidden;
  background: var(--bg);
  flex: none;
}

.mode-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 3px 8px;
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
  cursor: pointer;
  transition: background-color 0.12s, color 0.12s;
}

.mode-btn.active {
  background: var(--bg-muted);
  color: var(--text-1);
  font-weight: 600;
}

.cli-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  padding-right: 14px;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent 100%);
}

.cli-scroll::-webkit-scrollbar {
  display: none;
}

.cli-cmd {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-1);
  white-space: pre;
}

.cmd-prompt {
  color: var(--text-3);
  user-select: none;
  -webkit-user-select: none;
}

.mini-btn {
  appearance: none;
  height: 26px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  font-variant-numeric: tabular-nums;
  transition: border-color 0.14s, color 0.14s, background-color 0.14s;
}

.mini-btn:hover:not(:disabled) {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.mini-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tree-btn {
  background: var(--bg-subtle);
}

.tree-btn.active {
  border-color: var(--brand-accent);
  color: var(--brand-accent);
  background: var(--brand-soft);
}

/* 精选文件标签栏 */
.file-tabs-bar {
  height: 42px;
  flex: none;
  padding: 0 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--bg);
}

.file-tabs {
  display: flex;
  align-items: center;
  gap: 20px;
  height: 100%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  padding-right: 16px;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent 100%);
}

.file-tabs::-webkit-scrollbar {
  display: none;
}

.file-tab {
  appearance: none;
  border: 0;
  background: transparent;
  height: 100%;
  padding: 0;
  display: inline-flex;
  align-items: center;
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
  position: relative;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: color 0.14s;
}

.file-tab.zh {
  font-family: var(--sans);
  font-size: 13px;
}

.file-tab:hover {
  color: var(--text-1);
}

.file-tab.active {
  color: var(--text-1);
  font-weight: 600;
}

.file-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--brand-accent);
}

.file-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

/* 主体代码 / 目录树 / 启动步骤区域 */
.canvas-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.canvas-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.steps-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.perr {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--text-2);
  font-size: 13px;
}

.perr-text {
  margin: 0;
  max-width: 420px;
}

.err-icon {
  color: var(--el-color-danger);
}

.perr-rid {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
}

/* 底部 IDE 状态栏 */
.status-bar {
  height: 30px;
  flex: none;
  padding: 0 20px;
  background: var(--bg-subtle);
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.status-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.status-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-badge {
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--brand-accent);
  white-space: nowrap;
  flex: none;
}

.status-right {
  flex: none;
  display: flex;
  align-items: center;
}

.live-ind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
  font-family: var(--sans);
  font-size: 12px;
  white-space: nowrap;
}

.live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok-dot);
  flex: none;
}

.live-dot.syncing {
  background: var(--brand-accent);
}

.stale-ind {
  font-family: var(--sans);
  font-size: 12px;
  color: var(--warn-text);
}

@media (max-width: 639px) {
  .cli-bar,
  .status-bar,
  .amber-bar,
  .info-bar {
    padding-left: 14px;
    padding-right: 14px;
  }

  /* <640px 移动端：文件标签独占全宽横向滚动行，目录树与复制按钮折至紧凑第二行，永不裁切标签 */
  .file-tabs-bar {
    height: auto;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    padding: 0;
  }

  .file-tabs {
    height: 40px;
    padding: 0 20px 0 14px;
    gap: 16px;
    border-bottom: 1px solid var(--border-soft);
  }

  .file-actions {
    height: 36px;
    padding: 0 14px;
    justify-content: space-between;
    background: var(--bg-subtle);
  }

  .status-right {
    display: none;
  }
}
</style>
