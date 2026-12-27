<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDark, useToggle, useMediaQuery, useOnline, useEventListener, useClipboard, useDebounceFn } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { WarningFilled } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import enLocale from 'element-plus/es/locale/lang/en'
import AppHeader from './components/AppHeader.vue'
import QuickPresets from './components/QuickPresets.vue'
import ProjectTypeCards from './components/ProjectTypeCards.vue'
import ProjectForm from './components/ProjectForm.vue'
import DatabaseSelector from './components/DatabaseSelector.vue'
import ModuleList from './components/ModuleList.vue'
import StarterSelector from './components/StarterSelector.vue'
import AppOptionsForm from './components/AppOptionsForm.vue'
import WorkspacePanel from './components/WorkspacePanel.vue'
import ExploreModal from './components/ExploreModal.vue'
import ActionBar from './components/ActionBar.vue'
import StartDrawer from './components/StartDrawer.vue'
import { api, apiBase, usingMock, ApiError, isAbort, type DownloadProgress } from './api'
import { generateErrorMessage } from './lib/errors'
import { runDownloadFlow } from './lib/download'
import { hasClientValidationErrors } from './lib/validate'
import {
  form,
  metadata,
  metaState,
  activeProjectTypes,
  plannedProjectTypes,
  futureExtensions,
  currentTypeMeta,
  isMobileOnly,
  databases,
  missingSources,
  loadMetadata,
  loadPreview,
  requestKey,
  applyQuery,
  toRequest,
  applyOverlayResult,
  applyPreparedResult,
  setFallbackDownloadInfo,
  applyServerErrors,
  beginDownload,
  downloadError,
  onDownloadRateLimited
} from './lib/store'
import { toQuery } from './lib/share'

const { t, locale } = useI18n()
const isDark = useDark({ storageKey: 'start-mugsun-theme', valueLight: 'light' })
const toggleDark = useToggle(isDark)
const narrow = useMediaQuery('(max-width: 639px)')
const compactLayout = useMediaQuery('(max-width: 1023px)')
const online = useOnline()
const { copy } = useClipboard({ legacy: true })
const epLocale = computed(() => (locale.value === 'en' ? enLocale : zhCn))

const formRef = ref<InstanceType<typeof ProjectForm>>()
const standaloneAppRef = ref<InstanceType<typeof AppOptionsForm>>()
const moduleListRef = ref<InstanceType<typeof ModuleList>>()

const generating = ref(false)
const slow = ref(false)
const downloadProgress = ref<DownloadProgress | null>(null)
const invalidCount = ref(0)
const drawer = ref(false)
const downloaded = ref(false)
const guideAvailable = ref(false)
const exploreOpen = ref(false)
const exploreTargetPath = ref<string | null>(null)

const footerBaseline = computed(() => {
  const p = metadata.value?.platform
  if (!p) return ''
  return t('footerBaseline', { core: p.mugsunCoreVersion, boot: p.springBootVersion, java: p.javaVersion })
})

applyQuery(location.search)
onMounted(() => {
  document.documentElement.lang = locale.value
  void loadMetadata()
})

// 首页移除底部目录树后，由根组件统一驱动实时目录与文件规模预览（防抖 280ms）
// 若前端已检测到字段格式/关键字非法，则跳过静默预览，避免浏览器控制台出现预期内的 HTTP 400 噪音
const debouncedPreview = useDebounceFn(() => {
  if (hasClientValidationErrors(toRequest(), metadata.value)) return
  void loadPreview()
}, 280)

watch(requestKey, () => {
  if (metaState.value === 'ready') debouncedPreview()
})
watch(
  metaState,
  (s) => {
    if (s === 'ready') void loadPreview()
  },
  { immediate: true }
)

function openExplore(path?: string) {
  exploreTargetPath.value = path ?? null
  exploreOpen.value = true
}

function openGuide(fromDownload = false) {
  downloaded.value = fromDownload
  drawer.value = true
}

