<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { DocumentCopy, TopRight, CircleCheck, Check } from '@element-plus/icons-vue'
import {
  activeWarnings,
  currentDatabaseMeta,
  currentTypeMeta,
  docsLinks,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveNextSteps,
  lastDownload
} from '@/lib/store'
import { loc, formatBytes } from '@/lib/l10n'
import { parseRunStep } from '@/lib/slugify'

const props = defineProps<{ narrow: boolean; downloaded: boolean }>()
const open = defineModel<boolean>({ required: true })
const { t, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const cmdTab = ref<'cli' | 'curl'>('cli')
const copiedStep = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

const reqSummary = computed(() => (currentTypeMeta.value?.requirements ?? []).join(' · '))

const steps = computed(() => {
  const ns = effectiveNextSteps.value
  const list = locale.value.toLowerCase().startsWith('zh') ? ns.zh : ns.en
  return list.map(parseRunStep)
})

const downloadedBannerText = computed(() => {
  const info = lastDownload.value
  const hasSize = Boolean(info?.sizeBytes && info.sizeBytes > 0)
  if (info?.filename && info.mode === 'spliced-cached') {
    return hasSize
      ? t('drawer.splicedCachedBannerDetail', {
          file: info.filename,
          size: formatBytes(info.sizeBytes),
          n: steps.value.length
        })
      : t('drawer.splicedCachedBannerFile', { file: info.filename, n: steps.value.length })
  }
  if (info?.filename && info.mode === 'spliced-fetched') {
    return hasSize
      ? t('drawer.splicedFetchedBannerDetail', {
          file: info.filename,
          size: formatBytes(info.sizeBytes),
          n: steps.value.length
        })
      : t('drawer.splicedFetchedBannerFile', { file: info.filename, n: steps.value.length })
  }
  if (info?.filename && hasSize) {
    return t('drawer.downloadedBannerDetail', {
      file: info.filename,
      size: formatBytes(info.sizeBytes),
      n: steps.value.length
    })
  }
  if (info?.filename) {
    return t('drawer.downloadedBannerFile', { file: info.filename, n: steps.value.length })
  }
  return t('drawer.downloadedBanner', { n: steps.value.length })
})

const initCommand = computed(() => {
  const db = currentDatabaseMeta.value
  return db?.initScriptRequired && db.initCommandHint ? loc(db.initCommandHint, locale.value) : ''
})

async function copyText(val: string) {
  await copy(val)
  ElMessage.success(t('drawer.copied'))
}

async function copySingleStep(val: string, idx: number) {
  await copy(val)
  copiedStep.value = idx
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedStep.value = null), 1500)
  ElMessage.success(t('drawer.copied'))
}

async function copyAll() {
  const lines = steps.value.filter((s) => s.copyable).map((s) => s.command)
  await copy((lines.length ? lines : steps.value.map((s) => s.command)).join('\n'))
  ElMessage.success(t('drawer.copied'))
}
</script>

