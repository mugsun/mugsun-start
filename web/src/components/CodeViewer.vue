<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { WarningFilled } from '@element-plus/icons-vue'
import { highlightCodeToTokenLines } from '@/lib/highlight'
import { firstChangedLine } from '@/lib/diff'
import { formatBytes } from '@/lib/l10n'
import type { ApiError, PreviewFileResult } from '@/api'

const props = defineProps<{
  filePath: string | null
  fileData: PreviewFileResult | null
  state: 'idle' | 'loading' | 'ready' | 'error'
  error: ApiError | null
  changedLines: ReadonlySet<number>
  limited: boolean
  rateText: string
  retryIn: number
  retryLabel: string
}>()

const emit = defineEmits<{ retry: [] }>()
const { t } = useI18n()
const canvasRef = ref<HTMLElement | null>(null)

const tokenLines = computed(() => {
  if (!props.fileData) return []
  return highlightCodeToTokenLines(props.fileData.content, props.fileData.language, props.fileData.path)
})

const isSoftRefreshing = computed(
  () => props.state === 'loading' && props.fileData !== null && props.fileData.path === props.filePath
)

const fileErrorText = computed(() => {
  if (props.limited) return props.rateText
  const code = props.error?.code
  if (code === 'BINARY_FILE_NOT_PREVIEWABLE') return t('studio.binaryError')
  if (code === 'FILE_NOT_FOUND') return t('studio.notFound')
  return t('studio.loadError')
})

watch(
  [() => props.fileData?.content, () => props.changedLines],
  async () => {
    const target = firstChangedLine(props.changedLines)
    if (target === null) return
    await nextTick()
    const row = canvasRef.value?.querySelector(`[data-line="${target + 1}"]`) as HTMLElement | null
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }
)
</script>

<template>
  <div class="viewer-shell" :aria-busy="state === 'loading'">
    <div v-if="fileData?.truncated" class="trunc-banner" role="status">
      {{ t('studio.truncatedBanner', { size: formatBytes(fileData.sizeBytes) }) }}
    </div>

    <div v-if="state === 'loading' && !isSoftRefreshing" class="viewer-loading">
      <el-skeleton :rows="10" animated />
    </div>

    <div v-else-if="state === 'error'" class="viewer-state" role="alert">
      <el-icon :size="22" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
      <p>{{ fileErrorText }}</p>
      <span v-if="error?.requestId" class="rid">{{ t('preview.requestId', { id: error.requestId }) }}</span>
      <button
        v-if="filePath && error?.code !== 'BINARY_FILE_NOT_PREVIEWABLE'"
        type="button"
        class="retry-btn"
        :disabled="retryIn > 0"
        @click="emit('retry')"
      >
        {{ retryIn > 0 ? retryLabel : t('modules.retry') }}
      </button>
    </div>

    <div
      v-else-if="fileData"
      ref="canvasRef"
      class="code-canvas"
      :class="{ refreshing: isSoftRefreshing }"
      tabindex="0"
      data-testid="studio-code-view"
    >
      <div
        v-for="(tokens, idx) in tokenLines"
        :key="idx"
        class="code-line"
        :class="{ hl: changedLines.has(idx) }"
        :data-line="idx + 1"
        :data-changed="changedLines.has(idx) ? 'true' : undefined"
      >
        <span class="ln" aria-hidden="true">{{ idx + 1 }}</span>
        <span class="src">
          <template v-if="tokens.length">
            <span v-for="(tok, ti) in tokens" :key="ti" :class="tok.cls || undefined">{{ tok.text }}</span>
          </template>
          <template v-else>&nbsp;</template>
        </span>
      </div>
    </div>

    <div v-else class="viewer-state">
      <p>{{ t('studio.selectFilePrompt') }}</p>
    </div>
  </div>
</template>

<style scoped>
.viewer-shell {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface-modal);
  overflow: hidden;
}

.trunc-banner {
  padding: 8px 24px;
  background: var(--warn-bg);
  border-bottom: 1px solid var(--line);
  border-left: 2px solid var(--sun);
  color: var(--warn-text);
  font-size: 12px;
  flex: none;
}

.viewer-loading {
  padding: 24px;
  flex: 1;
}

.viewer-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--mute);
  font-size: 13px;
}

.viewer-state p {
  margin: 0;
  max-width: 420px;
}

.err-icon {
  color: var(--danger);
}

.rid {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
}

.retry-btn {
  appearance: none;
  height: 30px;
  padding: 0 12px;
  border-radius: 3px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--ink);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.retry-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.code-canvas {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px 0;
  background: var(--surface-modal);
  font-family: var(--mono);
  font-size: 13px;
  line-height: 1.65;
  font-variant-ligatures: none;
  transition: opacity 0.14s;
}

.code-canvas.refreshing {
  opacity: 0.72;
}

.code-line {
  display: flex;
  min-width: max-content;
  padding-right: 24px;
}

.code-line:hover {
  background: var(--code-hover-bg);
}

.code-line.hl {
  background: var(--code-hl-bg);
}

.ln {
  width: 54px;
  padding-right: 16px;
  text-align: right;
  color: var(--code-gutter);
  user-select: none;
  -webkit-user-select: none;
  flex: none;
  font-variant-numeric: tabular-nums;
  border-right: 1px solid var(--line);
  margin-right: 20px;
}

.code-line.hl .ln {
  color: var(--sun-pale);
  border-right: 2px solid var(--code-hl-bar);
  padding-right: 15px;
}

.src {
  white-space: pre;
  color: var(--code-text);
}
</style>