async function download() {
  if (generating.value || metaState.value !== 'ready' || missingSources.value.length > 0 || !beginDownload()) return

  let bad = 0
  if (isMobileOnly.value) {
    const appBad = (await standaloneAppRef.value?.validateAll()) ?? 0
    const dirBad = (await formRef.value?.validateAll()) ?? 0
    bad = appBad + dirBad
  } else {
    const topBad = (await formRef.value?.validateAll()) ?? 0
    const addonBad = currentTypeMeta.value?.supportsAppAddon && form.includeApp ? ((await moduleListRef.value?.validateAddon()) ?? 0) : 0
    bad = topBad + addonBad
  }
  invalidCount.value = bad
  if (invalidCount.value > 0) return

  generating.value = true
  slow.value = false
  downloadProgress.value = null
  const req = toRequest()
  const key = JSON.stringify(req)
  try {
    const outcome = await runDownloadFlow(req, locale.value, {
      api,
      apiBase,
      usingMock,
      onSlowChange: (v) => (slow.value = v),
      onProgress: (p) => (downloadProgress.value = p),
      onPrepared: (res) => applyPreparedResult(key, res)
    })
    if (outcome.overlay) {
      applyOverlayResult(key, outcome.overlay, outcome.mode, outcome.sizeBytes)
    } else if (outcome.prepared) {
      applyPreparedResult(key, outcome.prepared, outcome.mode)
    } else if (outcome.mode === 'legacy-fallback') {
      setFallbackDownloadInfo(outcome.filename, outcome.sizeBytes)
    }
    downloadError.value = null
    guideAvailable.value = true
    openGuide(true)
  } catch (e) {
    if (isAbort(e)) return
    handleGenerateError(e)
  } finally {
    generating.value = false
    slow.value = false
    downloadProgress.value = null
  }
}

function handleGenerateError(e: unknown) {
  const err = e instanceof ApiError ? e : null
  if (err?.code === 'RATE_LIMITED') {
    onDownloadRateLimited(err)
    return
  }
  const n = applyServerErrors(err)
  if (n) {
    invalidCount.value = n
    void (async () => {
      if (isMobileOnly.value) {
        const focusedApp = (await standaloneAppRef.value?.focusFirstServerError()) ?? false
        if (!focusedApp) await formRef.value?.focusFirstServerError()
      } else {
        const focusedTop = (await formRef.value?.focusFirstServerError()) ?? false
        if (!focusedTop && form.includeApp) await moduleListRef.value?.focusFirstAddonServerError()
      }
    })()
    return
  }
  const message = generateErrorMessage(err, t, locale.value)
  ElMessage({ type: 'error', message, duration: 6000, showClose: true })
}

async function share() {
  const qs = toQuery(toRequest(), metadata.value)
  const url = `${location.origin}${location.pathname}?${qs}`
  history.replaceState(null, '', url)
  await copy(url)
  ElMessage.success(t('bar.shared'))
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    void download()
  }
})
</script>

