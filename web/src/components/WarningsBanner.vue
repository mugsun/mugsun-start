<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { WarningFilled, InfoFilled } from '@element-plus/icons-vue'
import type { PreviewWarning } from '@/api'
import { loc } from '@/lib/l10n'

defineProps<{ warnings: PreviewWarning[] }>()
const { t, locale } = useI18n()
</script>

<template>
  <section v-if="warnings.length" class="warnings-box" role="region" :aria-label="t('warnings.title')">
    <div
      v-for="w in warnings"
      :key="w.code"
      class="warn-item"
      :class="w.severity === 'warning' ? 'is-warn' : 'is-info'"
      :data-warning-code="w.code"
    >
      <el-icon class="wi" :size="16" aria-hidden="true">
        <WarningFilled v-if="w.severity === 'warning'" />
        <InfoFilled v-else />
      </el-icon>
      <div class="wbody">
        <div class="whead">
          <span class="wtag">{{ w.severity === 'warning' ? t('warnings.warningTag') : t('warnings.infoTag') }}</span>
          <code class="wcode">{{ w.code }}</code>
        </div>
        <p class="wmsg">{{ loc(w.message, locale) }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.warnings-box { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
.warn-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid;
  font-size: 13px;
  line-height: 1.55;
}
.warn-item.is-warn { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-text); }
.warn-item.is-info { background: var(--info-bg); border-color: var(--info-border); color: var(--info-text); }
.wi { margin-top: 2px; flex: none; }
.wbody { min-width: 0; flex: 1; }
.whead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 2px; }
.wtag { font-weight: 600; font-size: 12px; }
.wcode { font-family: var(--mono); font-size: 11px; opacity: 0.8; }
.wmsg { margin: 0; }
</style>
