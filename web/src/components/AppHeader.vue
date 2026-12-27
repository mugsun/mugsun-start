<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Moon, Sunny, Menu as MenuIcon, ArrowDown, Share, Download } from '@element-plus/icons-vue'
import { setLocale, type Locale } from '@/i18n'
import { docsLinks, metaState, missingSources, downloadCooldown } from '@/lib/store'
import { formatBytes } from '@/lib/l10n'
import { usingMock, type DownloadProgress } from '@/api'
import BrandLogo from './BrandLogo.vue'
import QuickPresets from './QuickPresets.vue'

const props = defineProps<{
  narrow: boolean
  compactLayout: boolean
  dark: boolean
  generating: boolean
  downloadProgress?: DownloadProgress | null
}>()

const emit = defineEmits<{
  toggleDark: []
  share: []
  download: []
}>()

const { t, locale } = useI18n()
const GITHUB = 'https://github.com/mugsun/mugsun-start'
const langs: { id: Locale; label: string }[] = [
  { id: 'zh-CN', label: '中文' },
  { id: 'en', label: 'English' }
]

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
const shortcutKey = isMac ? '⌘ ↵' : 'Ctrl ↵'
const blocked = computed(() => metaState.value !== 'ready' || missingSources.value.length > 0)
const dlCooling = downloadCooldown.active
const dlCoolLabel = computed(() => t('cooldown.downloadIn', { s: downloadCooldown.remaining.value }))