<template>
  <el-config-provider :locale="epLocale">
    <AppHeader :narrow="narrow" :dark="isDark" @toggle-dark="toggleDark()" />
    <div v-if="!online" class="offline" role="alert">{{ t('offline') }}</div>

    <div class="page-shell">
      <div class="hero-grid-bg" aria-hidden="true" />
      <main class="page" :class="{ 'has-mobile-bar': compactLayout }">
        <div class="hero">
          <h1>{{ t('title') }}</h1>
          <p>{{ t('subtitle') }}</p>
        </div>

        <div v-if="metaState === 'error'" class="meta-error" role="alert">
          <el-icon :size="30" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
          <p>{{ t('modules.loadError') }}</p>
          <el-button type="primary" @click="loadMetadata()">{{ t('modules.retry') }}</el-button>
        </div>

        <template v-else>
          <QuickPresets v-if="metaState === 'ready'" />

          <div v-if="metaState === 'loading'" class="workbench">
            <div class="sk-box"><el-skeleton :rows="8" animated /></div>
            <div class="sk-box"><el-skeleton :rows="6" animated /></div>
          </div>

          <div v-else class="workbench">
            <!-- 左栏（61%）：1 / 2 / 3 极简分步流，以 1px 细分割线建立层级 -->
            <div class="steps-col">
              <!-- Step 1: 项目形态 -->
              <ProjectTypeCards
                v-model="form.projectType"
                :types="activeProjectTypes"
                :planned-types="plannedProjectTypes"
                :future-extensions="futureExtensions"
                :loading="false"
              />

              <!-- Step 2: 命名与数据库（或 mobile-app 基础信息 + 折叠第 3 步） -->
              <section class="step-section" aria-labelledby="h-step2">
                <div class="step-head">
                  <span class="step-num" aria-hidden="true">2</span>
                  <h2 id="h-step2">{{ isMobileOnly ? t('step.s2Mobile') : t('step.s2') }}</h2>
                </div>

                <template v-if="isMobileOnly">
                  <AppOptionsForm ref="standaloneAppRef" :standalone="true">
                    <template #extra-identity>
                      <ProjectForm ref="formRef" />
                    </template>
                  </AppOptionsForm>
                </template>

                <template v-else>
                  <ProjectForm ref="formRef" />
                  <DatabaseSelector
                    v-if="currentTypeMeta?.supportsDatabase"
                    v-model="form.database"
                    :databases="databases"
                  />
                </template>
              </section>

              <!-- Step 3: 扩展功能（fullstack/backend）或 Starter 选择（starter-service） -->
              <section v-if="!isMobileOnly" class="step-section">
                <StarterSelector v-if="currentTypeMeta?.supportsStarters" />
                <ModuleList v-else ref="moduleListRef" />
              </section>
            </div>

            <!-- 右栏（39%）：桌面端 Sticky 工作台（摘要 + 冲突一键化解 + CTA + 3 步跑起来 + 关键文件） -->
            <WorkspacePanel
              :compact-layout="compactLayout"
              :generating="generating"
              :slow="slow"
              :download-progress="downloadProgress"
              :invalid-count="invalidCount"
              :show-guide="guideAvailable && !drawer"
              @download="download"
              @share="share"
              @explore="openExplore"
              @guide="openGuide(false)"
              @close-alert="invalidCount = 0"
            />
          </div>

          <footer v-if="footerBaseline" class="page-footer">
            <span>{{ footerBaseline }}</span>
          </footer>
        </template>
      </main>
    </div>

    <!-- 仅平板/移动端 (<1024px) 展示底部吸底操作条；桌面端已由右侧 Sticky 工作台承接 -->
    <ActionBar
      v-if="compactLayout"
      :generating="generating"
      :slow="slow"
      :download-progress="downloadProgress"
      :invalid-count="invalidCount"
      :show-guide="guideAvailable && !drawer"
      @download="download"
      @share="share"
      @explore="openExplore()"
      @guide="openGuide(false)"
      @close-alert="invalidCount = 0"
    />

    <ExploreModal v-model="exploreOpen" :initial-path="exploreTargetPath" />
    <StartDrawer v-model="drawer" :narrow="narrow" :downloaded="downloaded" />
  </el-config-provider>
</template>

<style scoped>
.page-shell {
  position: relative;
  overflow-x: clip;
}
/* 顶部极淡 24px 工程点阵渐隐背景（纯 CSS，0 图片、0 JS） */
.hero-grid-bg {
  position: absolute;
  inset: 0 0 auto 0;
  height: 240px;
  pointer-events: none;
  z-index: 0;
  background-image: radial-gradient(var(--grid-dot) 1px, transparent 1px);
  background-size: 24px 24px;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, transparent 100%);
}
.page {
  position: relative;
  z-index: 1;
  max-width: var(--page-max);
  margin: 0 auto;
  padding: 20px var(--gutter) 44px;
}
.page.has-mobile-bar { padding-bottom: 148px; }

.hero { margin-bottom: 16px; }
.hero h1 {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.025em;
  margin: 0 0 4px;
  line-height: 1.3;
  color: var(--text);
}
.hero p {
  margin: 0;
  font-size: 14px;
  color: var(--text-2);
  line-height: 1.5;
}

.workbench {
  display: grid;
  grid-template-columns: minmax(0, 1.56fr) minmax(348px, 1fr);
  gap: 32px;
  align-items: start;
}
@media (max-width: 1023px) {
  .workbench { grid-template-columns: minmax(0, 1fr); gap: 24px; }
}

.steps-col { min-width: 0; }
.step-section {
  margin-top: 22px;
  padding-top: 22px;
  border-top: 1px solid var(--border);
}
.step-head { display: flex; align-items: center; gap: 9px; margin-bottom: 12px; }
.step-num {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--brand-tint);
  border: 1px solid var(--brand-border);
  color: var(--link);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.step-head h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text); line-height: 1.4; }

.sk-box { padding: 18px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border); }
.meta-error {
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 24px;
}
.meta-error p { margin: 0; color: var(--text-2); max-width: 420px; }
.err-icon { color: var(--el-color-danger); }
.offline {
  background: var(--warn-bg);
  color: var(--warn-text);
  border-bottom: 1px solid var(--warn-border);
  text-align: center;
  padding: 8px 16px;
  font-size: 13px;
}

.page-footer {
  margin-top: 36px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
}

@media (max-width: 639px) {
  .page { padding-top: 16px; }
  .hero h1 { font-size: 21px; }
}
</style>
