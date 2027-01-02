<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { DocumentCopy, TopRight, CircleCheck } from '@element-plus/icons-vue'
import {
  activeWarnings,
  currentTypeMeta,
  docsLinks,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveInfraServices,
  effectiveNextSteps,
  form,
  lastDownload
} from '@/lib/store'
import { loc, formatBytes } from '@/lib/l10n'
import { joinEnumIds, trackEvent } from '@/lib/analytics'
import { localizedDocsUrl } from '@/lib/siteCookie'
import RunStepsPanel from './RunStepsPanel.vue'

const props = withDefaults(defineProps<{
  narrow: boolean
  downloaded: boolean
  showSkills?: boolean
  downloadedType?: string
}>(), { showSkills: true, downloadedType: '' })
const open = defineModel<boolean>({ required: true })
const { t, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const skillsSkipped = ref(false)
const installSkills = 'npx skills add mugsun/mugsun-skills'
const firstPrompt = computed(() => t(`skills.prompt.${props.downloadedType || form.projectType}`))
watch(open, () => { skillsSkipped.value = false })

const cmdTab = ref<'cli' | 'curl'>('cli')
const gettingStartedHref = computed(() => localizedDocsUrl(docsLinks.value.gettingStarted, locale.value))

const stepCount = computed(() => {
  const ns = effectiveNextSteps.value
  return (locale.value.toLowerCase().startsWith('zh') ? ns.zh : ns.en).length
})

const downloadedBannerText = computed(() => {
  const info = lastDownload.value
  const hasSize = Boolean(info?.sizeBytes && info.sizeBytes > 0)
  if (info?.filename && info.mode === 'spliced-cached') {
    return hasSize
      ? t('drawer.splicedCachedBannerDetail', {
          file: info.filename,
          size: formatBytes(info.sizeBytes),
          n: stepCount.value
        })
      : t('drawer.splicedCachedBannerFile', { file: info.filename, n: stepCount.value })
  }
  if (info?.filename && info.mode === 'spliced-fetched') {
    return hasSize
      ? t('drawer.splicedFetchedBannerDetail', {
          file: info.filename,
          size: formatBytes(info.sizeBytes),
          n: stepCount.value
        })
      : t('drawer.splicedFetchedBannerFile', { file: info.filename, n: stepCount.value })
  }
  if (info?.filename && hasSize) {
    return t('drawer.downloadedBannerDetail', {
      file: info.filename,
      size: formatBytes(info.sizeBytes),
      n: stepCount.value
    })
  }
  if (info?.filename) {
    return t('drawer.downloadedBannerFile', { file: info.filename, n: stepCount.value })
  }
  return t('drawer.downloadedBanner', { n: stepCount.value })
})

async function copyText(val: string, kind: 'cli' | 'curl' | 'skills') {
  await copy(val)
  if (kind === 'cli') {
    trackEvent('copy_cli', {
      type: form.projectType || 'unknown',
      database: currentTypeMeta.value?.supportsDatabase ? (form.database || 'none') : 'none',
      modules: joinEnumIds(currentTypeMeta.value?.supportsModules ? form.modules : undefined),
      infra: joinEnumIds(effectiveInfraServices.value),
      includeApp: currentTypeMeta.value?.supportsAppAddon && form.includeApp ? 'true' : 'false'
    })
  }
  ElMessage.success(t('drawer.copied'))
}
</script>

<template>
  <el-drawer
    v-model="open"
    :title="t('drawer.title')"
    :direction="props.narrow ? 'btt' : 'rtl'"
    :size="props.narrow ? '86%' : '540px'"
    class="start-drawer"
    append-to-body
    destroy-on-close
  >
    <div class="drawer-body" data-testid="start-drawer-content">
      <div v-if="downloaded" class="dl-banner" role="status" data-testid="drawer-downloaded-banner" data-clarity-mask="true">
        <el-icon :size="15" aria-hidden="true"><CircleCheck /></el-icon>
        <span>{{ downloadedBannerText }}</span>
      </div>

      <section class="sec">
        <RunStepsPanel :compact="true" />
      </section>

      <section v-if="downloaded && showSkills && !skillsSkipped" class="skills" data-testid="skills-guide">
        <h3>{{ t('skills.title') }}</h3>
        <div v-for="(content, index) in [installSkills, firstPrompt]" :key="index">
          <div class="skills-line">
            <strong>{{ t(index ? 'skills.first' : 'skills.install') }}</strong>
            <button type="button" :data-testid="index ? 'copy-prompt' : 'copy-skills'" @click="copyText(content, 'skills')">
              {{ t('drawer.copy') }}
            </button>
          </div>
          <code>{{ content }}</code>
        </div>
        <button type="button" data-testid="skip-skills" @click="skillsSkipped = true">{{ t('skills.skip') }}</button>
      </section>

      <!-- CLI / cURL 底线双 Tab（overflow-x: auto; white-space: pre，永不 break-all） -->
      <section class="sec">
        <div class="tab-bar" role="tablist">
          <button
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: cmdTab === 'cli' }"
            :aria-selected="cmdTab === 'cli'"
            data-testid="drawer-tab-cli"
            @click="cmdTab = 'cli'"
          >
            {{ t('drawer.tabCli') }}
          </button>
          <button
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: cmdTab === 'curl' }"
            :aria-selected="cmdTab === 'curl'"
            data-testid="drawer-tab-curl"
            @click="cmdTab = 'curl'"
          >
            {{ t('drawer.tabCurl') }}
          </button>
        </div>

        <div v-show="cmdTab === 'cli'" class="tab-pane">
          <p class="cmd-hint">{{ t('drawer.cliHint') }}</p>
          <div class="cmd-row">
            <div class="cmd-scroll" tabindex="0" :aria-label="t('drawer.tabCli')" data-testid="cli-command-code" data-clarity-mask="true">
              <code><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCliCommand }}</code>
            </div>
            <button type="button" class="cmd-copy-btn" data-testid="copy-cli-btn" @click="copyText(effectiveCliCommand, 'cli')">
              <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
              <span>{{ t('drawer.copy') }}</span>
            </button>
          </div>
        </div>

        <div v-show="cmdTab === 'curl'" class="tab-pane">
          <p class="cmd-hint">{{ t('drawer.curlHint') }}</p>
          <div class="cmd-row">
            <div class="cmd-scroll" tabindex="0" :aria-label="t('drawer.tabCurl')" data-testid="curl-command-code" data-clarity-mask="true">
              <code><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCurlCommand }}</code>
            </div>
            <button type="button" class="cmd-copy-btn" data-testid="copy-curl-btn" @click="copyText(effectiveCurlCommand, 'curl')">
              <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
              <span>{{ t('drawer.copy') }}</span>
            </button>
          </div>
        </div>
      </section>

      <section v-if="activeWarnings.length" class="sec">
        <h3>{{ t('drawer.warningsTitle') }}</h3>
        <ul class="warn-list">
          <li v-for="w in activeWarnings" :key="w.code">{{ loc(w.message, locale) }}</li>
        </ul>
      </section>

      <section class="sec-foot">
        <a class="docs" :href="gettingStartedHref" target="_blank" rel="noopener">
          <span>{{ t('drawer.docs') }}</span>
          <el-icon aria-hidden="true"><TopRight /></el-icon>
        </a>
      </section>
    </div>
  </el-drawer>
