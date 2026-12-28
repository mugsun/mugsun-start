<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard, useEventListener } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import {
  currentDatabaseMeta,
  currentTypeMeta,
  docsLinks,
  downloadCooldown,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveInfraServices,
  form,
  infraServicesMeta,
  isMobileOnly,
  loadPreviewFile,
  metaState,
  metadata,
  missingSources,
  preview,
  previewFileCooldown,
  previewFileData,
  previewFileError,
  previewFileState,
  toRequest
} from '@/lib/store'
import { useCooldownView } from '@/lib/cooldown'
import { formatBytes, loc } from '@/lib/l10n'
import { formatStudioTabLabels, selectStudioKeyFiles } from '@/lib/slugify'
import { computeChangedLines } from '@/lib/diff'
import { splitNormalizedLines } from '@/lib/highlight'
import { sortPreviewTree, treeContainsFile } from '@/lib/treeSort'
import { hasClientValidationErrors } from '@/lib/validate'
import { toQuery } from '@/lib/share'
import { localizedDocsUrl } from '@/lib/siteCookie'
import { joinEnumIds, sanitizeTemplateFileKey, trackEvent } from '@/lib/analytics'
import type { DownloadProgress, PreviewNode } from '@/api'
import CodeViewer from './CodeViewer.vue'
import FileTreePanel from './FileTreePanel.vue'
import RunStepsPanel from './RunStepsPanel.vue'

export type InspectorTab = 'code' | 'steps' | 'cli'

const props = defineProps<{
  dark: boolean
  generating: boolean
  downloadProgress?: DownloadProgress | null
  initialTab?: InspectorTab
}>()

const open = defineModel<boolean>({ required: true })

const emit = defineEmits<{
  download: []
  share: []
  closed: []
}>()

