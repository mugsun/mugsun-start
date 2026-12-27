<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { Check, DocumentCopy } from '@element-plus/icons-vue'
import {
  currentDatabaseMeta,
  currentTypeMeta,
  effectiveInfraServices,
  effectiveNextSteps,
  form,
  infraServicesMeta,
  isMobileOnly,
  starters
} from '@/lib/store'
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
  if (
    currentTypeMeta.value.supportsStarters &&
    !starters.value.some((s) => s.requiresDatabase && form.starters.includes(s.id))
  ) {
    return ''
  }
  return db?.initScriptRequired && db.initCommandHint ? loc(db.initCommandHint, locale.value) : ''
})

interface LocalEndpointRow {
  id: string
  service: string
  badge?: string
  url: string
  note: string
}

/** 诚实本地服务入口表：仅展示当前形态与已勾选的本地容器入口，绝不展示密码 */
const localEndpoints = computed<LocalEndpointRow[]>(() => {
  if (isMobileOnly.value || !currentTypeMeta.value) return []
  const rows: LocalEndpointRow[] = []
  const pt = currentTypeMeta.value.id
  if (pt === 'fullstack') {
    rows.push({
      id: 'app-frontend',
      service: t('studio.endpoints.adminUi'),
      url: 'http://localhost:3006',
      note: t('studio.endpoints.adminUiNote')
    })
  }
  if (pt === 'fullstack' || pt === 'backend') {
    rows.push({
      id: 'app-backend',
      service: t('studio.endpoints.backendApi'),
      url: 'http://localhost:8080/doc.html',
      note: t('studio.endpoints.backendApiNote')
    })
  } else if (pt === 'starter-service') {
    const path = form.starters.includes('web') ? '/api/ping' : '/actuator/health'
    rows.push({
      id: 'app-starter',
      service: t('studio.endpoints.starterApi'),
      url: `http://localhost:8080${path}`,
      note: t('studio.endpoints.starterApiNote')
    })
  }

  const enabled = new Set(effectiveInfraServices.value)
  for (const svc of infraServicesMeta.value) {
    if (!enabled.has(svc.id) || !svc.consoleUrl) continue
    const label = loc(svc.shortLabel, locale.value)
    rows.push({
      id: svc.id,
      service: label,
      badge: svc.badge && svc.badge.trim().toLowerCase() !== label.trim().toLowerCase() ? svc.badge : undefined,
      url: svc.consoleUrl,
      note: loc(svc.consoleNote, locale.value)
    })
  }
  return rows
})

const copiedIdx = ref<number | null>(null)
const copiedEndpoint = ref<string | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
let copiedEpTimer: ReturnType<typeof setTimeout> | undefined

async function copySingleStep(cmd: string, idx: number) {
  await copy(cmd)
  copiedIdx.value = idx
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedIdx.value = null), 1500)
  ElMessage.success(t('studio.copied'))
}

async function copyEndpointUrl(url: string, id: string) {
  await copy(url)
  copiedEndpoint.value = id
  clearTimeout(copiedEpTimer)
  copiedEpTimer = setTimeout(() => (copiedEndpoint.value = null), 1500)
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
            <div class="shell-scroll" tabindex="0">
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

    <div v-if="initCommand" class="init-block" data-testid="run-init-cmd">
      <div class="init-head">
        <span class="init-label">{{ t('db.initHintLabel') }}</span>
        <button type="button" class="copy-all-btn" @click="copyText(initCommand)">
          <el-icon :size="12" aria-hidden="true"><DocumentCopy /></el-icon>
          <span>{{ t('studio.copyCmd') }}</span>
        </button>
      </div>
      <div class="shell-box">
        <div class="shell-scroll" tabindex="0">
          <code class="cmd-text">{{ initCommand }}</code>
        </div>
      </div>
    </div>

    <!-- 3 列细线「本地服务入口」表：仅列当前形态与已启用本地容器控制台（零硬编码密码） -->
    <div v-if="localEndpoints.length" class="endpoints-block" data-testid="local-endpoints-table">
      <h4 class="ep-title">{{ t('studio.endpoints.title') }}</h4>
      <div class="ep-table-wrap">
        <table class="ep-table">
          <thead>
            <tr>
              <th>{{ t('studio.endpoints.colService') }}</th>
              <th>{{ t('studio.endpoints.colUrl') }}</th>
              <th>{{ t('studio.endpoints.colNote') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ep in localEndpoints" :key="ep.id" :data-endpoint-id="ep.id">
              <td class="ep-svc">
                <span class="ep-name">{{ ep.service }}</span>
                <span v-if="ep.badge" class="ep-badge">{{ ep.badge }}</span>
              </td>
              <td class="ep-url-cell">
                <span class="ep-url-wrap">
                  <code class="ep-url">{{ ep.url }}</code>
                  <button
                    type="button"
                    class="ep-copy"
                    :aria-label="`${t('studio.copyCmd')} ${ep.url}`"
                    :title="t('studio.copyCmd')"
                    @click="copyEndpointUrl(ep.url, ep.id)"
                  >
                    <el-icon :size="12" aria-hidden="true">
                      <Check v-if="copiedEndpoint === ep.id" />
                      <DocumentCopy v-else />
                    </el-icon>
                  </button>
                </span>
              </td>
              <td class="ep-note">{{ ep.note }}</td>
            </tr>
          </tbody>
        </table>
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
  max-width: 860px;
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
  padding-right: 12px;
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 12px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 12px), transparent 100%);
}

