<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  form,
  currentTypeMeta,
  currentDatabaseMeta,
  isMobileOnly,
  metaState,
  missingSources,
  downloadCooldown,
  downloadError
} from '@/lib/store'
import { loc } from '@/lib/l10n'
import { useCooldownView } from '@/lib/cooldown'

defineProps<{ narrow: boolean; generating: boolean; slow: boolean; invalidCount: number; showGuide: boolean }>()
const emit = defineEmits<{ download: []; share: []; explore: []; guide: []; closeAlert: [] }>()
const { t, locale } = useI18n()

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
const key = isMac ? '⌘' : 'Ctrl'

const typeName = computed(() => loc(currentTypeMeta.value?.name, locale.value))
const dbName = computed(() => loc(currentDatabaseMeta.value?.name, locale.value))

const summary = computed(() => {
  if (!currentTypeMeta.value) return ''
  if (isMobileOnly.value) {
    return t('bar.summaryMobile', {
      type: typeName.value,
      slug: form.appOptions.appSlug || '-',
      adapter: form.appOptions.adapter || '-'
    })
  }
  if (currentTypeMeta.value.supportsStarters) {
    return t('bar.summaryStarter', {
      type: typeName.value,
      db: dbName.value,
      starters: form.starters.length,
      pkg: form.packageName || '-'
    })
  }
  return t('bar.summaryFullstack', {
    type: typeName.value,
    db: dbName.value,
    mods: form.modules.length,
    app: form.includeApp ? t('bar.summaryWithApp') : ''
  })
})

const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)

const live = ref('')
const { limited, text: rateText } = useCooldownView(downloadCooldown, downloadError, live, t)
const coolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))
const cooling = downloadCooldown.active
const rateHint = computed(() => limited.value)
const rateMsg = computed(() => rateText.value + t('bar.idSep'))
const rateId = computed(() => t('bar.idPart', { id: downloadError.value?.requestId || '-' }))

const downloadTip = computed(() => {
  if (metaState.value === 'error') return t('bar.disabledMeta')
  if (metaState.value === 'loading') return t('bar.disabledLoading')
  if (missingSources.value.length > 0) return t('bar.disabledSource')
  return t('bar.shortcut', { key })
})
</script>

<template>
  <div class="bar-wrap">
    <div v-if="invalidCount > 0" class="alert-row">
      <el-alert type="error" :title="t('bar.invalid', { n: invalidCount })" show-icon :closable="true" @close="emit('closeAlert')" />
    </div>
    <div class="bar" role="region" :aria-label="t('bar.download')">
      <div class="inner">
        <div class="summary" :title="summary">{{ summary }}</div>
        <div v-if="rateHint && narrow" class="rate rate-narrow">
          <span>{{ rateMsg }}</span><span class="rid">{{ rateId }}</span>
        </div>
        <div class="btns">
          <span v-if="rateHint && !narrow" class="rate">
            <span>{{ rateMsg }}</span><span class="rid">{{ rateId }}</span>
          </span>
          <span v-else-if="slow && !narrow" class="slow" role="status">{{ t('bar.slow') }}</span>
          <el-button v-if="!narrow" link type="primary" data-testid="bar-guide-btn" @click="emit('guide')">
            {{ showGuide ? t('bar.guide') : t('bar.cliGuide') }}
          </el-button>
          <el-button v-if="!narrow" class="b" :disabled="metaState !== 'ready'" data-testid="bar-explore-btn" @click="emit('explore')">
            {{ t('bar.explore') }}
          </el-button>
          <el-button class="b share-btn" :disabled="metaState !== 'ready'" data-testid="bar-share-btn" @click="emit('share')">
            {{ t('bar.share') }}
          </el-button>
          <el-tooltip :content="downloadTip" placement="top" :disabled="cooling">
            <span class="tipwrap" :tabindex="blocked ? 0 : -1">
              <el-button
                class="b"
                type="primary"
                :loading="generating"
                :disabled="blocked || cooling"
                :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
                data-testid="bar-download-btn"
                @click="emit('download')"
              >
                {{ generating ? t('bar.generating') : cooling ? coolLabel : t('bar.download') }}
              </el-button>
            </span>
          </el-tooltip>
        </div>
      </div>
      <div v-if="narrow" class="sub">
        <span v-if="slow" role="status">{{ t('bar.slow') }}</span>
        <div v-else class="sub-links">
          <el-button link type="primary" :disabled="metaState !== 'ready'" @click="emit('explore')">{{ t('bar.explore') }}</el-button>
          <span class="sub-sep">·</span>
          <el-button link type="primary" @click="emit('guide')">{{ showGuide ? t('bar.guide') : t('bar.cliGuide') }}</el-button>
        </div>
      </div>
      <div class="sr-only" aria-live="polite">{{ live }}</div>
    </div>
  </div>
</template>

<style scoped>
.bar-wrap { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; }
.alert-row { max-width: 1200px; margin: 0 auto 8px; padding: 0 var(--gutter); }
.bar { background: var(--el-bg-color-page); border-top: 1px solid var(--el-border-color-light); box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.06); }
.inner { max-width: 1200px; margin: 0 auto; padding: 0 var(--gutter); height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.summary { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--el-text-color-regular); font-size: 13px; }
.btns { display: flex; align-items: center; gap: 10px; flex: none; }
.btns .el-button + .el-button { margin-left: 0; }
.b { white-space: nowrap; min-width: max-content; }
.tipwrap { display: inline-flex; }
.tipwrap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 8px; }
.rate { font-size: 13px; line-height: 18px; color: var(--el-text-color-secondary); white-space: normal; overflow-wrap: anywhere; max-width: 360px; text-align: right; }
.rate-narrow { max-width: none; text-align: left; font-size: 12px; }
.rid { display: inline-block; max-width: 100%; white-space: nowrap; }
@media (max-width: 320px) { .rid { white-space: normal; } }
.slow { font-size: 13px; color: var(--el-text-color-secondary); white-space: nowrap; }
.sub { display: none; }
@media (max-width: 639px) {
  .inner { flex-direction: column; align-items: stretch; height: auto; padding: 8px var(--gutter) 6px; gap: 6px; }
  .summary { font-size: 12px; }
  .btns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
  .btns .el-button + .el-button, .btns > * { margin: 0; }
  .b, .tipwrap, .tipwrap .el-button { width: 100%; min-width: 0; height: 42px; box-sizing: border-box; }
  .sub { display: block; text-align: center; font-size: 12px; color: var(--el-text-color-secondary); padding: 2px var(--gutter) 8px; }
  .sub-links { display: inline-flex; align-items: center; gap: 8px; }
  .sub-sep { color: var(--el-border-color-darker); }
}
</style>