</template>

<style scoped>
.drawer-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.dl-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-left: 2px solid var(--ok-text);
  background: var(--well);
  color: var(--ok-text);
  font-size: 13px;
  font-weight: 500;
}

.sec h3 {
  font-size: 13px;
  font-weight: 600;
  margin: 0 0 8px;
  color: var(--ink);
}

.tab-bar {
  display: flex;
  gap: 22px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 12px;
}

.tab-btn {
  appearance: none;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 0 0 8px;
  margin-bottom: -1px;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  color: var(--mute);
  cursor: pointer;
}

.tab-btn.active {
  border-bottom-color: var(--accent-rule);
  color: var(--ink);
  font-weight: 600;
}

.cmd-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--mute);
}

.cmd-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px 7px 12px;
  background: var(--well);
  border: 1px solid var(--line);
  border-radius: 3px;
  min-width: 0;
}

.cmd-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  white-space: pre;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink);
  scrollbar-width: thin;
  padding-right: 12px;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 14px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 14px), transparent 100%);
}

.cmd-scroll:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.cmd-prompt {
  color: var(--faint);
  user-select: none;
  -webkit-user-select: none;
}

.skills {
  padding: 17px 20px;
  border-left: 3px solid var(--sun);
  background: var(--well);
  color: var(--ink);
  line-height: 1.6;
  font-size: 13px;
}
.skills h3 { font-size: 16px; margin: 0; }
.skills-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}
.skills code { overflow-wrap: anywhere; color: var(--code-text); }
.skills button {
  border: 0;
  background: transparent;
  color: var(--warn-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  padding: 6px 0;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.skills > button { margin-top: 10px; }
.cmd-copy-btn {
  appearance: none;
  height: 26px;
  padding: 0 9px;
  border-radius: 3px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--ink);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.cmd-copy-btn:hover {
  border-color: var(--ink);
}

.warn-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--warn-text);
  line-height: 1.5;
}

.docs {
  color: var(--sun-pale);
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
}

.docs:hover {
  text-decoration: underline;
}
</style>