const generatingLabel = computed(() => {
  const p = props.downloadProgress
  if (p?.phase === 'splicing') return t('bar.splicing')
  if (p?.phase === 'bundles') {
    if (p.total && p.total > 0) {
      const pct = Math.min(100, Math.max(0, Math.round((p.loaded / p.total) * 100)))
      return t('bar.cachingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total), pct })
    }
    if (p.loaded > 0) return t('bar.cachingLoaded', { loaded: formatBytes(p.loaded) })
  }
  if (p && p.total && p.total > 0) {
    return t('bar.downloadingProgress', { loaded: formatBytes(p.loaded), total: formatBytes(p.total) })
  }
  if (p && p.loaded > 0) {
    return t('bar.downloadingLoaded', { loaded: formatBytes(p.loaded) })
  }
  return t('bar.generating')
})

const blockedTitle = computed(() => {
  if (metaState.value === 'error') return t('bar.disabledMeta')
  if (metaState.value === 'loading') return t('bar.disabledLoading')
  if (missingSources.value.length > 0) return t('bar.disabledSource')
  return undefined
})

const onMenu = (cmd: string) => {
  if (cmd === 'theme') emit('toggleDark')
  else window.open(cmd === 'docs' ? docsLinks.value.home : GITHUB, '_blank', 'noopener')
}
</script>

<template>
  <header class="app-header">
    <div class="header-left">
      <a href="/" class="logo">
        <BrandLogo :dark="dark" />
      </a>
      <span class="brand-slash" aria-hidden="true">/</span>
      <span class="brand-sub" aria-hidden="true">start</span>
      <span v-if="usingMock" class="mock-tag">{{ t('header.mockTag') }}</span>
      <template v-if="metaState === 'ready'">
        <span class="v-sep" aria-hidden="true" />
        <QuickPresets :compact="narrow" />
      </template>
    </div>

    <nav class="header-right" aria-label="Primary actions">
      <a v-if="!narrow" class="nav-link" :href="docsLinks.home" target="_blank" rel="noopener">{{ t('header.docs') }}</a>

      <el-dropdown trigger="click" @command="(l: Locale) => setLocale(l)">
        <button type="button" class="nav-btn" :aria-label="t('header.lang')" data-testid="lang-toggle">
          <span>{{ locale === 'en' ? 'EN' : '中文' }}</span>
          <el-icon :size="12" aria-hidden="true"><ArrowDown /></el-icon>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="l in langs" :key="l.id" :command="l.id" :lang="l.id">{{ l.label }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <template v-if="!narrow">
        <button
          type="button"
          class="icon-btn"
          data-testid="theme-toggle"
          :aria-label="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
          :title="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
          @click="emit('toggleDark')"
        >
          <el-icon :size="16" aria-hidden="true"><Sunny v-if="dark" /><Moon v-else /></el-icon>
        </button>

        <a
          class="icon-btn"
          :href="GITHUB"
          target="_blank"
          rel="noopener"
          :aria-label="t('header.github')"
          :title="t('header.github')"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
            />
          </svg>
        </a>
      </template>

      <el-dropdown v-else trigger="click" @command="onMenu">
        <button type="button" class="icon-btn" :aria-label="t('header.menu')">
          <el-icon :size="18" aria-hidden="true"><MenuIcon /></el-icon>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="docs">{{ t('header.docs') }}</el-dropdown-item>
            <el-dropdown-item command="theme">{{ dark ? t('header.theme.toLight') : t('header.theme.toDark') }}</el-dropdown-item>
            <el-dropdown-item command="github">{{ t('header.github') }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <template v-if="!compactLayout">
        <button
          type="button"
          class="btn-ghost"
          :disabled="metaState !== 'ready'"
          data-testid="bar-share-btn"
          @click="emit('share')"
        >
          <el-icon :size="14" aria-hidden="true"><Share /></el-icon>
          <span>{{ t('header.share') }}</span>
        </button>

        <el-button
          type="primary"
          class="btn-primary-cta"
          :loading="generating"
          :disabled="blocked || dlCooling"
          :title="blockedTitle"
          :aria-keyshortcuts="isMac ? 'Meta+Enter' : 'Control+Enter'"
          data-testid="bar-download-btn"
          @click="emit('download')"
        >
          <span class="cta-inner">
            <el-icon v-if="!generating && !dlCooling" :size="14" aria-hidden="true"><Download /></el-icon>
            <span>{{ generating ? generatingLabel : dlCooling ? dlCoolLabel : t('header.downloadBtn') }}</span>
            <kbd v-if="!generating && !dlCooling && !blocked" class="kbd" aria-hidden="true">{{ shortcutKey }}</kbd>
          </span>
        </el-button>
      </template>
    </nav>
  </header>
</template>

<style scoped>
.app-header {
  height: 52px;
  width: 100%;
  padding: 0 20px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  position: sticky;
  top: 0;
  z-index: 40;
}

@media (max-width: 639px) {
  .app-header {
    padding: 0 12px;
    gap: 8px;
  }
  .brand-slash,
  .brand-sub,
  .mock-tag,
  .v-sep {
    display: none;
  }
  .header-right {
    gap: 4px;
  }
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.logo {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  border-radius: 6px;
  flex: none;
}

.brand-slash {
  color: var(--border-hover);
  font-family: var(--mono);
  font-size: 13px;
  user-select: none;
}

.brand-sub {
  font-family: var(--mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--text-3);
  white-space: nowrap;
  user-select: none;
}

.mock-tag {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 0 5px;
  line-height: 18px;
  white-space: nowrap;
}

.v-sep {
  width: 1px;
  height: 18px;
  background: var(--border);
  margin: 0 4px;
  flex: none;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.nav-link,
.nav-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  text-decoration: none;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  padding: 5px 8px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s, background-color 0.15s;
}

.nav-link:hover,
.nav-btn:hover {
  color: var(--text-1);
  background: var(--bg-rail);
}

.icon-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  width: 30px;
  height: 30px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  text-decoration: none;
  transition: color 0.15s, background-color 0.15s;
}

.icon-btn:hover {
  color: var(--text-1);
  background: var(--bg-rail);
}

.btn-ghost {
  appearance: none;
  height: 32px;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid var(--border-input);
  background: var(--bg);
  color: var(--text-1);
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s, background-color 0.15s;
}

.btn-ghost:hover:not(:disabled) {
  border-color: var(--border-hover);
  background: var(--bg-subtle);
}

.btn-ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-primary-cta {
  height: 32px;
  padding: 0 13px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 6px;
  margin-left: 0;
}

.cta-inner {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-variant-numeric: tabular-nums;
}

/* 深色半透底 + 纯白字：在 #2b5ae0 与 #3864df 上对比度均 > 7.5:1（WCAG AAA） */
.kbd {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.26);
  border: 1px solid rgba(255, 255, 255, 0.28);
  color: #ffffff;
}
</style>