const { t, te, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const activeTab = ref<InspectorTab>('code')
const selectedFile = ref<string | null>(null)
const treeQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const changedLines = ref<Set<number>>(new Set())
const diffMode = ref<'none' | 'diff' | 'infra'>('none')
const cliCopied = ref(false)
const curlCopied = ref(false)
const fileCopied = ref(false)

let cliTimer: ReturnType<typeof setTimeout> | undefined
let curlTimer: ReturnType<typeof setTimeout> | undefined
let fileTimer: ReturnType<typeof setTimeout> | undefined

const lastContentByPath = new Map<string, string>()
let pendingDiff: { path: string; prev: string } | null = null

/* ---------- 元数据与归档摘要 ---------- */
const archiveFilename = computed(() => {
  const base = isMobileOnly.value
    ? form.baseDir.trim() || form.appOptions.appSlug.trim() || 'mugsun-app'
    : form.baseDir.trim() || form.artifactId.trim() || 'mugsun-demo'
  return `${base}.zip`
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

const footerSpec = computed(() => {
  const parts: string[] = []
  if (shortTypeName.value) parts.push(shortTypeName.value)
  if (currentTypeMeta.value?.supportsDatabase && shortDbName.value) parts.push(shortDbName.value)
  if (currentTypeMeta.value?.supportsModules) {
    for (const m of form.modules) {
      parts.push(`+${m === 'gis' ? 'GIS' : m === 'ai' ? 'AI' : m === 'track' ? 'Track' : m}`)
    }
    if (form.includeApp) parts.push('+App')
  }
  const enabledInfra = new Set(effectiveInfraServices.value)
  for (const svc of infraServicesMeta.value) {
    if (!enabledInfra.has(svc.id)) continue
    parts.push(`+${svc.id === 'minio' ? 'RustFS' : svc.badge.split(' ')[0]}`)
  }
  return parts.join(' · ')
})

const shareUrl = computed(() => {
  const qs = toQuery(toRequest(), metadata.value)
  const origin = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://start.mugsun.com/'
  return `${origin}?${qs}`
})

const startDocsHref = computed(() => {
  const base = docsLinks.value.start ?? `${docsLinks.value.home.replace(/\/+$/, '')}/start/`
  return localizedDocsUrl(base, locale.value)
})

/* ---------- 关键文件精选（最多 5 个，对齐 swiss-a-inspector.png） ---------- */
const hasInfraSelected = computed(() => effectiveInfraServices.value.length > 0)

const keyFileList = computed<string[]>(() => {
  const raw = preview.value?.keyFiles ?? []
  const picked = selectStudioKeyFiles(raw, 5, { hasInfra: hasInfraSelected.value })
  // 若目录树中存在 scripts/init-env.sh 且当前配额内有空位或已勾选容器，确保其展示在关键文件栏
  if (
    preview.value &&
    treeContainsFile(preview.value.tree, 'scripts/init-env.sh') &&
    !picked.includes('scripts/init-env.sh') &&
    picked.length < 5
  ) {
    picked.push('scripts/init-env.sh')
  }
  return picked
})

const keyFileLabels = computed(() => formatStudioTabLabels(keyFileList.value))

function keyFileTag(path: string): { text: string; accent?: boolean } {
  if (path === 'docker-compose.yml') {
    return hasInfraSelected.value ? { text: t('inspector.tagWired'), accent: true } : { text: 'Docker' }
  }
  if (path.endsWith('pom.xml')) return { text: 'Maven' }
  if (path.endsWith('mugsun-dialect.yml')) {
    const id = currentDatabaseMeta.value?.id
    if (id === 'postgresql') return { text: 'PG 16' }
    if (id === 'mysql') return { text: 'MySQL' }
    if (id === 'dameng') return { text: 'DM8' }
    return { text: 'YAML' }
  }
  if (path === '.env.example') return { text: t('inspector.tagEnv') }
  if (path.endsWith('init-env.sh')) return { text: '0755' }
  if (path.endsWith('compliance.ts')) return { text: t('inspector.tagCompliance') }
  if (path.endsWith('package.json')) return { text: 'npm' }
  if (path.endsWith('.yml') || path.endsWith('.yaml')) return { text: 'YAML' }
  if (path.endsWith('.ts') || path.endsWith('.json') || path.endsWith('.json5')) return { text: 'App' }
  return { text: '' }
}

/** 首次查看 docker-compose.yml 且用户已勾选本地容器时，用左栏金线标示本次增编服务块 */
function highlightSelectedInfraBlocks(content: string, infraIds: readonly string[]): Set<number> {
  const out = new Set<number>()
  if (!infraIds.length) return out
  const wantedKeys = new Set<string>()
  if (infraIds.includes('minio')) {
    wantedKeys.add('minio')
    wantedKeys.add('minio-init')
  }
  if (infraIds.includes('powerjob')) wantedKeys.add('powerjob-server')
  if (infraIds.includes('mailpit')) wantedKeys.add('mailpit')
  if (infraIds.includes('nacos')) wantedKeys.add('nacos')

  const lines = splitNormalizedLines(content)
  let inInclude = false
  let inServiceBlock = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (infraIds.includes('observability')) {
      if (/^include:\s*$/.test(line)) {
        inInclude = true
        out.add(i)
        continue
      }
      if (inInclude) {
        if (line.trim() === '' || /^[^\s#]/.test(line)) {
          inInclude = false
        } else {
          out.add(i)
          continue
        }
      }
    }
    const svcMatch = /^ {2}([a-z0-9_-]+):\s*$/.exec(line)
    if (svcMatch) {
      inServiceBlock = wantedKeys.has(svcMatch[1])
      if (inServiceBlock) out.add(i)
      continue
    }
    if (inServiceBlock) {
      if (/^[^\s]/.test(line)) {
        inServiceBlock = false
      } else if (line.trim() !== '') {
        out.add(i)
      }
    }
  }
  return out
}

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
  selectedFile.value = path
  if (recordDiff) {
    const prev = lastContentByPath.get(path)
    pendingDiff = prev !== undefined ? { path, prev } : null
  } else {
    pendingDiff = null
    changedLines.value = new Set()
    diffMode.value = 'none'
  }
  if (hasClientValidationErrors(toRequest(), metadata.value)) return
  void loadPreviewFile(path)
}

function loadInitialFile() {
  if (!preview.value) return
  const tree = sortPreviewTree(preview.value.tree)
  const keepCurrent =
    selectedFile.value &&
    (treeContainsFile(tree, selectedFile.value) || preview.value.keyFiles.includes(selectedFile.value))
  const target =
    hasInfraSelected.value &&
    (treeContainsFile(tree, 'docker-compose.yml') || preview.value.keyFiles.includes('docker-compose.yml')) &&
    !keepCurrent
      ? 'docker-compose.yml'
      : keepCurrent
        ? selectedFile.value!
        : keyFileList.value[0] || firstPreviewableInTree(tree)
  if (target) {
    const hadPrev = lastContentByPath.has(target)
    selectFile(target, hadPrev)
  }
}

watch(open, (isOpen) => {
  if (isOpen) {
    activeTab.value = props.initialTab ?? 'code'
    if (activeTab.value === 'code') {
      loadInitialFile()
    }
    void nextTick(() => closeBtnRef.value?.focus())
  } else {
    treeQuery.value = ''
  }
})

watch(activeTab, (tab) => {
  if (open.value && tab === 'code' && !selectedFile.value) {
    loadInitialFile()
  }
})

watch(
  () => preview.value?.requestId,
  (reqId) => {
    if (!reqId || !open.value || activeTab.value !== 'code') return
    loadInitialFile()
  }
)

watch(previewFileData, (data) => {
  if (!data) return
  if (pendingDiff && pendingDiff.path === data.path) {
    const diff = computeChangedLines(pendingDiff.prev, data.content)
    pendingDiff = null
    if (diff.size > 0) {
      changedLines.value = diff
      diffMode.value = 'diff'
    } else if (data.path === 'docker-compose.yml' && hasInfraSelected.value) {
      const infraLines = highlightSelectedInfraBlocks(data.content, effectiveInfraServices.value)
      changedLines.value = infraLines
      diffMode.value = infraLines.size > 0 ? 'infra' : 'none'
    } else {
      changedLines.value = new Set()
      diffMode.value = 'none'
    }
  } else if (data.path === 'docker-compose.yml' && hasInfraSelected.value) {
    const infraLines = highlightSelectedInfraBlocks(data.content, effectiveInfraServices.value)
    changedLines.value = infraLines
    diffMode.value = infraLines.size > 0 ? 'infra' : 'none'
  } else if (data.path !== selectedFile.value) {
    changedLines.value = new Set()
    diffMode.value = 'none'
  }
  lastContentByPath.set(data.path, data.content)
})

/* ---------- 文件预览 429 冷却与元信息 ---------- */
const pfLive = ref('')
const { limited: pfLimited, text: pfRateText, button: pfRetryLabel } = useCooldownView(previewFileCooldown, previewFileError, pfLive, t)
const pfRetryIn = previewFileCooldown.remaining

const lineCount = computed(() => (previewFileData.value ? splitNormalizedLines(previewFileData.value.content).length : 0))
const fileLang = computed(() => (previewFileData.value?.language || '').toUpperCase())

const footerRightText = computed(() => {
  const parts: string[] = []
  if (activeTab.value === 'code') {
    if (diffMode.value === 'infra' && changedLines.value.size > 0) {
      parts.push(t('inspector.diffLegendInfra'))
    } else if (diffMode.value === 'diff' && changedLines.value.size > 0) {
      parts.push(t('inspector.diffLegendChanged', { n: changedLines.value.size }))
    }
  }
  if (preview.value?.summary.estimatedZipBytes) {
    parts.push(formatBytes(preview.value.summary.estimatedZipBytes))
  }
  return parts.join(' · ')
})

/* ---------- 下载按钮与复制操作 ---------- */
const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)
const dlCooling = downloadCooldown.active
const dlCoolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') return t('bar.splicing')
  if (p?.phase === 'bundles' && p.total && p.total > 0) {
    const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
    return t('bar.cachingCompactPct', { pct })
  }
  return t('bar.generating')
})

