<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMediaQuery } from '@vueuse/core'
import { Moon, Sunny, Menu as MenuIcon } from '@element-plus/icons-vue'
import { setLocale, type Locale } from '@/i18n'
import { docsLinks } from '@/lib/store'
import { localizedDocsUrl, resolveSiteOrigin } from '@/lib/siteCookie'
import { usingMock } from '@/api'
import BrandLogo from './BrandLogo.vue'

const props = defineProps<{
  narrow: boolean
  dark: boolean
  /** 可选覆盖主站地址（用于单测或特定部署）；留空时按 VITE_SITE_URL / hostname 自动判定 */
  siteOrigin?: string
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

const below960 = useMediaQuery('(max-width: 959px)')

const resolvedSiteOrigin = computed(() => {
  if (props.siteOrigin !== undefined) return props.siteOrigin.trim().replace(/\/+$/, '')
  return resolveSiteOrigin(
    import.meta.env.VITE_SITE_URL,
    typeof location !== 'undefined' ? location.hostname : ''
  )
})

const hasSiteNav = computed(() => resolvedSiteOrigin.value.length > 0)
const isEn = computed(() => locale.value.toLowerCase().startsWith('en'))
const sitePrefix = computed(() => `${resolvedSiteOrigin.value}${isEn.value ? '/en' : ''}`)
const homeHref = computed(() => (hasSiteNav.value ? `${resolvedSiteOrigin.value}${isEn.value ? '/en/' : '/'}` : '/'))
const docsHomeHref = computed(() => localizedDocsUrl(docsLinks.value.home, locale.value))

interface SiteNavItem {
  id: string
  label: string
  href: string
  active: boolean
}

const siteNavItems = computed<SiteNavItem[]>(() => {
  if (!hasSiteNav.value) return []
  const prefix = sitePrefix.value
  return [
    { id: 'guide', label: t('header.nav.guide'), href: `${prefix}/guide/introduction`, active: false },
    { id: 'boot', label: t('header.nav.boot'), href: `${prefix}/boot/`, active: false },
    { id: 'pc', label: t('header.nav.pc'), href: `${prefix}/pc/`, active: false },
    { id: 'app', label: t('header.nav.app'), href: `${prefix}/app/`, active: false },
    { id: 'create', label: t('header.nav.create'), href: '/', active: true }
  ]
})

const foldNav = computed(() => props.narrow || (hasSiteNav.value && below960.value))

const onMenu = (cmd: string) => {
  if (cmd === 'theme') {
    emit('toggleDark')
    return
  }
  if (cmd === 'docs') {
    window.open(docsHomeHref.value, '_blank', 'noopener')
    return
  }
  if (cmd === 'github') {
    window.open(GITHUB, '_blank', 'noopener')
    return
  }
  if (cmd.startsWith('nav:')) {
    const id = cmd.slice(4)
    const item = siteNavItems.value.find((i) => i.id === id)
    if (item) window.location.assign(item.href)
  }
}
</script>

<template>
  <header class="topbar" data-testid="app-header">
    <div class="topbar-in">
      <div class="brand-group">
        <a :href="homeHref" class="logo" data-testid="brand-home-link">
          <BrandLogo :dark="dark" />
        </a>
        <span class="brand-sep" aria-hidden="true">/</span>
        <a v-if="hasSiteNav" href="/" class="brand-sub brand-sub-link" data-testid="brand-start-link">start</a>
        <span v-else class="brand-sub" aria-hidden="true">start</span>
        <span v-if="usingMock" class="mock-tag">{{ t('header.mockTag') }}</span>
      </div>

      <nav class="topnav" :class="{ 'has-site-nav': hasSiteNav }" aria-label="Primary navigation">
        <!-- 官方主站统一导航（>=960px 同标签直达主站文档各频道，当前「创建工程」带日出琥珀下划线） -->
        <template v-if="hasSiteNav && !foldNav">
          <div class="site-nav" data-testid="unified-site-nav">
            <a
              v-for="item in siteNavItems"
              :key="item.id"
              :href="item.href"
              class="nav-link site-link"
              :class="{ 'is-active': item.active }"
              :aria-current="item.active ? 'page' : undefined"
              :data-nav-id="item.id"
            >
              {{ item.label }}
            </a>
          </div>
          <span class="nav-sep" aria-hidden="true" />
        </template>

        <!-- 自托管 / 本地降级：简洁「文档」外链 -->
        <a
          v-else-if="!hasSiteNav && !narrow"
          class="nav-link"
          :href="docsHomeHref"
          target="_blank"
          rel="noopener"
          data-testid="compact-docs-link"
        >
          {{ t('header.docs') }}
        </a>

        <el-dropdown trigger="click" @command="(l: Locale) => setLocale(l)">
          <button type="button" class="nav-link" :aria-label="t('header.lang')" data-testid="lang-toggle">
            {{ isEn ? 'EN' : '中文' }}
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="l in langs" :key="l.id" :command="l.id" :lang="l.id">
                {{ l.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <button
          v-if="!narrow"
          type="button"
          class="nav-icon"
          data-testid="theme-toggle"
          :aria-label="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
          :title="dark ? t('header.theme.toLight') : t('header.theme.toDark')"
          @click="emit('toggleDark')"
        >
          <el-icon :size="15" aria-hidden="true"><Sunny v-if="dark" /><Moon v-else /></el-icon>
        </button>

        <a v-if="!foldNav" class="nav-link" :href="GITHUB" target="_blank" rel="noopener" data-testid="header-github-link">
          {{ t('header.github') }}
        </a>

        <el-dropdown v-if="foldNav" trigger="click" @command="onMenu">
          <button type="button" class="nav-icon" :aria-label="t('header.menu')" data-testid="header-menu-btn">
            <el-icon :size="18" aria-hidden="true"><MenuIcon /></el-icon>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <template v-if="hasSiteNav">
                <el-dropdown-item
                  v-for="item in siteNavItems"
                  :key="item.id"
                  :command="`nav:${item.id}`"
                  :class="{ 'is-current-item': item.active }"
                  :data-menu-nav-id="item.id"
                >
                  {{ item.label }}
                </el-dropdown-item>
              </template>
              <el-dropdown-item v-else command="docs">{{ t('header.docs') }}</el-dropdown-item>
              <el-dropdown-item v-if="narrow" :divided="hasSiteNav" command="theme">
                {{ dark ? t('header.theme.toLight') : t('header.theme.toDark') }}
              </el-dropdown-item>
              <el-dropdown-item :divided="hasSiteNav && !narrow" command="github">
                {{ t('header.github') }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  height: 64px;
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
  height: 100%;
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

.brand-sub-link {
  text-decoration: none;
  user-select: auto;
  transition: color 0.14s;
}

.brand-sub-link:hover {
  color: var(--ink);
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
  height: 100%;
  display: inline-flex;
  align-items: center;
  gap: 22px;
  flex: none;
}

.site-nav {
  height: 100%;
  display: inline-flex;
  align-items: center;
  gap: 22px;
}

.nav-sep {
  width: 1px;
  height: 14px;
  background: var(--line);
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

.site-link {
  height: 100%;
  padding: 0;
  position: relative;
}

.site-link.is-active {
  color: var(--ink);
  font-weight: 600;
}

.site-link.is-active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: var(--sun-pale);
}

.nav-link:hover,
.nav-icon:hover {
  color: var(--ink);
}

:global(.el-dropdown-menu__item.is-current-item) {
  color: var(--ink);
  font-weight: 600;
}

@media (max-width: 959px) {
  .topnav {
    gap: 18px;
  }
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
