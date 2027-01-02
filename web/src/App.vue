<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useColorMode, useMediaQuery, useOnline, useEventListener, useClipboard, useDebounceFn } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { WarningFilled } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import enLocale from 'element-plus/es/locale/lang/en'
import AppHeader from './components/AppHeader.vue'
import GuidedWizard from './components/GuidedWizard.vue'
import DbImpactCard from './components/DbImpactCard.vue'
import QuickPresets from './components/QuickPresets.vue'
import ProjectTypeCards from './components/ProjectTypeCards.vue'
import ProjectForm from './components/ProjectForm.vue'
import DatabaseSelector from './components/DatabaseSelector.vue'
import ModuleList from './components/ModuleList.vue'
import StarterSelector from './components/StarterSelector.vue'
import InfraServiceSelector from './components/InfraServiceSelector.vue'
import AppOptionsForm from './components/AppOptionsForm.vue'
import BuiltInFooter from './components/BuiltInFooter.vue'
import ActionBar from './components/ActionBar.vue'
import InspectorModal, { type InspectorTab } from './components/InspectorModal.vue'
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
import { fromQuery, toQuery } from './lib/share'
import { initAnalytics, joinEnumIds, setAnalyticsTags, trackEvent } from './lib/analytics'
import {
  isMugsunProdHost,
  parseThemeValue,
  readCookie,
  readStorageSafe,
  THEME_COOKIE_NAME,
  THEME_STORAGE_KEY,
  writeSharedCookie,
  writeStorageSafe,
  type SiteTheme
} from './lib/siteCookie'

const { t, locale } = useI18n()

const prodHost = isMugsunProdHost(typeof location !== 'undefined' ? location.hostname : '')
if (prodHost) {
  const cookieTheme = parseThemeValue(readCookie(THEME_COOKIE_NAME))
  if (cookieTheme) {
    writeStorageSafe(THEME_STORAGE_KEY, cookieTheme)
  } else if (readStorageSafe(THEME_STORAGE_KEY) === 'auto') {
    writeStorageSafe(THEME_STORAGE_KEY, 'dark')
  }
}

const colorMode = useColorMode({
  storageKey: THEME_STORAGE_KEY,
  initialValue: prodHost ? 'dark' : 'auto',
  modes: { dark: 'dark', light: 'light' }
})
const isDark = computed(() => colorMode.value === 'dark')
function toggleDark() {
  const next: SiteTheme = isDark.value ? 'light' : 'dark'
  colorMode.value = next
  writeSharedCookie(THEME_COOKIE_NAME, next)
}
const narrow = useMediaQuery('(max-width: 639px)')
const online = useOnline()
const { copy } = useClipboard({ legacy: true })
const epLocale = computed(() => (locale.value === 'en' ? enLocale : zhCn))

const formRef = ref<InstanceType<typeof ProjectForm>>()
const standalonePrimaryRef = ref<InstanceType<typeof AppOptionsForm>>()
const standaloneComplianceRef = ref<InstanceType<typeof AppOptionsForm>>()
const moduleListRef = ref<InstanceType<typeof ModuleList>>()

const generating = ref(false)
const slow = ref(false)
const downloadProgress = ref<DownloadProgress | null>(null)
const invalidCount = ref(0)
const drawer = ref(false)
const downloaded = ref(false)
const downloadedType = ref('')
const showSkills = ref(true)
const modeKey = 'mugsun-start-mode'
function initialExpertMode() {
  try { return localStorage.getItem(modeKey) === 'expert' } catch { return false }
}
const expert = ref(initialExpertMode())
function setExpert(value: boolean) {
  expert.value = value
  try { localStorage.setItem(modeKey, value ? 'expert' : 'guided') } catch { /* Private browsing */ }
}
watch(metadata, (m) => {
  if (m && Object.keys(fromQuery(location.search, m)).length) expert.value = true
}, { once: true })
const inspectorOpen = ref(false)
const inspectorTab = ref<InspectorTab>('code')
let lastInspectorOpener: HTMLElement | null = null

