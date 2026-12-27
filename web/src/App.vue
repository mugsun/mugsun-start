<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDark, useToggle, useMediaQuery, useOnline, useEventListener, useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { WarningFilled } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import enLocale from 'element-plus/es/locale/lang/en'
import AppHeader from './components/AppHeader.vue'
import ProjectTypeCards from './components/ProjectTypeCards.vue'
import ProjectForm from './components/ProjectForm.vue'
import DatabaseSelector from './components/DatabaseSelector.vue'
import DeliveryOptions from './components/DeliveryOptions.vue'
import ModuleList from './components/ModuleList.vue'
import StarterSelector from './components/StarterSelector.vue'
import AppOptionsForm from './components/AppOptionsForm.vue'
import WarningsBanner from './components/WarningsBanner.vue'
import PreviewTree from './components/PreviewTree.vue'
import ExploreModal from './components/ExploreModal.vue'
import ActionBar from './components/ActionBar.vue'
import StartDrawer from './components/StartDrawer.vue'
import { api, ApiError, isAbort } from './api'
import { generateErrorMessage } from './lib/errors'
import {
  form,
  metadata,
  metaState,
  activeProjectTypes,
  plannedProjectTypes,
  futureExtensions,
  currentTypeMeta,
  isMobileOnly,
  showAppOptions,
  databases,
  deliveryOptionsMeta,
  missingSources,
  activeWarnings,
  loadMetadata,
  applyQuery,
  toRequest,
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
const online = useOnline()
const { copy } = useClipboard({ legacy: true })
const epLocale = computed(() => (locale.value === 'en' ? enLocale : zhCn))

const formRef = ref<InstanceType<typeof ProjectForm>>()
const appFormRef = ref<InstanceType<typeof AppOptionsForm>>()
const generating = ref(false)
const slow = ref(false)
const invalidCount = ref(0)
const drawer = ref(false)
const downloaded = ref(false)
const guideAvailable = ref(false)
const exploreOpen = ref(false)
const exploreTargetPath = ref<string | null>(null)

applyQuery(location.search)
onMounted(() => {
  document.documentElement.lang = locale.value
  void loadMetadata()
})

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
  const topBad = (await formRef.value?.validateAll()) ?? 0
  const appBad = showAppOptions.value ? ((await appFormRef.value?.validateAll()) ?? 0) : 0
  invalidCount.value = topBad + appBad
  if (invalidCount.value > 0) return

  generating.value = true
  slow.value = false
  const slowTimer = setTimeout(() => (slow.value = true), 10_000)
  try {
    const r = await api.generate(toRequest(), { locale: locale.value })
    const url = URL.createObjectURL(r.blob)
    const a = Object.assign(document.createElement('a'), { href: url, download: r.fileName })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    downloadError.value = null
    guideAvailable.value = true
    openGuide(true)
  } catch (e) {
    if (isAbort(e)) return
    handleGenerateError(e)
  } finally {
    clearTimeout(slowTimer)
    generating.value = false
    slow.value = false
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
      const focusedTop = (await formRef.value?.focusFirstServerError()) ?? false
      if (!focusedTop && showAppOptions.value) await appFormRef.value?.focusFirstServerError()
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
    <main class="page">
      <div class="title">
        <h1>{{ t('title') }}</h1>
        <p>{{ t('subtitle') }}</p>
      </div>

      <div v-if="metaState === 'error'" class="meta-error" role="alert">
        <el-icon :size="32" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
        <p>{{ t('modules.loadError') }}</p>
        <el-button type="primary" @click="loadMetadata()">{{ t('modules.retry') }}</el-button>
      </div>

      <template v-else>
        <ProjectTypeCards
          v-model="form.projectType"
          :types="activeProjectTypes"
          :planned-types="plannedProjectTypes"
          :future-extensions="futureExtensions"
          :loading="metaState === 'loading'"
        />

        <div v-if="missingSources.length" class="source-warn" role="status">
          {{ t('sourcesNotReady', { sources: missingSources.join(', ') }) }}
        </div>

        <WarningsBanner :warnings="activeWarnings" />

        <div v-if="metaState === 'loading'" class="cols">
          <div class="sk-box"><el-skeleton :rows="6" animated /></div>
          <div class="sk-box"><el-skeleton :rows="6" animated /></div>
        </div>

        <div v-else class="cols">
          <section class="col left" aria-labelledby="h-info">
            <h2 id="h-info">{{ t('info.title') }}</h2>

            <h3 class="sub">{{ isMobileOnly ? t('info.mobileDir') : t('info.meta') }}</h3>
            <ProjectForm ref="formRef" />

            <template v-if="currentTypeMeta?.supportsDatabase">
              <h3 class="sub">{{ t('info.database') }}</h3>
              <DatabaseSelector v-model="form.database" :databases="databases" />
            </template>

            <template v-if="currentTypeMeta?.supportsDeliveryOptions && deliveryOptionsMeta.length">
              <h3 class="sub">{{ t('info.delivery') }}</h3>
              <DeliveryOptions v-model="form.deliveryOptions" :options="deliveryOptionsMeta" />
            </template>
          </section>

          <section class="col right" aria-labelledby="h-right">
            <template v-if="isMobileOnly">
              <h2 id="h-right">{{ t('app.sectionMain') }}</h2>
              <div class="addon-panel standalone">
                <AppOptionsForm ref="appFormRef" :standalone="true" />
              </div>
            </template>

            <template v-else-if="currentTypeMeta?.supportsStarters">
              <h2 id="h-right">{{ t('starters.title') }}</h2>
              <StarterSelector />
            </template>

            <template v-else>
              <h2 id="h-right">{{ t('modules.title') }}</h2>
              <ModuleList />

              <section v-if="currentTypeMeta?.supportsAppAddon" class="addon-card" aria-labelledby="h-app-addon">
                <label class="addon-head">
                  <div class="addon-text">
                    <h3 id="h-app-addon">{{ t('app.addonTitle') }}</h3>
                    <p>{{ t('app.addonDesc') }}</p>
                  </div>
                  <el-switch
                    v-model="form.includeApp"
                    :aria-label="t('app.addonTitle')"
                    data-testid="include-app-toggle"
                  />
                </label>
                <div v-if="form.includeApp" class="addon-body" data-testid="addon-app-form">
                  <AppOptionsForm ref="appFormRef" :standalone="false" />
                </div>
              </section>
            </template>
          </section>
        </div>

        <PreviewTree class="pv" @explore="openExplore" />
      </template>
    </main>

    <ActionBar
      :narrow="narrow"
      :generating="generating"
      :slow="slow"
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
.page { max-width: 1200px; margin: 0 auto; padding: 28px var(--gutter) 144px; }
.title h1 { font-size: 28px; font-weight: 600; margin: 0 0 6px; line-height: 1.3; }
.title p { margin: 0 0 22px; color: var(--el-text-color-secondary); }
.cols { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 24px; align-items: start; }
@media (max-width: 1023px) { .cols { grid-template-columns: minmax(0, 1fr); } }
.col { min-width: 0; }
.col h2 { font-size: 18px; font-weight: 600; margin: 0 0 14px; }
.sub { font-size: 14px; font-weight: 600; margin: 20px 0 10px; color: var(--el-text-color-primary); }
.left .sub:first-of-type { margin-top: 0; }
.pv { margin-top: 24px; }
.sk-box { padding: 18px; border-radius: 12px; background: var(--card-bg); }
.meta-error {
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
  background: var(--card-bg);
  border-radius: 12px;
  padding: 24px;
}
.meta-error p { margin: 0; color: var(--el-text-color-regular); max-width: 420px; }
.err-icon { color: var(--el-color-danger); }
.offline { background: var(--warn-bg); color: var(--warn-text); border-bottom: 1px solid var(--warn-border); text-align: center; padding: 8px 16px; font-size: 14px; }
.source-warn { margin-bottom: 16px; padding: 10px 14px; border-radius: 10px; background: var(--warn-bg); border: 1px solid var(--warn-border); color: var(--warn-text); font-size: 13px; }
.addon-card {
  margin-top: 20px;
  border-radius: 12px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color);
  padding: 14px 16px;
}
.addon-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; cursor: pointer; }
.addon-text h3 { margin: 0 0 2px; font-size: 15px; font-weight: 600; color: var(--el-text-color-primary); }
.addon-text p { margin: 0; font-size: 13px; color: var(--el-text-color-secondary); line-height: 1.5; }
.addon-body { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--el-border-color-lighter); }
.addon-panel.standalone { padding: 16px; border-radius: 12px; background: var(--card-bg); border: 1px solid var(--el-border-color-lighter); }
@media (max-width: 639px) { .page { padding-top: 20px; padding-bottom: 160px; } .title h1 { font-size: 22px; } }
</style>
