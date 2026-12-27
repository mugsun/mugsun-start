<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDark, useToggle, useMediaQuery, useOnline, useEventListener, useClipboard, useDebounceFn } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { WarningFilled } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import enLocale from 'element-plus/es/locale/lang/en'
import AppHeader from './components/AppHeader.vue'
import ProjectTypeCards from './components/ProjectTypeCards.vue'
import ProjectForm from './components/ProjectForm.vue'
import DatabaseSelector from './components/DatabaseSelector.vue'
import ModuleList from './components/ModuleList.vue'
import StarterSelector from './components/StarterSelector.vue'
import InfraServiceSelector from './components/InfraServiceSelector.vue'
import AppOptionsForm from './components/AppOptionsForm.vue'
import BuiltInFooter from './components/BuiltInFooter.vue'
import StudioCanvas from './components/StudioCanvas.vue'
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
  starters,
  missingSources,
  loadMetadata,
  loadPreview,
  previewRequestKey,
  previewState,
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
const mobilePane = ref<'config' | 'studio'>('config')

// starter-service 形态下，若未勾选任何需要数据库的 Starter（如 MyBatis / Testcontainers），柔和弱化数据库区提示
const dbSectionDimmed = computed(() => {
  if (!currentTypeMeta.value?.supportsStarters) return false
  return !starters.value.some((s) => s.requiresDatabase && form.starters.includes(s.id))
})

applyQuery(location.search)
onMounted(() => {
  document.documentElement.lang = locale.value
  void loadMetadata()
})

// 合并去重：仅由单一 computed(metaState === 'ready' ? requestKey() : '') 驱动预览，
// 彻底根除首次挂载时 metaState 与 requestKey 双重触发 POST /api/v1/preview 的竞态取消。
const debouncedPreview = useDebounceFn(() => {
  if (metaState.value !== 'ready') return
  const key = requestKey()
  if (key === previewRequestKey.value && previewState.value === 'ready') return
  if (hasClientValidationErrors(toRequest(), metadata.value)) return
  void loadPreview()
}, 250)

watch(
  () => (metaState.value === 'ready' ? requestKey() : ''),
  (key, prevKey) => {
    if (!key) return
    if (!prevKey) {
      if (key !== previewRequestKey.value && !hasClientValidationErrors(toRequest(), metadata.value)) {
        void loadPreview()
      }
      return
    }
    debouncedPreview()
  },
  { immediate: true }
)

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
  if (invalidCount.value > 0) {
    if (compactLayout.value) mobilePane.value = 'config'
    return
  }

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
    if (compactLayout.value) mobilePane.value = 'config'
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
    <div class="app-shell" :class="{ 'is-compact': compactLayout }">
      <AppHeader
        :narrow="narrow"
        :compact-layout="compactLayout"
        :dark="isDark"
        :generating="generating"
        :download-progress="downloadProgress"
        @toggle-dark="toggleDark()"
        @share="share"
        @download="download"
      />

      <div v-if="!online" class="offline" role="alert">{{ t('offline') }}</div>

      <div v-if="metaState === 'error'" class="meta-error-wrap">
        <div class="meta-error" role="alert">
          <el-icon :size="28" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
          <p>{{ t('modules.loadError') }}</p>
          <el-button type="primary" @click="loadMetadata()">{{ t('modules.retry') }}</el-button>
        </div>
      </div>

      <div v-else-if="metaState === 'loading'" class="studio-loading">
        <aside class="rail-skeleton"><el-skeleton :rows="10" animated /></aside>
        <main class="canvas-skeleton"><el-skeleton :rows="12" animated /></main>
      </div>

      <template v-else>
        <!-- <1024px 移动端：顶部双段切换器（配置 | 预览与启动），解除 100vh 锁屏 -->
        <div v-if="compactLayout" class="mobile-switch-bar" data-testid="mobile-pane-switch">
          <div class="mobile-segmented" role="tablist">
            <button
              type="button"
              role="tab"
              class="mseg-btn"
              :class="{ active: mobilePane === 'config' }"
              :aria-selected="mobilePane === 'config'"
              data-testid="mobile-tab-config"
              @click="mobilePane = 'config'"
            >
              {{ t('studio.mobileTabConfig') }}
            </button>
            <button
              type="button"
              role="tab"
              class="mseg-btn"
              :class="{ active: mobilePane === 'studio' }"
              :aria-selected="mobilePane === 'studio'"
              data-testid="mobile-tab-studio"
              @click="mobilePane = 'studio'"
            >
              {{ t('studio.mobileTabPreview') }}
            </button>
          </div>
        </div>

        <main class="studio" :class="{ compact: compactLayout }">
          <!-- 左检查器栏（clamp(390px, 32vw, 456px)）：独立滚动 + 吸底静默内置能力条 -->
          <aside v-show="!compactLayout || mobilePane === 'config'" class="rail" data-testid="inspector-rail">
            <div class="rail-scroll">
              <ProjectTypeCards
                v-model="form.projectType"
                :types="activeProjectTypes"
                :planned-types="plannedProjectTypes"
                :future-extensions="futureExtensions"
                :loading="false"
              />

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
                  :dimmed="dbSectionDimmed"
                />

                <StarterSelector v-if="currentTypeMeta?.supportsStarters" />
                <ModuleList v-else ref="moduleListRef" />

                <InfraServiceSelector />
              </template>
            </div>

            <BuiltInFooter />
          </aside>

          <!-- 右实时产物工作室（1fr）：CLI条 + 精选源码标签 + 语法高亮 + 增量 Diff + 启动步骤 + 目录树 -->
          <div v-show="!compactLayout || mobilePane === 'studio'" class="studio-pane" data-testid="studio-pane">
            <StudioCanvas
              :compact-layout="compactLayout"
              :slow="slow"
              :invalid-count="invalidCount"
              @close-alert="invalidCount = 0"
            />
          </div>
        </main>
      </template>

      <!-- 仅 <1024px 展示 58px 精简底栏 -->
      <ActionBar
        v-if="compactLayout"
        :generating="generating"
        :slow="slow"
        :download-progress="downloadProgress"
        :invalid-count="invalidCount"
        @download="download"
        @share="share"
        @close-alert="invalidCount = 0"
      />

      <StartDrawer v-model="drawer" :narrow="narrow" :downloaded="downloaded" />
    </div>
  </el-config-provider>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: var(--bg);
}

