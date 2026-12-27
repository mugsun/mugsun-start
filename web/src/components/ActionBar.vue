<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Download, Share } from '@element-plus/icons-vue'
import {
  metaState,
  missingSources,
  downloadCooldown,
  downloadError
} from '@/lib/store'
import { formatBytes } from '@/lib/l10n'
import { useCooldownView } from '@/lib/cooldown'
import type { DownloadProgress } from '@/api'

const props = defineProps<{
  generating: boolean
  slow: boolean
  downloadProgress?: DownloadProgress | null
  invalidCount: number
}>()

const emit = defineEmits<{ download: []; share: []; closeAlert: [] }>()
const { t } = useI18n()

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') return t('bar.splicing')
  if (p?.phase === 'bundles') {
    if (p.total && p.total > 0) {
      const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
      return t('bar.cachingCompactPct', { pct })
    }
    if (p.loaded > 0) return t('bar.cachingCompactLoaded', { loaded: formatBytes(p.loaded) })
  }
  if (p && p.total && p.total > 0) {
    return t('bar.downloadingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total) })
  }
  if (p && p.loaded > 0) return t('bar.downloadingLoaded', { loaded: formatBytes(p.loaded) })
  return t('bar.generating')
})

const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)

const live = ref('')
const { limited, text: rateText } = useCooldownView(downloadCooldown, downloadError, live, t)
const coolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))
const cooling = downloadCooldown.active
const rateMsg = computed(() => rateText.value + t('bar.idSep'))
const rateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))
</script>

<template>
  <div class="bar-wrap">
    <div v-if="invalidCount > 0" class="alert-row">
      <el-alert type="error" :title="t('bar.invalid', { n: invalidCount })" show-icon :closable="true" @close="emit('closeAlert')" />
    </div>

    <div class="bar action-region" role="region" :aria-label="t('bar.download')">
      <div v-if="limited" class="rate">
        <span>{{ rateMsg }}</span><span class="rid">{{ rateId }}</span>
      </div>
      <div v-else-if="slow" class="slow" role="status">{{ t('bar.slow') }}</div>

      <div class="dock-row">
        <el-button
          class="dock-btn share-btn"
          :disabled="metaState !== 'ready'"
          data-testid="bar-share-btn"
          @click="emit('share')"
        >
          <span class="btn-inner">
            <el-icon :size="14" aria-hidden="true"><Share /></el-icon>
            <span>{{ t('bar.share') }}</span>
          </span>
        </el-button>

        <el-button
          class="dock-btn"
          type="primary"
          :loading="generating"
          :disabled="blocked || cooling"
          data-testid="bar-download-btn"
          @click="emit('download')"
        >
          <span class="btn-inner">
            <el-icon v-if="!generating && !cooling" :size="14" aria-hidden="true"><Download /></el-icon>
            <span>{{ generating ? generatingLabel : cooling ? coolLabel : t('bar.download') }}</span>
          </span>
        </el-button>
      </div>

      <div class="sr-only" aria-live="polite">{{ live }}</div>
    </div>
  </div>
</template>

<style scoped>
.bar-wrap {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 35;
}

.alert-row {
  padding: 0 12px 8px;
}

.bar {
  background: var(--bg);
  border-top: 1px solid var(--border);
}

.rate,
.slow {
  padding: 6px 14px 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--warn-text);
  white-space: normal;
  overflow-wrap: anywhere;
}

.rid {
  display: inline-block;
  max-width: 100%;
  white-space: nowrap;
}

@media (max-width: 320px) {
  .rid {
    white-space: normal;
  }
}

.dock-row {
  height: 58px;
  padding: 9px 14px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
  align-items: center;
}

.dock-row .el-button + .el-button {
  margin-left: 0;
}

.dock-btn {
  width: 100%;
  height: 40px;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.share-btn {
  font-weight: 500;
  background: var(--bg);
  border-color: var(--border-input);
  color: var(--text-1);
}

.btn-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
</style>