.shell-scroll:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
  border-radius: 4px;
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

/* 3 列细线「本地服务入口」表 */
.endpoints-block {
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ep-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}

.ep-table-wrap {
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow-x: auto;
  background: var(--bg);
}

.ep-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  text-align: left;
}

.ep-table th {
  padding: 7px 10px;
  font-weight: 600;
  color: var(--text-2);
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}

.ep-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--border-soft);
  vertical-align: top;
  line-height: 1.45;
}

.ep-table tbody tr:last-child td {
  border-bottom: 0;
}

.ep-svc {
  white-space: nowrap;
  color: var(--text-1);
  font-weight: 500;
}

.ep-badge {
  margin-left: 6px;
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 400;
  color: var(--text-3);
}

.ep-url-cell {
  white-space: nowrap;
}

.ep-url-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ep-url {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--brand-accent);
}

.ep-copy {
  appearance: none;
  border: 0;
  background: transparent;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.ep-copy:hover {
  background: var(--bg-muted);
  color: var(--text-1);
}

.ep-note {
  color: var(--text-2);
  min-width: 180px;
}

/* 窄容器（StartDrawer 540px 与 <640px 移动端）：收拢为 2 行堆叠细线清单，说明占满整行绝不挤成细条 */
.run-panel.compact .ep-table-wrap {
  overflow-x: visible;
}

.run-panel.compact .ep-table thead {
  display: none;
}

.run-panel.compact .ep-table,
.run-panel.compact .ep-table tbody {
  display: block;
  width: 100%;
}

.run-panel.compact .ep-table tbody tr {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 3px 10px;
  padding: 9px 11px;
  border-bottom: 1px solid var(--border-soft);
}

.run-panel.compact .ep-table tbody tr:last-child {
  border-bottom: 0;
}

.run-panel.compact .ep-table td {
  display: block;
  padding: 0;
  border: 0;
}

.run-panel.compact .ep-svc {
  flex: 0 1 auto;
  min-width: 0;
}

.run-panel.compact .ep-url-cell {
  flex: 0 1 auto;
  max-width: 100%;
  min-width: 0;
  white-space: normal;
}

.run-panel.compact .ep-url-wrap {
  max-width: 100%;
  min-width: 0;
}

.run-panel.compact .ep-url {
  min-width: 0;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.run-panel.compact .ep-copy {
  flex: none;
}

.run-panel.compact .ep-note {
  flex: 1 0 100%;
  width: 100%;
  min-width: 0;
  line-height: 1.5;
}

@media (max-width: 639px) {
  .run-panel:not(.compact) {
    padding: 16px 14px;
  }

  .ep-table-wrap {
    overflow-x: visible;
  }

  .ep-table thead {
    display: none;
  }

  .ep-table,
  .ep-table tbody {
    display: block;
    width: 100%;
  }

  .ep-table tbody tr {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 3px 10px;
    padding: 9px 11px;
    border-bottom: 1px solid var(--border-soft);
  }

  .ep-table tbody tr:last-child {
    border-bottom: 0;
  }

  .ep-table td {
    display: block;
    padding: 0;
    border: 0;
  }

  .ep-svc {
    flex: 0 1 auto;
    min-width: 0;
  }

  .ep-url-cell {
    flex: 0 1 auto;
    max-width: 100%;
    min-width: 0;
    white-space: normal;
  }

  .ep-url-wrap {
    max-width: 100%;
    min-width: 0;
  }

  .ep-url {
    min-width: 0;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .ep-copy {
    flex: none;
  }

  .ep-note {
    flex: 1 0 100%;
    width: 100%;
    min-width: 0;
    line-height: 1.5;
  }
}

.readme-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
</style>