.app-shell.is-compact {
  height: auto;
  min-height: 100vh;
  overflow: visible;
}

.offline {
  background: var(--warn-bg);
  color: var(--warn-text);
  border-bottom: 1px solid var(--warn-border);
  text-align: center;
  padding: 7px 16px;
  font-size: 12px;
  flex: none;
}

.meta-error-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 16px;
}

.meta-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
  background: var(--bg-rail);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 28px 32px;
  max-width: 440px;
}

.meta-error p {
  margin: 0;
  color: var(--text-2);
  font-size: 13px;
}

.err-icon {
  color: var(--el-color-danger);
}

.studio-loading {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(390px, 32vw, 456px) minmax(0, 1fr);
}

.rail-skeleton {
  background: var(--bg-rail);
  border-right: 1px solid var(--border);
  padding: 20px 22px;
}

.canvas-skeleton {
  background: var(--bg);
  padding: 20px 24px;
}

@media (max-width: 1023px) {
  .studio-loading {
    grid-template-columns: 1fr;
  }
  .rail-skeleton {
    border-right: 0;
  }
  .canvas-skeleton {
    display: none;
  }
}

/* 桌面端：calc(100vh - 52px) 黄金比例双屏工作室 */
.studio {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(390px, 32vw, 456px) minmax(0, 1fr);
  overflow: hidden;
}

.rail {
  background: var(--bg-rail);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.rail-scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 20px 14px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.studio-pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

/* 移动端 <1024px */
.mobile-switch-bar {
  position: sticky;
  top: 52px;
  z-index: 30;
  background: var(--bg);
  border-bottom: 1px solid var(--border);
  padding: 6px 14px;
}

.mobile-segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 3px;
  border-radius: 7px;
  background: var(--bg-muted);
  gap: 2px;
}

.mseg-btn {
  appearance: none;
  height: 30px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
}

.mseg-btn.active {
  background: var(--bg);
  border-color: var(--border);
  color: var(--text-1);
  font-weight: 600;
}

.studio.compact {
  display: block;
  overflow: visible;
  padding-bottom: 66px;
}

.studio.compact .rail {
  height: auto;
  border-right: 0;
  overflow: visible;
}

.studio.compact .rail-scroll {
  overflow: visible;
  padding: 16px 14px 20px;
}

.studio.compact .studio-pane {
  height: calc(100vh - 156px);
  min-height: 480px;
}
</style>
