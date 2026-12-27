<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { DocumentCopy, TopRight } from '@element-plus/icons-vue'
import {
  activeWarnings,
  currentTypeMeta,
  docsLinks,
  effectiveCliCommand,
  effectiveCurlCommand,
  effectiveNextSteps
} from '@/lib/store'
import { loc } from '@/lib/l10n'

const props = defineProps<{ narrow: boolean; downloaded: boolean }>()
const open = defineModel<boolean>({ required: true })
const { t, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const envReqs = computed(() => currentTypeMeta.value?.requirements ?? [])
const steps = computed(() => {
  const ns = effectiveNextSteps.value
  return locale.value.toLowerCase().startsWith('zh') ? ns.zh : ns.en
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
    :size="props.narrow ? '85%' : '540px'"
    class="start-drawer"
    append-to-body
  >
    <div data-testid="start-drawer-content">
      <div v-if="downloaded" class="dl-banner" role="status">
        {{ t('drawer.downloadedBanner') }}
      </div>

      <section v-if="envReqs.length">
        <h3>1. {{ t('drawer.env') }}</h3>
        <div class="env-tags">
          <span v-for="e in envReqs" :key="e" class="env-chip">{{ e }}</span>
        </div>
      </section>

      <section>
        <div class="sec-head">
          <h3>2. {{ t('drawer.nextSteps') }}</h3>
          <el-button size="small" link type="primary" :icon="DocumentCopy" @click="copyText(steps.join('\n'))">
            {{ t('drawer.copyAllSteps') }}
          </el-button>
        </div>
        <ol class="step-list">
          <li v-for="(s, idx) in steps" :key="idx">
            <code>{{ s }}</code>
          </li>
        </ol>
      </section>

      <section>
        <h3>3. {{ t('drawer.cliTitle') }}</h3>
        <div class="cmd">
          <pre tabindex="0" :aria-label="t('drawer.cliTitle')" data-testid="cli-command-code"><code>{{ effectiveCliCommand }}</code></pre>
          <el-button size="small" class="copy" :icon="DocumentCopy" data-testid="copy-cli-btn" @click="copyText(effectiveCliCommand)">
            {{ t('drawer.copy') }}
          </el-button>
        </div>
      </section>

      <section>
        <h3>4. {{ t('drawer.curlTitle') }}</h3>
        <div class="cmd">
          <pre tabindex="0" :aria-label="t('drawer.curlTitle')" data-testid="curl-command-code"><code>{{ effectiveCurlCommand }}</code></pre>
          <el-button size="small" class="copy" :icon="DocumentCopy" data-testid="copy-curl-btn" @click="copyText(effectiveCurlCommand)">
            {{ t('drawer.copy') }}
          </el-button>
        </div>
      </section>

      <section v-if="activeWarnings.length">
        <h3>{{ t('drawer.warningsTitle') }}</h3>
        <ul class="warn-list">
          <li v-for="w in activeWarnings" :key="w.code">
            <strong>{{ w.code }}</strong>: {{ loc(w.message, locale) }}
          </li>
        </ul>
      </section>

      <section>
        <h3>{{ t('drawer.access') }}</h3>
        <p>{{ t('drawer.accessText') }}</p>
      </section>

      <section>
        <a class="docs" :href="docsLinks.gettingStarted" target="_blank" rel="noopener">
          {{ t('drawer.docs') }}<el-icon aria-hidden="true"><TopRight /></el-icon>
        </a>
      </section>
    </div>
  </el-drawer>
</template>

<style scoped>
.dl-banner {
  margin-bottom: 18px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--brand-tint);
  border: 1px solid var(--sel-border);
  color: var(--el-text-color-primary);
  font-size: 13px;
}
section { margin-bottom: 20px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.sec-head h3 { margin: 0; }
h3 { font-size: 15px; font-weight: 600; margin: 0 0 8px; color: var(--el-text-color-primary); }
p { margin: 0; color: var(--el-text-color-regular); font-size: 13px; line-height: 1.6; }
.env-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.env-chip {
  font-family: var(--mono);
  font-size: 12px;
  padding: 2px 9px;
  border-radius: 6px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-regular);
}
.step-list { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.step-list li { color: var(--el-text-color-regular); font-size: 13px; }
.step-list code {
  display: block;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  font-family: var(--mono);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
.cmd { position: relative; }
pre {
  margin: 0;
  padding: 12px 76px 12px 14px;
  background: var(--card-bg);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.65;
}
pre:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.copy { position: absolute; top: 8px; right: 8px; }
.warn-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--warn-text); }
.docs { color: var(--link); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; font-weight: 500; }
.docs:hover { text-decoration: underline; }
</style>