async function copyCurrentFile() {
  if (!previewFileData.value) return
  await copy(previewFileData.value.content)
  fileCopied.value = true
  clearTimeout(fileTimer)
  fileTimer = setTimeout(() => (fileCopied.value = false), 1500)
  ElMessage.success(t('studio.copied'))
}

function switchTab(tab: InspectorTab) {
  activeTab.value = tab
  trackEvent('inspect_tab', {
    tab,
    file: tab === 'code' ? sanitizeTemplateFileKey(selectedFile.value) : 'none'
  })
}

function onUserSelectFile(path: string) {
  selectFile(path, false)
  trackEvent('inspect_tab', {
    tab: 'code',
    file: sanitizeTemplateFileKey(path)
  })
}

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

async function copyCurl() {
  await copy(effectiveCurlCommand.value)
  curlCopied.value = true
  clearTimeout(curlTimer)
  curlTimer = setTimeout(() => (curlCopied.value = false), 1500)
  ElMessage.success(t('studio.copied'))
}

function closeModal() {
  open.value = false
  void nextTick(() => emit('closed'))
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (!open.value || e.key !== 'Escape') return
  if (document.activeElement === searchInputRef.value && treeQuery.value !== '') {
    treeQuery.value = ''
    return
  }
  e.preventDefault()
  closeModal()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="insp-scrim"
      :class="{ 'is-dark': dark }"
      role="dialog"
      aria-modal="true"
      :aria-label="t('inspector.ariaLabel')"
      data-testid="inspector-modal"
      @click.self="closeModal"
    >
      <section class="inspector">
        <!-- 顶栏（54px）：归档名 + 3 枚编号编辑标签 + 复制 CLI / 下载 ZIP / ESC 关闭 -->
        <header class="insp-head">
          <div class="insp-left">
            <span class="insp-archive" data-clarity-mask="true">{{ archiveFilename }}</span>
            <nav class="insp-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                class="insp-tab"
                :class="{ active: activeTab === 'code' }"
                :aria-selected="activeTab === 'code'"
                data-testid="insp-tab-code"
                @click="switchTab('code')"
              >
                <span class="tab-no" aria-hidden="true">01</span>
                <span>{{ t('inspector.tabCode') }}</span>
              </button>
              <button
                type="button"
                role="tab"
                class="insp-tab"
                :class="{ active: activeTab === 'steps' }"
                :aria-selected="activeTab === 'steps'"
                data-testid="tab-run-steps"
                @click="switchTab('steps')"
              >
                <span class="tab-no" aria-hidden="true">02</span>
                <span>{{ t('inspector.tabSteps') }}</span>
              </button>
              <button
                type="button"
                role="tab"
                class="insp-tab"
                :class="{ active: activeTab === 'cli' }"
                :aria-selected="activeTab === 'cli'"
                data-testid="insp-tab-cli"
                @click="switchTab('cli')"
              >
                <span class="tab-no" aria-hidden="true">03</span>
                <span>{{ t('inspector.tabCli') }}</span>
              </button>
            </nav>
          </div>

          <div class="insp-right">
            <button type="button" class="btn-line hide-sm" data-testid="insp-copy-cli" @click="copyCli">
              {{ cliCopied ? t('studio.copied') : t('dock.copyCli') }}
            </button>
            <button
              type="button"
              class="btn-solid hide-sm"
              :disabled="blocked || dlCooling || generating"
              data-testid="insp-download-btn"
              @click="emit('download')"
            >
              {{ generating ? generatingLabel : dlCooling ? dlCoolLabel : t('dock.downloadFull') }}
            </button>
            <button ref="closeBtnRef" type="button" class="close-link" data-testid="close-inspector-btn" @click="closeModal">
              {{ t('inspector.closeEsc') }}
            </button>
          </div>
        </header>

        <!-- 01 源码与目录 -->
        <div v-if="activeTab === 'code'" class="insp-body">
          <aside class="tree-rail">
            <div class="tree-search">
              <div class="search-line">
                <input
                  ref="searchInputRef"
                  v-model="treeQuery"
                  type="text"
                  class="search-input"
                  :placeholder="t('studio.searchFilesPlaceholder')"
                  data-testid="tree-search-input"
                />
                <span v-if="preview?.summary.fileCount" class="search-count">
                  {{ preview.summary.fileCount.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN') }}
                </span>
              </div>
            </div>

            <div v-if="keyFileList.length && !treeQuery.trim()" class="keyfiles-block">
              <div class="tree-section-label">{{ t('inspector.keyFilesTitle') }}</div>
              <div class="keyfile-list">
                <button
                  v-for="path in keyFileList"
                  :key="path"
                  type="button"
                  class="t-row"
                  :class="{ active: selectedFile === path }"
                  :data-key-file="path"
                  :title="path"
                  @click="onUserSelectFile(path)"
                >
                  <span class="t-name">{{ keyFileLabels.get(path) ?? path }}</span>
                  <span
                    v-if="keyFileTag(path).text"
                    class="t-tag"
                    :class="{ accent: keyFileTag(path).accent }"
                  >
                    {{ keyFileTag(path).text }}
                  </span>
                </button>
              </div>
            </div>

            <div class="tree-section-label tree-sep">{{ t('inspector.treeTitle') }}</div>
            <FileTreePanel
              :tree="preview?.tree ?? []"
              :selected-path="selectedFile"
              :request-id="preview?.requestId"
              :query="treeQuery"
              @select="(p) => onUserSelectFile(p)"
            />
          </aside>

          <main class="code-pane">
            <div class="code-meta-bar">
              <span class="code-path" :title="selectedFile ?? ''" data-clarity-mask="true">{{ selectedFile || '' }}</span>
              <div class="code-info">
                <span v-if="previewFileData">
                  {{ [fileLang, t('studio.lines', { n: lineCount }), formatBytes(previewFileData.sizeBytes)].filter(Boolean).join(' · ') }}
                </span>
                <button
                  v-if="previewFileData"
                  type="button"
                  class="copy-inline"
                  data-testid="copy-code-btn"
                  @click="copyCurrentFile"
                >
                  {{ fileCopied ? t('studio.copied') : t('inspector.copyFile') }}
                </button>
              </div>
            </div>

            <CodeViewer
              :file-path="selectedFile"
              :file-data="previewFileData"
              :state="previewFileState"
              :error="previewFileError"
              :changed-lines="changedLines"
              :limited="pfLimited"
              :rate-text="pfRateText"
              :retry-in="pfRetryIn"
              :retry-label="pfRetryLabel"
              @retry="selectedFile && loadPreviewFile(selectedFile)"
            />
          </main>
        </div>

        <!-- 02 启动步骤 -->
        <div v-else-if="activeTab === 'steps'" class="insp-scroll-pane">
          <RunStepsPanel />
        </div>

        <!-- 03 CLI 与分享 -->
        <div v-else class="insp-scroll-pane">
          <div class="cli-pane" data-testid="inspector-cli-pane">
            <div class="cli-sec">
              <div class="cli-head">
                <h3 class="cli-title">{{ t('drawer.tabCli') }}</h3>
                <button type="button" class="btn-line" data-testid="insp-copy-cli-block" @click="copyCli">
                  {{ cliCopied ? t('studio.copied') : t('drawer.copy') }}
                </button>
              </div>
              <p class="cli-hint">{{ t('drawer.cliHint') }}</p>
              <div class="cli-box" tabindex="0" data-clarity-mask="true">
                <code data-testid="studio-cli-code"><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCliCommand }}</code>
              </div>
            </div>

            <div class="cli-sec">
              <div class="cli-head">
                <h3 class="cli-title">{{ t('drawer.tabCurl') }}</h3>
                <button type="button" class="btn-line" data-testid="insp-copy-curl-block" @click="copyCurl">
                  {{ curlCopied ? t('studio.copied') : t('drawer.copy') }}
                </button>
              </div>
              <p class="cli-hint">{{ t('drawer.curlHint') }}</p>
              <div class="cli-box" tabindex="0" data-clarity-mask="true">
                <code data-testid="studio-curl-code"><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCurlCommand }}</code>
              </div>
            </div>

            <div class="cli-sec">
              <div class="cli-head">
                <h3 class="cli-title">{{ t('inspector.shareTitle') }}</h3>
                <button type="button" class="btn-solid" data-testid="inspector-share-btn" @click="emit('share')">
                  {{ t('inspector.copyShareLink') }}
                </button>
              </div>
              <p class="cli-hint">{{ t('inspector.shareHint') }}</p>
              <div class="cli-box" tabindex="0" data-clarity-mask="true">
                <code data-testid="inspector-share-url">{{ shareUrl }}</code>
              </div>
            </div>

            <div class="cli-docs-row">
              <a
                class="cli-docs-link"
                :href="startDocsHref"
                target="_blank"
                rel="noopener"
                data-testid="inspector-start-docs-link"
              >
                {{ t('inspector.cliDocsLink') }} ↗
              </a>
            </div>
          </div>
        </div>

        <!-- 底部元信息脚栏（36px） -->
        <footer class="insp-foot">
          <span class="insp-foot-left">{{ footerSpec }}</span>
          <span v-if="footerRightText" class="insp-foot-right">{{ footerRightText }}</span>
        </footer>

        <div class="sr-only" aria-live="polite">{{ pfLive }}</div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.insp-scrim {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: var(--scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 48px;
}

.inspector {
  width: 100%;
  max-width: 1312px;
  height: 100%;
  max-height: 840px;
  background: var(--surface-modal);
  border: 1px solid var(--line-2);
  border-radius: 3px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
}

/* 暗色模式顶部复刻 docs.mugsun.com 日出微光发丝线 */
.insp-scrim.is-dark .inspector::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 1px;
  background: linear-gradient(90deg, rgba(255, 217, 160, 0.85), rgba(249, 144, 31, 0.5) 32%, transparent 74%);
  z-index: 2;
}

