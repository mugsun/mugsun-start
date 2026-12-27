<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { DocumentCopy, TopRight, CircleCheck } from '@element-plus/icons-vue'
import {
  activeWarnings,
  docsLinks,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveNextSteps,
  lastDownload
} from '@/lib/store'
import { loc, formatBytes } from '@/lib/l10n'
import RunStepsPanel from './RunStepsPanel.vue'

const props = defineProps<{ narrow: boolean; downloaded: boolean }>()
const open = defineModel<boolean>({ required: true })
const { t, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const cmdTab = ref<'cli' | 'curl'>('cli')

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

async function copyText(val: string) {
  await copy(val)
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
      <div v-if="downloaded" class="dl-banner" role="status" data-testid="drawer-downloaded-banner">
        <el-icon :size="16" aria-hidden="true"><CircleCheck /></el-icon>
        <span>{{ downloadedBannerText }}</span>
      </div>

      <section class="sec">
        <RunStepsPanel :compact="true" />
      </section>

      <!-- CLI / cURL 双 Tab 切换（overflow-x: auto; white-space: pre，绝不 break-all 断参数） -->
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
            <div class="cmd-scroll" tabindex="0" :aria-label="t('drawer.tabCli')" data-testid="cli-command-code">
              <code><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCliCommand }}</code>
            </div>
            <button type="button" class="cmd-copy-btn" data-testid="copy-cli-btn" @click="copyText(effectiveCliCommand)">
              <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
              <span>{{ t('drawer.copy') }}</span>
            </button>
          </div>
        </div>

        <div v-show="cmdTab === 'curl'" class="tab-pane">
          <p class="cmd-hint">{{ t('drawer.curlHint') }}</p>
          <div class="cmd-row">
            <div class="cmd-scroll" tabindex="0" :aria-label="t('drawer.tabCurl')" data-testid="curl-command-code">
              <code><span class="cmd-prompt" aria-hidden="true">$ </span>{{ effectiveCurlCommand }}</code>
            </div>
            <button type="button" class="cmd-copy-btn" data-testid="copy-curl-btn" @click="copyText(effectiveCurlCommand)">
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
        <a class="docs" :href="docsLinks.gettingStarted" target="_blank" rel="noopener">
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
  gap: 18px;
}

.dl-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--ok-bg);
  border: 1px solid var(--ok-border);
  color: var(--ok-text);
  font-size: 13px;
  font-weight: 500;
}

.sec h3 {
  font-size: 13px;
  font-weight: 600;
  margin: 0 0 8px;
  color: var(--text-1);
}

.tab-bar {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 6px;
  background: var(--bg-muted);
  margin-bottom: 10px;
}

.tab-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  padding: 4px 12px;
  border-radius: 5px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
}

.tab-btn.active {
  background: var(--bg);
  border-color: var(--border);
  color: var(--text-1);
  font-weight: 600;
}

.cmd-hint {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--text-2);
}

/* Flex 排布命令滚动框与复制按钮，长命令绝不滚到按钮下方发生文字遮挡 */
.cmd-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px 7px 12px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  border-radius: 6px;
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
  color: var(--text-1);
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
  color: var(--text-3);
  user-select: none;
  -webkit-user-select: none;
}

.cmd-copy-btn {
  appearance: none;
  height: 26px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-2);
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
  border-color: var(--border-hover);
  color: var(--text-1);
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
  color: var(--brand-accent);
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
