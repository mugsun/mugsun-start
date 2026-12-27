<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { Check, DocumentCopy } from '@element-plus/icons-vue'
import { currentDatabaseMeta, currentTypeMeta, effectiveNextSteps, isMobileOnly } from '@/lib/store'
import { loc } from '@/lib/l10n'
import { parseRunStep } from '@/lib/slugify'

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })

const { t, locale } = useI18n()
const { copy } = useClipboard({ legacy: true })

const reqSummary = computed(() => (currentTypeMeta.value?.requirements ?? []).join(' · '))

const steps = computed(() => {
  const ns = effectiveNextSteps.value
  const list = locale.value.toLowerCase().startsWith('zh') ? ns.zh : ns.en
  return list.map(parseRunStep)
})

const hasCopyableSteps = computed(() => steps.value.some((s) => s.copyable))

const initCommand = computed(() => {
  const db = currentDatabaseMeta.value
  if (!currentTypeMeta.value?.supportsDatabase) return ''
  return db?.initScriptRequired && db.initCommandHint ? loc(db.initCommandHint, locale.value) : ''
})

const copiedIdx = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copySingleStep(cmd: string, idx: number) {
  await copy(cmd)
  copiedIdx.value = idx
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedIdx.value = null), 1500)
  ElMessage.success(t('studio.copied'))
}

async function copyAllSteps() {
  const lines = steps.value.filter((s) => s.copyable).map((s) => s.command)
  await copy((lines.length ? lines : steps.value.map((s) => s.command)).join('\n'))
  ElMessage.success(t('studio.copied'))
}

async function copyText(val: string) {
  await copy(val)
  ElMessage.success(t('studio.copied'))
}
</script>

<template>
  <div class="run-panel" :class="{ compact }" data-testid="run-steps-block">
    <div class="run-head">
      <h3 class="run-title">{{ t('studio.runTitle', { n: steps.length }) }}</h3>
      <button
        v-if="hasCopyableSteps"
        type="button"
        class="copy-all-btn"
        data-testid="copy-all-steps-btn"
        @click="copyAllSteps"
      >
        <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
        <span>{{ t('studio.copyAllSteps') }}</span>
      </button>
    </div>

    <div v-if="reqSummary" class="req-strip">
      <span class="req-label">{{ t('studio.reqPrefix') }}</span>
      <span class="req-val">{{ reqSummary }}</span>
    </div>

    <ol class="step-list">
      <li v-for="(step, idx) in steps" :key="idx" class="step-item">
        <span class="step-num" aria-hidden="true">{{ idx + 1 }}</span>

        <!-- 可执行 Shell 命令：单行横向滚动、永不 break-all 断参数、$ 提示符不可选中 -->
        <div v-if="step.copyable" class="step-shell-wrap">
          <div class="shell-box">
            <div class="shell-scroll">
              <code class="cmd-text"><span class="cmd-prompt" aria-hidden="true">$ </span>{{ step.command }}</code>
            </div>
            <button
              type="button"
              class="copy-step-btn"
              :aria-label="`${t('studio.copyStep')} ${idx + 1}`"
              :title="t('studio.copyStep')"
              :data-copy-step="idx + 1"
              @click="copySingleStep(step.command, idx)"
            >
              <el-icon :size="13" aria-hidden="true">
                <Check v-if="copiedIdx === idx" />
                <DocumentCopy v-else />
              </el-icon>
            </button>
          </div>
          <p v-if="step.note" class="step-note">{{ step.note }}</p>
        </div>

        <!-- 非 Shell 说明（如 mobile-app 的 HBuilderX 指引）：纯正文字体排版，不套用 $ 终端代码框 -->
        <div v-else class="step-prose" data-testid="prose-step">
          <p class="prose-text">{{ step.command }}</p>
        </div>
      </li>
    </ol>

    <div v-if="initCommand" class="init-block">
      <div class="init-head">
        <span class="init-label">{{ t('db.initHintLabel') }}</span>
        <button type="button" class="copy-all-btn" @click="copyText(initCommand)">
          <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
          <span>{{ t('studio.copyCmd') }}</span>
        </button>
      </div>
      <div class="shell-box">
        <div class="shell-scroll">
          <code class="cmd-text">{{ initCommand }}</code>
        </div>
      </div>
    </div>

    <p v-if="!isMobileOnly" class="readme-hint">{{ t('studio.readmeHint') }}</p>
  </div>
</template>

<style scoped>
.run-panel {
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 820px;
}

.run-panel.compact {
  padding: 0;
  max-width: none;
}

.run-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.run-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.copy-all-btn {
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
  gap: 5px;
  cursor: pointer;
}

.copy-all-btn:hover {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.req-strip {
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  font-size: 12px;
  line-height: 1.5;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.req-label {
  color: var(--text-3);
  font-weight: 500;
}

.req-val {
  font-family: var(--mono);
  color: var(--text-2);
}

.step-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.step-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.step-num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--bg-subtle);
  color: var(--text-2);
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  margin-top: 5px;
  font-variant-numeric: tabular-nums;
}

.step-shell-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.shell-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px 7px 12px;
  border-radius: 6px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  min-width: 0;
}

.shell-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
}

.cmd-text {
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-1);
  white-space: pre;
}

.cmd-prompt {
  color: var(--text-3);
  user-select: none;
  -webkit-user-select: none;
}

.copy-step-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-3);
  width: 26px;
  height: 26px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}

.copy-step-btn:hover {
  background: var(--bg-muted);
  color: var(--text-1);
}

.step-note {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}

.step-prose {
  flex: 1;
  min-width: 0;
  padding: 5px 0;
}

.prose-text {
  margin: 0;
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-1);
}

.init-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--border-soft);
}

.init-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.init-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--warn-text);
}

.readme-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
</style>