.insp-head {
  height: 54px;
  flex: none;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  background: var(--well);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.insp-left {
  display: flex;
  align-items: center;
  gap: 28px;
  height: 100%;
  min-width: 0;
}

.insp-archive {
  font-family: var(--mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  padding-right: 20px;
  border-right: 1px solid var(--line);
  white-space: nowrap;
}

.insp-tabs {
  display: flex;
  align-items: center;
  gap: 26px;
  height: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}

.insp-tabs::-webkit-scrollbar {
  display: none;
}

.insp-tab {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  height: 100%;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  color: var(--mute);
  cursor: pointer;
  white-space: nowrap;
  position: relative;
  transition: color 0.14s;
}

.insp-tab:hover {
  color: var(--ink);
}

.insp-tab.active {
  color: var(--ink);
  font-weight: 600;
}

.insp-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--accent-rule);
}

.tab-no {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
}

.insp-tab.active .tab-no {
  color: var(--sun-pale);
}

.insp-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.btn-line,
.btn-solid {
  appearance: none;
  height: 32px;
  border-radius: 3px;
  font-family: var(--sans);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.btn-line {
  padding: 0 12px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--ink);
  font-weight: 500;
}

.btn-line:hover {
  border-color: var(--ink);
}

.btn-solid {
  padding: 0 16px;
  border: 1px solid var(--btn-bg);
  background: var(--btn-bg);
  color: var(--btn-fg);
  font-weight: 600;
}