<template>
  <el-drawer
    v-model="open"
    :title="t('drawer.title')"
    :direction="props.narrow ? 'btt' : 'rtl'"
    :size="props.narrow ? '86%' : '520px'"
    class="start-drawer"
    append-to-body
  >
    <div class="drawer-body" data-testid="start-drawer-content">
      <div v-if="downloaded" class="dl-banner" role="status" data-testid="drawer-downloaded-banner">
        <el-icon :size="16" aria-hidden="true"><CircleCheck /></el-icon>
        <span>{{ downloadedBannerText }}</span>
      </div>

      <section v-if="reqSummary" class="sec">
        <h3>{{ t('drawer.env') }}</h3>
        <p class="env-line">{{ reqSummary }}</p>
      </section>

      <section class="sec">
        <div class="sec-head">
          <h3>{{ t('drawer.nextSteps', { n: steps.length }) }}</h3>
          <button type="button" class="text-btn" @click="copyAll">{{ t('drawer.copyAllSteps') }}</button>
        </div>
        <ol class="step-list">
          <li v-for="(s, idx) in steps" :key="idx" class="step-row">
            <span class="step-idx" aria-hidden="true">{{ idx + 1 }}</span>
            <div class="step-content">
              <code :class="{ prose: !s.copyable }"><span v-if="s.copyable" class="cmd-prompt" aria-hidden="true">$ </span>{{ s.command }}</code>
              <span v-if="s.note" class="step-note">{{ s.note }}</span>
            </div>
            <button
              v-if="s.copyable"
              type="button"
              class="copy-ico"
              :aria-label="`${t('drawer.copy')} ${idx + 1}`"
              @click="copySingleStep(s.command, idx)"
            >
              <el-icon :size="13" aria-hidden="true">
                <Check v-if="copiedStep === idx" />
                <DocumentCopy v-else />
              </el-icon>
            </button>
          </li>
        </ol>
      </section>

      <section v-if="initCommand" class="sec">
        <div class="sec-head">
          <h3>{{ t('db.initHintLabel') }}</h3>
          <button type="button" class="text-btn" @click="copyText(initCommand)">{{ t('drawer.copy') }}</button>
        </div>
        <pre class="cmd-pre"><code>{{ initCommand }}</code></pre>
      </section>

      <!-- CLI / cURL 双 Tab 切换 -->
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
          <div class="cmd">
            <pre class="cmd-pre" tabindex="0" :aria-label="t('drawer.tabCli')" data-testid="cli-command-code"><code>{{ effectiveCliCommand }}</code></pre>
            <el-button size="small" class="copy" :icon="DocumentCopy" data-testid="copy-cli-btn" @click="copyText(effectiveCliCommand)">
              {{ t('drawer.copy') }}
            </el-button>
          </div>
        </div>

        <div v-show="cmdTab === 'curl'" class="tab-pane">
          <p class="cmd-hint">{{ t('drawer.curlHint') }}</p>
          <div class="cmd">
            <pre class="cmd-pre" tabindex="0" :aria-label="t('drawer.tabCurl')" data-testid="curl-command-code"><code>{{ effectiveCurlCommand }}</code></pre>
            <el-button size="small" class="copy" :icon="DocumentCopy" data-testid="copy-curl-btn" @click="copyText(effectiveCurlCommand)">
              {{ t('drawer.copy') }}
            </el-button>
          </div>
        </div>
      </section>

      <section v-if="activeWarnings.length" class="sec">
        <h3>{{ t('drawer.warningsTitle') }}</h3>
        <ul class="warn-list">
          <li v-for="w in activeWarnings" :key="w.code">{{ loc(w.message, locale) }}</li>
        </ul>
      </section>

      <section class="sec">
        <h3>{{ t('drawer.access') }}</h3>
        <p class="note-p">{{ t('drawer.accessText') }}</p>
      </section>

      <section class="sec-foot">
        <a class="docs" :href="docsLinks.gettingStarted" target="_blank" rel="noopener">
          {{ t('drawer.docs') }}<el-icon aria-hidden="true"><TopRight /></el-icon>
        </a>
      </section>
    </div>
  </el-drawer>
</template>

<style scoped>
.drawer-body { display: flex; flex-direction: column; gap: 18px; }
.dl-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--ok-bg);
  border: 1px solid var(--ok-border);
  color: var(--ok-text);
  font-size: 13px;
  font-weight: 500;
}
.sec h3 { font-size: 13.5px; font-weight: 600; margin: 0 0 8px; color: var(--text-primary); }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.sec-head h3 { margin: 0; }
.text-btn {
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
.text-btn:hover { text-decoration: underline; }
.env-line { margin: 0; font-family: var(--mono); font-size: 12px; color: var(--text-secondary); }
.note-p { margin: 0; font-size: 13px; color: var(--text-secondary); line-height: 1.6; }

.step-list {
  list-style: none;
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-code);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.step-row { display: flex; align-items: flex-start; gap: 8px; }
.step-row + .step-row { padding-top: 8px; border-top: 1px solid var(--border); }
.step-idx {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--link);
  width: 14px;
  text-align: center;
  margin-top: 2px;
  flex: none;
}
.step-content { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.step-content code {
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text);
  word-break: break-word;
}
.cmd-prompt {
  color: var(--text-3);
  user-select: none;
  -webkit-user-select: none;
}
.step-content code.prose { font-family: var(--el-font-family); color: var(--text-2); }
.step-note { font-size: 11.5px; color: var(--text-muted); }
.copy-ico {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  width: 24px;
  height: 24px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}
.copy-ico:hover { background: var(--bg-subtle); color: var(--text-primary); }

.tab-bar {
  display: inline-flex;
  gap: 4px;
  padding: 3px;
  border-radius: 8px;
  background: var(--surface-soft);
  border: 1px solid var(--border);
  margin-bottom: 10px;
}
.tab-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 5px 12px;
  border-radius: 6px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
}
.tab-btn.active {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 2px rgba(17, 24, 39, 0.08);
}
.cmd-hint { margin: 0 0 6px; font-size: 12px; color: var(--text-2); }
.cmd { position: relative; }
.cmd-pre {
  margin: 0;
  padding: 11px 74px 11px 12px;
  background: var(--surface-code);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text);
}
.cmd-pre:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.copy { position: absolute; top: 8px; right: 8px; }
.warn-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--warn-text); line-height: 1.5; }
.docs { color: var(--link); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 500; }
.docs:hover { text-decoration: underline; }
</style>
