<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Moon, Sunny, Menu as MenuIcon } from '@element-plus/icons-vue'
import { setLocale, type Locale } from '@/i18n'
import { docsLinks } from '@/lib/store'
import { usingMock } from '@/api'
import BrandLogo from './BrandLogo.vue'

defineProps<{
  narrow: boolean
  dark: boolean
}>()

const emit = defineEmits<{
  toggleDark: []
}>()

const { t, locale } = useI18n()
const GITHUB = 'https://github.com/mugsun/mugsun-start'
const langs: { id: Locale; label: string }[] = [
  { id: 'zh-CN', label: '中文' },
  { id: 'en', label: 'English' }
]

const onMenu = (cmd: string) => {
  if (cmd === 'theme') emit('toggleDark')
  else window.open(cmd === 'docs' ? docsLinks.value.home : GITHUB, '_blank', 'noopener')
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-in">
      <div class="brand-group">
        <a href="/" class="logo">
          <BrandLogo :dark="dark" />
        </a>
        <span class="brand-sep" aria-hidden="true">/</span>
        <span class="brand-sub" aria-hidden="true">start</span>
        <span v-if="usingMock" class="mock-tag">{{ t('header.mockTag') }}</span>
      </div>

      <nav class="topnav" aria-label="Primary navigation">
        <a v-if="!narrow" class="nav-link" :href="docsLinks.home" target="_blank" rel="noopener">
          {{ t('header.docs') }}
        </a>

        <el-dropdown trigger="click" @command="(l: Locale) => setLocale(l)">
          <button type="button" class="nav-link" :aria-label="t('header.lang')" data-testid="lang-toggle">
            {{ locale === 'en' ? 'EN' : '中文' }}
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="l in langs" :key="l.id" :command="l.id" :lang="l.id">
                {{ l.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <template v-if="!narrow">
          <button
            type="button"
            class="nav-icon"
            data-testid="theme-toggle"
            :aria-label="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
            :title="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
            @click="emit('toggleDark')"
          >
            <el-icon :size="15" aria-hidden="true"><Sunny v-if="dark" /><Moon v-else /></el-icon>
          </button>

          <a class="nav-link" :href="GITHUB" target="_blank" rel="noopener">
            {{ t('header.github') }}
          </a>
        </template>

        <el-dropdown v-else trigger="click" @command="onMenu">
          <button type="button" class="nav-icon" :aria-label="t('header.menu')">
            <el-icon :size="18" aria-hidden="true"><MenuIcon /></el-icon>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="docs">{{ t('header.docs') }}</el-dropdown-item>
              <el-dropdown-item command="theme">
                {{ dark ? t('header.theme.toLight') : t('header.theme.toDark') }}
              </el-dropdown-item>
              <el-dropdown-item command="github">{{ t('header.github') }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  height: 56px;
  width: 100%;
  flex: none;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 32px;
}

.topbar-in {
  width: 100%;
  max-width: 1080px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.logo {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  flex: none;
}

.brand-sep {
  font-family: var(--mono);
  font-size: 13px;
  color: var(--line-2);
  margin: 0 -2px;
  user-select: none;
}

.brand-sub {
  font-family: var(--mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--faint);
  white-space: nowrap;
  user-select: none;
}

.mock-tag {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  border: 1px solid var(--line-2);
  border-radius: 2px;
  padding: 0 5px;
  line-height: 18px;
  white-space: nowrap;
}

.topnav {
  display: inline-flex;
  align-items: center;
  gap: 26px;
  flex: none;
}

.nav-link,
.nav-icon {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 4px 0;
  color: var(--mute);
  text-decoration: none;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s;
}

.nav-link:hover,
.nav-icon:hover {
  color: var(--ink);
}

@media (max-width: 639px) {
  .topbar {
    padding: 0 16px;
  }
  .topnav {
    gap: 16px;
  }
  .mock-tag {
    display: none;
  }
}
</style>