.btn-solid:hover:not(:disabled) {
  background: var(--btn-hover);
  border-color: var(--btn-hover);
}

.btn-solid:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.close-link {
  appearance: none;
  border: 0;
  border-left: 1px solid var(--line);
  background: transparent;
  margin-left: 6px;
  padding: 4px 0 4px 14px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  cursor: pointer;
  white-space: nowrap;
}

.close-link:hover {
  color: var(--ink);
}

/* 01 源码与目录双栏 */
.insp-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 284px minmax(0, 1fr);
}

.tree-rail {
  background: var(--well);
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.tree-search {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  flex: none;
}

.search-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid var(--line-2);
  padding-bottom: 5px;
}

.search-line:focus-within {
  border-bottom-color: var(--ink);
}

.search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  outline: none;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--ink);
}

.search-input::placeholder {
  color: var(--faint);
}

.search-count {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.keyfiles-block {
  flex: none;
}

.tree-section-label {
  padding: 12px 16px 6px;
  font-family: var(--mono);
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--faint);
  flex: none;
}

.tree-sep {
  border-top: 1px solid var(--line);
}

.keyfile-list {
  padding-bottom: 8px;
  display: flex;
  flex-direction: column;
}

.t-row {
  appearance: none;
  border: 0;
  background: transparent;
  width: 100%;
  padding: 6px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--mute);
  cursor: pointer;
  text-align: left;
  position: relative;
}