const mastheadStamp = computed(() => {
  const m = metadata.value
  if (!m) return ''
  if (isMobileOnly.value) {
    return t('masthead.stampMobile', { catalog: m.catalogVersion, app: m.platform.appVersion })
  }
  return t('masthead.stamp', {
    catalog: m.catalogVersion,
    java: m.platform.javaVersion,
    boot: m.platform.springBootVersion
  })
})

// starter-service 形态下，若未勾选任何需要数据库的 Starter（如 MyBatis / Testcontainers），柔和弱化数据库区提示
const dbSectionDimmed = computed(() => {
  if (!currentTypeMeta.value?.supportsStarters) return false
  return !starters.value.some((s) => s.requiresDatabase && form.starters.includes(s.id))
})

watch(
  isDark,
  (dark) => {
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', dark ? '#070707' : '#ffffff')
  },
  { immediate: true }
)

applyQuery(location.search)

function syncAnalyticsTags() {
  setAnalyticsTags({
    site: 'mugsun-start',
    lang: locale.value.toLowerCase().startsWith('en') ? 'en' : 'zh',
    theme: isDark.value ? 'dark' : 'light',
    project_type: form.projectType || 'unknown',
    database: currentTypeMeta.value?.supportsDatabase ? (form.database || 'none') : 'none'
  })
}

watch(
  [locale, isDark, () => form.projectType, () => form.database, () => currentTypeMeta.value?.supportsDatabase],
  () => syncAnalyticsTags()
)

