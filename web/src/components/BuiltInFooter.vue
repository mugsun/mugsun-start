<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import { alwaysOnModules, currentTypeMeta, isMobileOnly, metadata } from '@/lib/store'
import { loc } from '@/lib/l10n'
import type { AlwaysOnModuleMeta } from '@/api'

const { t, te, locale } = useI18n()
const open = ref(false)

const showBuiltIn = computed(() => Boolean(currentTypeMeta.value?.supportsModules && alwaysOnModules.value.length))

function shortName(d: AlwaysOnModuleMeta): string {
  const key = `modules.alwaysOnShort.${d.id}`
  return te(key) ? t(key) : loc(d.name, locale.value)
}

const previewNames = computed(() =>
  alwaysOnModules.value
    .slice(0, 4)
    .map((d) => shortName(d))
    .join(' · ')
)

const baselineText = computed(() => {
  const p = metadata.value?.platform
  if (!p) return ''
  if (isMobileOnly.value) return t('footerMobileBaseline', { app: p.appVersion })
  return t('footerBaseline', { core: p.mugsunCoreVersion, boot: p.springBootVersion, java: p.javaVersion })
})
</script>

<template>
  <footer class="rail-foot">
    <template v-if="showBuiltIn">
      <div v-if="open" id="always-on-detail" class="builtin-panel" data-testid="always-on-detail">
        <ul class="builtin-list">
          <li v-for="d in alwaysOnModules" :key="d.id" class="builtin-item">
            <div class="bi-title">{{ loc(d.name, locale) }}</div>
            <div class="bi-desc">{{ loc(d.description, locale) }}</div>
          </li>
        </ul>
      </div>

      <button
        type="button"
        class="foot-trigger"
        data-testid="toggle-always-on"
        :aria-expanded="open"
        aria-controls="always-on-detail"
        @click="open = !open"
      >
        <span class="foot-text">{{ t('modules.builtInSummary', { n: alwaysOnModules.length, names: previewNames }) }}</span>
        <span class="foot-action">
          <span>{{ open ? t('modules.builtInCollapse') : t('modules.builtInDetail') }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowDown v-if="open" />
            <ArrowRight v-else />
          </el-icon>
        </span>
      </button>
    </template>

    <div v-else-if="baselineText" class="foot-baseline">
      <span>{{ baselineText }}</span>
    </div>
  </footer>
</template>

<style scoped>
.rail-foot {
  flex: none;
  border-top: 1px solid var(--border);
  background: var(--bg-rail);
}

.foot-trigger {
  appearance: none;
  border: 0;
  background: transparent;
  width: 100%;
  padding: 11px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-family: var(--sans);
  font-size: 12px;
  color: var(--text-3);
  cursor: pointer;
  text-align: left;
  transition: color 0.14s, background-color 0.14s;
}

.foot-trigger:hover {
  color: var(--text-1);
  background: var(--bg-subtle);
}

.foot-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.foot-action {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--text-2);
  font-weight: 500;
  flex: none;
}

.builtin-panel {
  max-height: 240px;
  overflow-y: auto;
  padding: 12px 22px;
  border-bottom: 1px solid var(--border-soft);
  background: var(--bg);
}

.builtin-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bi-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.35;
}

.bi-desc {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
  margin-top: 1px;
}

.foot-baseline {
  padding: 11px 22px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
}
</style>