.t-row:hover {
  color: var(--ink);
  background: var(--code-hover-bg);
}

.t-row.active {
  color: var(--ink);
  font-weight: 500;
  background: var(--code-hover-bg);
}

.t-row.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 2px;
  background: var(--accent-rule);
}

.t-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.t-tag {
  font-size: 12px;
  color: var(--faint);
  flex: none;
}

.t-tag.accent {
  color: var(--sun-pale);
}

.code-pane {
  background: var(--surface-modal);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.code-meta-bar {
  height: 40px;
  flex: none;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-family: var(--mono);
  font-size: 12px;
}

.code-path {
  color: var(--ink);
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.code-info {
  display: inline-flex;
  align-items: center;
  gap: 18px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.copy-inline {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--sun-pale);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.copy-inline:hover {
  text-decoration: underline;
}

/* 02 启动步骤 & 03 CLI 与分享 滚动区 */
.insp-scroll-pane {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background: var(--surface-modal);
}

.cli-pane {
  padding: 28px 32px;
  max-width: 920px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.cli-sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 24px;
  border-bottom: 1px solid var(--line);
}

.cli-sec:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.cli-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.cli-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.cli-hint {
  margin: 0;
  font-size: 12px;
  color: var(--mute);
}

.cli-box {
  padding: 12px 14px;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--well);
  overflow-x: auto;
  scrollbar-width: thin;
}

.cli-box code {
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink);
  white-space: pre;
}

.cmd-prompt {
  color: var(--faint);
  user-select: none;
}

.cli-docs-row {
  margin-top: -12px;
}

.cli-docs-link {
  color: var(--sun-pale);
  text-decoration: none;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.cli-docs-link:hover {
  text-decoration: underline;
}

/* 底部元信息脚栏 */
.insp-foot {
  height: 36px;
  flex: none;
  padding: 0 24px;
  border-top: 1px solid var(--line);
  background: var(--well);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.insp-foot-left {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.insp-foot-right {
  color: var(--mute);
  white-space: nowrap;
  flex: none;
}

@media (max-width: 960px) {
  .insp-scrim {
    padding: 12px;
  }
  .insp-archive {
    display: none;
  }
  .insp-body {
    grid-template-columns: 220px minmax(0, 1fr);
  }
}

@media (max-width: 639px) {
  .insp-scrim {
    padding: 0;
  }
  .inspector {
    max-height: none;
    border-radius: 0;
    border: 0;
  }
  .insp-head {
    padding: 0 14px;
    gap: 10px;
  }
  .insp-left {
    gap: 12px;
  }
  .insp-tabs {
    gap: 16px;
  }
  .hide-sm {
    display: none;
  }
  .close-link {
    border-left: 0;
    margin-left: 0;
    padding-left: 0;
  }
  .insp-body {
    grid-template-columns: 1fr;
    grid-template-rows: 220px minmax(0, 1fr);
  }
  .tree-rail {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .code-meta-bar {
    padding: 0 14px;
  }
  .cli-pane {
    padding: 18px 16px;
  }
  .insp-foot {
    padding: 0 14px;
  }
  .insp-foot-right {
    display: none;
  }
}
</style>