onMounted(() => {
  document.documentElement.lang = locale.value
  initAnalytics()
  syncAnalyticsTags()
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
  () => requestKey(),
  () => {
    if (invalidCount.value > 0) invalidCount.value = 0
  }
)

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

function openInspector(tab: InspectorTab = 'code') {
  lastInspectorOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  inspectorTab.value = tab
  inspectorOpen.value = true
  trackEvent('inspect_open', {
    type: form.projectType || 'unknown',
    database: currentTypeMeta.value?.supportsDatabase ? (form.database || 'none') : 'none'
  })
}

function onInspectorClosed() {
  lastInspectorOpener?.focus()
  lastInspectorOpener = null
}

function openGuide(fromDownload = false) {
  downloaded.value = fromDownload
  inspectorOpen.value = false
  drawer.value = true
}

async function download() {
  if (generating.value || metaState.value !== 'ready' || missingSources.value.length > 0 || !beginDownload()) return

  let bad = 0
  if (isMobileOnly.value) {
    const pBad = (await standalonePrimaryRef.value?.validateAll()) ?? 0
    const cBad = (await standaloneComplianceRef.value?.validateAll()) ?? 0
    const dirBad = (await formRef.value?.validateAll()) ?? 0
    bad = pBad + cBad + dirBad
  } else {
    const topBad = (await formRef.value?.validateAll()) ?? 0
    const addonBad =
      currentTypeMeta.value?.supportsAppAddon && form.includeApp
        ? ((await moduleListRef.value?.validateAddon()) ?? 0)
        : 0
    bad = topBad + addonBad
  }
  invalidCount.value = bad
  if (invalidCount.value > 0) {
    expert.value = true
    inspectorOpen.value = false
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
    trackEvent('download_zip', {
      type: req.projectType,
      database: currentTypeMeta.value?.supportsDatabase ? (req.database || 'none') : 'none',
      modules: joinEnumIds(req.modules),
      infra: joinEnumIds(req.infraServices),
      includeApp: req.includeApp ? 'true' : 'false',
      method: outcome.mode
    })
    downloadedType.value = req.projectType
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
    expert.value = true
    invalidCount.value = n
    inspectorOpen.value = false
    void (async () => {
      if (isMobileOnly.value) {
        const fp = (await standalonePrimaryRef.value?.focusFirstServerError()) ?? false
        const fc = !fp ? ((await standaloneComplianceRef.value?.focusFirstServerError()) ?? false) : true
        if (!fp && !fc) await formRef.value?.focusFirstServerError()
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
  const req = toRequest()
  const qs = toQuery(req, metadata.value)
  const url = `${location.origin}${location.pathname}?${qs}`
  history.replaceState(null, '', url)
  await copy(url)
  trackEvent('share_config', {
    type: req.projectType,
    database: currentTypeMeta.value?.supportsDatabase ? (req.database || 'none') : 'none',
    infra: joinEnumIds(req.infraServices)
  })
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
    <div class="page-shell">
      <AppHeader :narrow="narrow" :dark="isDark" @toggle-dark="toggleDark()" />

      <div v-if="!online" class="offline" role="alert">{{ t('offline') }}</div>

      <div v-if="metaState === 'error'" class="meta-error-wrap">
        <div class="meta-error" role="alert">
          <el-icon :size="24" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
          <p>{{ t('modules.loadError') }}</p>
          <button type="button" class="retry-solid" @click="loadMetadata()">{{ t('modules.retry') }}</button>
        </div>
      </div>

      <div v-else-if="metaState === 'loading'" class="sheet-loading">
        <div class="sheet-loading-in">
          <el-skeleton :rows="8" animated />
          <el-skeleton :rows="8" animated />
        </div>
      </div>

      <template v-else>
        <!-- 2. Editorial Masthead + Plain Typographic Preset Index -->
        <section class="masthead">
          <div class="masthead-in">
            <div class="masthead-top">
              <h1 class="page-title">{{ t('masthead.title') }}</h1>
              <span v-if="mastheadStamp" class="spec-stamp">{{ mastheadStamp }}</span>
            </div>
            <div class="mode-switch" role="group" :aria-label="t('guide.mode')">
              <button type="button" data-testid="mode-guided" :aria-pressed="!expert" @click="setExpert(false)">
                {{ t('guide.guided') }} <small>{{ t('guide.novice') }}</small>
              </button>
              <button type="button" data-testid="mode-expert" :aria-pressed="expert" @click="setExpert(true)">
                {{ t('guide.expert') }} <small>{{ t('guide.sheet') }}</small>
              </button>
            </div>
            <QuickPresets v-if="expert" />
          </div>
        </section>

        <!-- 3. 2-Column Architectural Specification Sheet（中线齐平连接顶线与底坞） -->
        <main class="sheet-wrap">
          <GuidedWizard
            v-if="metadata"
            v-show="!expert"
            v-model:show-skills="showSkills"
            :meta="metadata"
            :active="!expert"
            @expert="setExpert(true)"
          />
          <!-- Keep the shared fields mounted so both modes use the same validation on download. -->
          <div v-show="expert" class="sheet" data-testid="spec-sheet">
            <!-- LEFT COLUMN -->
            <section class="col-left">
              <ProjectTypeCards
                v-model="form.projectType"
                :types="activeProjectTypes"
                :planned-types="plannedProjectTypes"
                :future-extensions="futureExtensions"
                :loading="false"
              />

              <template v-if="isMobileOnly">
                <AppOptionsForm ref="standalonePrimaryRef" :standalone="true" section="primary" />
              </template>

              <template v-else>
                <ProjectForm ref="formRef" />

                <DatabaseSelector
                  v-if="currentTypeMeta?.supportsDatabase"
                  v-model="form.database"
                  :databases="databases"
                  :dimmed="dbSectionDimmed"
                />

                <DbImpactCard v-if="expert && currentTypeMeta?.supportsDatabase" :non-native-only="true" />
                <!-- starter-service 勾选 cloud Starter 时，05 本地容器（Nacos 3）落于左栏 03 下方 -->
                <InfraServiceSelector v-if="currentTypeMeta?.supportsStarters" />
              </template>
            </section>

            <!-- RIGHT COLUMN -->
            <section class="col-right">
              <template v-if="isMobileOnly">
                <AppOptionsForm ref="standaloneComplianceRef" :standalone="true" section="compliance">
                  <template #extra-identity>
                    <ProjectForm ref="formRef" />
                  </template>
                </AppOptionsForm>
              </template>

              <template v-else-if="currentTypeMeta?.supportsStarters">
                <StarterSelector />
              </template>

              <template v-else>
                <ModuleList ref="moduleListRef" />
                <InfraServiceSelector />
                <BuiltInFooter />
              </template>
            </section>
          </div>
        </main>
      </template>

      <!-- 4. Grounded Warm-Stone / Obsidian Bottom Action Dock -->
      <ActionBar
        :narrow="narrow"
        :generating="generating"
        :slow="slow"
        :download-progress="downloadProgress"
        :invalid-count="invalidCount"
        @download="download"
        @inspect="openInspector"
        @close-alert="invalidCount = 0"
      />

      <!-- 5. Full-Canvas Swiss Inspector Modal（01 源码与目录 | 02 启动步骤 | 03 CLI 与分享） -->
      <InspectorModal
        v-model="inspectorOpen"
        :dark="isDark"
        :generating="generating"
        :download-progress="downloadProgress"
        :initial-tab="inspectorTab"
        @download="download"
        @share="share"
        @closed="onInspectorClosed"
      />

      <!-- 6. Post-Download Getting Started Drawer -->
      <StartDrawer v-model="drawer" :narrow="narrow" :downloaded="downloaded" :downloaded-type="downloadedType" :show-skills="showSkills" />
    </div>
  </el-config-provider>
</template>

<style scoped>
.page-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}

.offline {
  background: var(--well);
  color: var(--warn-text);
  border-bottom: 1px solid var(--line);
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
  padding: 40px 16px;
}

.meta-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  text-align: center;
  background: var(--well);
  border: 1px solid var(--line-2);
  border-radius: 3px;
  padding: 28px 32px;
  max-width: 440px;
}

.meta-error p {
  margin: 0;
  color: var(--mute);
  font-size: 13px;
}

.err-icon {
  color: var(--danger);
}

.retry-solid {
  appearance: none;
  height: 36px;
  padding: 0 20px;
  border-radius: 3px;
  border: 1px solid var(--btn-bg);
  background: var(--btn-bg);
  color: var(--btn-fg);
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.sheet-loading {
  flex: 1;
  display: flex;
  justify-content: center;
  padding: 40px 32px;
}

.sheet-loading-in {
  width: 100%;
  max-width: 1080px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 48px;
}

/* 2. Editorial Masthead */
.masthead {
  flex: none;
  display: flex;
  justify-content: center;
  padding: 14px 32px 0;
}

.masthead-in {
  width: 100%;
  max-width: 1080px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line-2);
}

.mode-switch {
  display: flex;
  gap: 20px;
  margin-top: 8px;
}
.mode-switch button {
  appearance: none;
  background: transparent;
  color: var(--faint);
  font: 600 14px/1.4 var(--sans);
  text-align: left;
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 3px 0;
  cursor: pointer;
}
.mode-switch button[aria-pressed="true"] { border-color: var(--sun); color: var(--ink); }
.mode-switch small { font-weight: 400; font-size: 12px; color: var(--faint); margin-left: 4px; }
@media (max-width: 530px) {
  .mode-switch small { display: block; margin: 0; }
}
.masthead-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
}

.page-title {
  margin: 0;
  font-size: 32px;
  font-weight: 600;
  letter-spacing: -0.025em;
  line-height: 1.15;
  color: var(--ink);
}

.spec-stamp {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--faint);
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}

/* 3. Two-Column Architectural Specification Sheet */
.sheet-wrap {
  flex: 1;
  display: flex;
  justify-content: center;
  padding: 0 32px;
}

.sheet {
  width: 100%;
  max-width: 1080px;
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.col-left {
  padding: 20px 48px 18px 0;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
}

.col-right {
  padding: 20px 0 18px 48px;
  display: flex;
  flex-direction: column;
  gap: 22px;
  min-width: 0;
}

@media (max-width: 959px) {
  .sheet {
    grid-template-columns: 1fr;
  }
  .col-left {
    padding: 28px 0 28px;
    border-right: 0;
    border-bottom: 1px solid var(--line);
    gap: 28px;
  }
  .col-right {
    padding: 28px 0 32px;
    gap: 28px;
  }
  .sheet-loading-in {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 639px) {
  .masthead {
    padding: 20px 16px 0;
  }
  .masthead-in {
    padding-bottom: 14px;
  }
  .page-title {
    font-size: 24px;
  }
  .sheet-wrap {
    padding: 0 16px;
  }
  .col-left {
    padding: 22px 0 24px;
    gap: 24px;
  }
  .col-right {
    padding: 22px 0 28px;
    gap: 24px;
  }
}
</style>
