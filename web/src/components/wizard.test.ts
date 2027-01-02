// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { i18n } from '@/i18n'
import zh from '@/i18n/zh'
import en from '@/i18n/en'
import { api } from '@/api'
import { buildMockMetadata } from '@/api/mock'
import {
  __resetForTest,
  applyOverlayResult,
  applyPreparedResult,
  docsLinks,
  form,
  loadMetadata,
  nameSlugFallback,
  optionalModules,
  preview,
  previewFileData,
  previewFilePath,
  previewFileState,
  previewRequestKey,
  requestKey,
  serverErrors,
  uiState
} from '@/lib/store'
import App from '@/App.vue'
import AppHeader from './AppHeader.vue'
import ActionBar from './ActionBar.vue'
import BrandLogo from './BrandLogo.vue'
import BuiltInFooter from './BuiltInFooter.vue'
import ProjectTypeCards from './ProjectTypeCards.vue'
import QuickPresets from './QuickPresets.vue'
import DatabaseSelector from './DatabaseSelector.vue'
import ProjectForm from './ProjectForm.vue'
import ModuleList from './ModuleList.vue'
import StarterSelector from './StarterSelector.vue'
import InfraServiceSelector from './InfraServiceSelector.vue'
import InspectorModal from './InspectorModal.vue'
import StartDrawer from './StartDrawer.vue'

const meta = buildMockMetadata()

afterEach(() => {
  vi.restoreAllMocks()
  __resetForTest()
})

describe('Swiss Editorial Specification Sheet Vue components', () => {
  it('ProjectTypeCards renders active types dynamically with underline tabs and clean planned copy', async () => {
    const customType = { ...meta.projectTypes[0], id: 'custom-edge', name: { zh: '边缘套件', en: 'Edge Kit' } }
    const wrapper = mount(ProjectTypeCards, {
      props: {
        modelValue: 'fullstack',
        types: [...meta.projectTypes.filter((t) => !t.comingSoon), customType],
        plannedTypes: meta.projectTypes.filter((t) => t.comingSoon),
        futureExtensions: meta.futureExtensions,
        loading: false
      },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(wrapper.findAll('[data-project-type]')).toHaveLength(5)
    expect(wrapper.find('[data-project-type="custom-edge"]').exists()).toBe(true)
    expect(wrapper.find('[data-project-type="custom-edge"]').text()).toContain(
      String(i18n.global.locale.value).startsWith('zh') ? '边缘套件' : 'Edge Kit'
    )

    await wrapper.find('[data-testid="toggle-planned"]').trigger('click')
    const plannedText = wrapper.find('[data-testid="planned-detail"]').text()
    expect(plannedText).toContain('mugsun-cloud')
    expect(plannedText).not.toContain('projectTypes[id=cloud]')
    expect(plannedText).not.toContain('v1 契约')
    wrapper.unmount()
  })

  it('QuickPresets renders plain typographic preset index and preserves custom project name', async () => {
    await loadMetadata()
    form.name = 'my-shop'
    form.artifactId = 'my-shop'
    const wrapper = mount(QuickPresets, { global: { plugins: [ElementPlus, i18n] } })

    expect(wrapper.findAll('[data-preset-id]')).toHaveLength(4)
    expect(wrapper.find('[data-preset-id="quickstart-pg"]').attributes('aria-pressed')).toBe('true')

    await wrapper.find('[data-preset-id="xinchuang-dm"]').trigger('click')
    expect(form.database).toBe('dameng')
    expect(form.name).toBe('my-shop')
    expect(form.artifactId).toBe('my-shop')
    wrapper.unmount()
  })

  it('DatabaseSelector renders 3 primary hairline rows, expands to 7 dialects, and auto-collapses on primary switch', async () => {
    const wrapper = mount(DatabaseSelector, {
      props: { modelValue: 'postgresql', databases: meta.databases },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(wrapper.findAll('[data-db-id]')).toHaveLength(3)
    expect(wrapper.find('[data-db-id="opengauss"]').exists()).toBe(false)

    await wrapper.find('[data-testid="toggle-more-dbs"]').trigger('click')
    expect(wrapper.findAll('[data-db-id]')).toHaveLength(7)
    expect(wrapper.find('[data-db-id="opengauss"]').exists()).toBe(true)

    await wrapper.setProps({ modelValue: 'opengauss' })
    expect(wrapper.findAll('[data-db-id]')).toHaveLength(7)

    // Switching back to primary DB (e.g. via preset) auto-collapses secondary DBs
    await wrapper.setProps({ modelValue: 'postgresql' })
    expect(wrapper.findAll('[data-db-id]')).toHaveLength(3)

    // Dimmed state when starter-service has no DB starter checked
    await wrapper.setProps({ dimmed: true })
    expect(wrapper.find('[data-testid="db-dim-note"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('ProjectForm exposes 2-col underline name + groupId, collapses advanced config via v-show, masks private inputs for Clarity, and auto-expands on error', async () => {
    await loadMetadata()
    const wrapper = mount(ProjectForm, { global: { plugins: [ElementPlus, i18n] } })
    await nextTick()

    expect(wrapper.find('#f-name').exists()).toBe(true)
    expect(wrapper.find('#f-groupId').exists()).toBe(true)
    expect(wrapper.findAll('[data-clarity-mask="true"]').length).toBeGreaterThanOrEqual(7)
    expect(wrapper.find('[data-testid="advanced-config-panel"]').attributes('style')).toContain('display: none')

    // Pure Chinese project name keeps previous valid artifactId and shows slug fallback hint
    await wrapper.find('#f-name').setValue('演示商城')
    await nextTick()
    expect(form.artifactId).toBe('mugsun-demo')
    expect(nameSlugFallback.value).toBe(true)

    // Invalid bizPackage inside collapsed advanced section triggers auto-expand on validateAll()
    form.bizPackage = 'com.acme.class'
    await nextTick()
    const bad = await (wrapper.vm as unknown as { validateAll: () => Promise<number> }).validateAll()
    expect(bad).toBeGreaterThan(0)
    expect(uiState.advancedConfig).toBe(true)

    // Server error inside hidden advanced panel also auto-expands it
    uiState.advancedConfig = false
    form.bizPackage = ''
    await nextTick()
    serverErrors.bizPackage = 'Invalid bizPackage'
    await nextTick()
    const focused = await (wrapper.vm as unknown as { focusFirstServerError: () => Promise<boolean> }).focusFirstServerError()
    expect(focused).toBe(true)
    expect(uiState.advancedConfig).toBe(true)
    wrapper.unmount()
  })

  it('ModuleList renders sharp square-checkbox hairline rows and BuiltInFooter expands 6 core capabilities + Escape close', async () => {
    await loadMetadata()
    const modWrapper = mount(ModuleList, { global: { plugins: [ElementPlus, i18n] } })
    expect(modWrapper.findAll('[data-module-id]')).toHaveLength(3)
    expect(modWrapper.find('[data-testid="include-app-toggle"]').exists()).toBe(true)
    modWrapper.unmount()

    const footWrapper = mount(BuiltInFooter, { global: { plugins: [ElementPlus, i18n] } })
    expect(footWrapper.find('[data-testid="always-on-detail"]').exists()).toBe(false)
    await footWrapper.find('[data-testid="toggle-always-on"]').trigger('click')
    expect(footWrapper.find('[data-testid="always-on-detail"]').exists()).toBe(true)
    expect(footWrapper.findAll('#always-on-detail li')).toHaveLength(6)
    expect(footWrapper.find('[data-builtin-tag="core-rbac"]').text()).toBeTruthy()
    expect(footWrapper.find('[data-builtin-tag="core-open"]').text()).toBeTruthy()
    expect(footWrapper.find('[data-builtin-tag="core-ops"]').text()).toBeTruthy()

    // Enabling local containers surfaces honest status inside core-ops built-in detail
    form.infraServices = ['minio', 'powerjob']
    await nextTick()
    expect(footWrapper.find('[data-testid="builtin-enabled-infra"]').text()).toContain('RustFS')
    expect(footWrapper.find('[data-testid="builtin-enabled-infra"]').text()).toContain('PowerJob')

    // Escape closes BuiltInFooter sheet cleanly
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(footWrapper.find('[data-testid="always-on-detail"]').exists()).toBe(false)
    footWrapper.unmount()
  })

  it('InfraServiceSelector renders 4 hairline rows, surfaces Nacos on starter+cloud, collapses on dockerCompose=false, hides on mobile-app', async () => {
    await loadMetadata()
    const wrapper = mount(InfraServiceSelector, { global: { plugins: [ElementPlus, i18n] } })
    expect(wrapper.findAll('[data-infra-id]')).toHaveLength(4)

    await wrapper.find('[data-infra-id="minio"] input').trigger('change')
    expect(form.infraServices).toEqual(['minio'])
    expect(wrapper.find('[data-infra-id="minio"]').classes()).toContain('is-checked')

    // Turning off dockerCompose collapses into quiet 1-line enable bar
    form.deliveryOptions.dockerCompose = false
    await nextTick()
    expect(wrapper.find('[data-testid="infra-compose-off"]').exists()).toBe(true)
    await wrapper.find('[data-testid="enable-compose-for-infra"]').trigger('click')
    expect(form.deliveryOptions.dockerCompose).toBe(true)

    // starter-service surfaces Nacos ONLY when cloud starter is checked
    form.projectType = 'starter-service'
    await nextTick()
    expect(wrapper.findAll('[data-infra-id]')).toHaveLength(0)
    form.starters = [...form.starters, 'cloud']
    await nextTick()
    expect(wrapper.findAll('[data-infra-id]')).toHaveLength(1)
    expect(wrapper.find('[data-infra-id="nacos"]').exists()).toBe(true)

    // mobile-app hides InfraServiceSelector completely
    form.projectType = 'mobile-app'
    await nextTick()
    expect(wrapper.find('[data-testid="infra-selector"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('StarterSelector renders 17 concise starters with <=16 CJK short copy, search, typographic category tabs, and Escape detail close', async () => {
    for (const [id, desc] of Object.entries(zh.starters.short)) {
      expect(desc.length, `starters.short.${id} exceeds 22 chars`).toBeLessThanOrEqual(22)
      const cjkCount = (desc.match(/[\u4e00-\u9fff]/g) ?? []).length
      expect(cjkCount, `starters.short.${id} exceeds 16 CJK chars`).toBeLessThanOrEqual(16)
    }

    await loadMetadata()
    form.projectType = 'starter-service'
    const wrapper = mount(StarterSelector, { global: { plugins: [ElementPlus, i18n] } })
    expect(wrapper.findAll('[data-starter-id]')).toHaveLength(17)

    await wrapper.find('[data-testid="starter-cat-data"]').trigger('click')
    expect(wrapper.findAll('[data-starter-id]')).toHaveLength(6)

    await wrapper.find('[data-testid="starter-cat-all"]').trigger('click')
    const searchInput = wrapper.find('[data-testid="starter-search-input"]')
    await searchInput.setValue('mybatis')
    expect(wrapper.findAll('[data-starter-id]')).toHaveLength(1)
    expect(wrapper.find('[data-starter-id="mybatis"]').exists()).toBe(true)

    await wrapper.find('.info-btn').trigger('click')
    expect(wrapper.find('.starter-detail').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(wrapper.find('.starter-detail').exists()).toBe(false)
    wrapper.unmount()
  })

  it('ActionBar renders mono spec, zero kbd pills, conditional warning strip with 1-click fix, and live download progress', async () => {
    await loadMetadata()
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      form.database = 'dameng'
      form.modules = ['track', 'gis']
      const wrapper = mount(ActionBar, {
        props: {
          narrow: false,
          generating: false,
          slow: false,
          downloadProgress: null,
          invalidCount: 0
        },
        global: { plugins: [ElementPlus, i18n] }
      })

      expect(wrapper.find('kbd').exists()).toBe(false)
      const count = wrapper.get('[data-testid="warning-count"]')
    expect(count.text()).toContain('2')
    await count.trigger('click')
    expect(wrapper.findAll('#all-impacts li')).toHaveLength(2)
    expect(wrapper.get('#all-impacts').text()).toContain('MVT')
    const trackWarn = wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
      expect(trackWarn.exists()).toBe(true)
      expect(trackWarn.text()).not.toContain('TRACK_UNSUPPORTED_DATABASE')

      await wrapper.find('[data-testid="fix-track-db-btn"]').trigger('click')
      await nextTick()
      expect(form.modules).toEqual(['gis'])
      expect(wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]').exists()).toBe(false)

      await wrapper.setProps({
        generating: true,
        downloadProgress: { phase: 'bundles', loaded: 524_288, total: 1_048_576 }
      })
      expect(wrapper.find('[data-testid="bar-download-btn"]').text()).toContain('50%')

      await wrapper.setProps({
        generating: true,
        downloadProgress: { phase: 'splicing', loaded: 1_048_576, total: 1_048_576 }
      })
      expect(wrapper.find('[data-testid="bar-download-btn"]').text()).toContain('秒拼')
      wrapper.unmount()
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('InspectorModal renders 3 numbered editorial tabs, curated key files, Run Steps console table, gated initCommand, and CLI/Share', async () => {
    await loadMetadata()
    form.infraServices = ['minio', 'powerjob']
    preview.value = {
      requestId: '01P',
      root: 'mugsun-demo',
      projectType: 'fullstack',
      truncated: false,
      tree: [
        { name: 'backend', path: 'backend', type: 'dir', children: [{ name: 'pom.xml', path: 'backend/pom.xml', type: 'file', keyFile: true }] },
        { name: 'docker-compose.yml', path: 'docker-compose.yml', type: 'file', keyFile: true },
        { name: '.env.example', path: '.env.example', type: 'file', keyFile: true },
        { name: 'README.md', path: 'README.md', type: 'file', keyFile: true }
      ],
      keyFiles: ['README.md', 'docker-compose.yml', '.env.example', 'backend/pom.xml'],
      summary: {
        fileCount: 1762,
        dirCount: 200,
        totalSizeBytes: 15_000_000,
        estimatedZipBytes: 4_600_000,
        projectType: 'fullstack',
        database: 'postgresql',
        modules: [],
        starters: [],
        infraServices: ['minio', 'powerjob'],
        includeApp: false
      },
      warnings: [],
      nextSteps: {
        zh: ['unzip mugsun-demo.zip && cd mugsun-demo', './scripts/init-env.sh && docker compose up -d'],
        en: ['unzip mugsun-demo.zip && cd mugsun-demo', './scripts/init-env.sh && docker compose up -d']
      },
      cliCommand: 'npx create-mugsun mugsun-demo --type fullstack --infra minio,powerjob',
      curlCommand: 'curl -fSL -o mugsun-demo.zip https://start.mugsun.com/starter.zip'
    }

    const wrapper = mount(InspectorModal, {
      props: { modelValue: true, dark: true, generating: false, initialTab: 'code' },
      global: { plugins: [ElementPlus, i18n], stubs: { Teleport: true } }
    })

    expect(wrapper.findAll('[data-key-file]').length).toBeGreaterThanOrEqual(3)

    // Tab 02: Run Steps & Local Service Consoles
    await wrapper.find('[data-testid="tab-run-steps"]').trigger('click')
    const epTable = wrapper.find('[data-testid="local-endpoints-table"]')
    expect(epTable.exists()).toBe(true)
    expect(epTable.find('[data-endpoint-id="app-frontend"]').exists()).toBe(true)
    expect(epTable.find('[data-endpoint-id="minio"]').text()).toContain('http://127.0.0.1:9001/rustfs/console/index.html')
    expect(epTable.find('[data-endpoint-id="powerjob"]').text()).toContain('http://127.0.0.1:7700')
    expect(epTable.find('[data-endpoint-id="mailpit"]').exists()).toBe(false)

    // starter-service with openGauss and NO DB starter hides manual SQL init command until mybatis is checked
    form.projectType = 'starter-service'
    form.database = 'opengauss'
    form.starters = ['web']
    await nextTick()
    expect(wrapper.find('[data-testid="run-init-cmd"]').exists()).toBe(false)
    form.starters = ['web', 'mybatis']
    await nextTick()
    expect(wrapper.find('[data-testid="run-init-cmd"]').exists()).toBe(true)

    // mobile-app renders HBuilderX prose cleanly outside $ shell box
    form.projectType = 'mobile-app'
    await nextTick()
    const stepsBlock = wrapper.find('[data-testid="run-steps-block"]')
    expect(stepsBlock.find('[data-testid="local-endpoints-table"]').exists()).toBe(false)
    expect(stepsBlock.findAll('[data-testid="prose-step"]')).toHaveLength(1)
    expect(stepsBlock.find('[data-testid="prose-step"]').text()).not.toContain('$ ')
    expect(stepsBlock.find('.readme-hint').exists()).toBe(false)

    // Tab 03: CLI & Share + subtle canonical start docs link (ZH & EN)
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      await wrapper.find('[data-testid="insp-tab-cli"]').trigger('click')
      expect(wrapper.find('[data-testid="studio-cli-code"]').text()).toContain('create-mugsun')
      expect(wrapper.find('[data-testid="inspector-share-btn"]').exists()).toBe(true)
      const docsLink = wrapper.find('[data-testid="inspector-start-docs-link"]')
      expect(docsLink.exists()).toBe(true)
      expect(docsLink.attributes('href')).toBe('https://mugsun.com/start/')
      expect(docsLink.text()).toContain('CLI 与自托管文档')

      i18n.global.locale.value = 'en'
      await nextTick()
      await nextTick()
      const enDocsLink = wrapper.find('[data-testid="inspector-start-docs-link"]')
      expect(enDocsLink.attributes('href')).toBe('https://mugsun.com/en/start/')
      expect(enDocsLink.text()).toContain('CLI & Self-Host Docs')
    } finally {
      i18n.global.locale.value = prevLocale
      wrapper.unmount()
    }
  })

  it('AppHeader renders pixel-matched 64px unified nav when siteOrigin is set and degrades cleanly for self-hosted deployments', async () => {
    await loadMetadata()
    // Canonical docs origin check even when catalog.json still has docs.mugsun.com
    expect(docsLinks.value.home).toBe('https://mugsun.com/')
    expect(docsLinks.value.gettingStarted).toBe('https://mugsun.com/guide/getting-started')
    expect(docsLinks.value.start).toBe('https://mugsun.com/start/')
    expect(optionalModules.value.every((m) => !m.docsUrl || m.docsUrl.startsWith('https://mugsun.com/'))).toBe(true)

    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      const unified = mount(AppHeader, {
        props: { narrow: false, dark: true, siteOrigin: 'https://mugsun.com' },
        global: { plugins: [ElementPlus, i18n] }
      })
      const homeLink = unified.find('[data-testid="brand-home-link"]')
      expect(homeLink.attributes('href')).toBe('https://mugsun.com/')
      expect(homeLink.attributes('target')).toBeUndefined()
      expect(unified.find('[data-testid="brand-start-link"]').attributes('href')).toBe('/')
      expect(unified.find('[data-testid="compact-docs-link"]').exists()).toBe(false)

      const navLinks = unified.findAll('[data-testid="unified-site-nav"] [data-nav-id]')
      expect(navLinks.map((n) => [n.attributes('data-nav-id'), n.text(), n.attributes('href'), n.attributes('target')])).toEqual([
        ['guide', '指南', 'https://mugsun.com/guide/introduction', undefined],
        ['boot', '后端', 'https://mugsun.com/boot/', undefined],
        ['pc', '管理后台', 'https://mugsun.com/pc/', undefined],
        ['app', '移动端', 'https://mugsun.com/app/', undefined],
        ['create', '创建工程', '/', undefined]
      ])
      const activeNav = unified.find('[data-nav-id="create"]')
      expect(activeNav.classes()).toContain('is-active')
      expect(activeNav.attributes('aria-current')).toBe('page')

      // Switching locale to EN updates all same-tab nav links to /en/...
      i18n.global.locale.value = 'en'
      await nextTick()
      expect(homeLink.attributes('href')).toBe('https://mugsun.com/en/')
      expect(unified.findAll('[data-testid="unified-site-nav"] [data-nav-id]').map((n) => [n.text(), n.attributes('href')])).toEqual([
        ['Guide', 'https://mugsun.com/en/guide/introduction'],
        ['Backend', 'https://mugsun.com/en/boot/'],
        ['Console', 'https://mugsun.com/en/pc/'],
        ['Mobile', 'https://mugsun.com/en/app/'],
        ['Create', '/']
      ])
      unified.unmount()

      // Mobile narrow (<640px) folds unified sibling nav cleanly into hamburger menu
      const narrowUnified = mount(AppHeader, {
        props: { narrow: true, dark: true, siteOrigin: 'https://mugsun.com' },
        global: { plugins: [ElementPlus, i18n] }
      })
      expect(narrowUnified.find('[data-testid="unified-site-nav"]').exists()).toBe(false)
      expect(narrowUnified.find('[data-testid="header-menu-btn"]').exists()).toBe(true)
      expect(narrowUnified.find('[data-testid="theme-toggle"]').exists()).toBe(false)
      narrowUnified.unmount()

      // Self-hosted fallback (siteOrigin = '') degrades cleanly to compact Docs link
      i18n.global.locale.value = 'zh-CN'
      const compact = mount(AppHeader, {
        props: { narrow: false, dark: false, siteOrigin: '' },
        global: { plugins: [ElementPlus, i18n] }
      })
      expect(compact.find('[data-testid="unified-site-nav"]').exists()).toBe(false)
      expect(compact.find('[data-testid="brand-home-link"]').attributes('href')).toBe('/')
      expect(compact.find('[data-testid="brand-start-link"]').exists()).toBe(false)
      const docsLink = compact.find('[data-testid="compact-docs-link"]')
      expect(docsLink.exists()).toBe(true)
      expect(docsLink.attributes('href')).toBe('https://mugsun.com/')
      expect(docsLink.attributes('target')).toBe('_blank')
      compact.unmount()
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('localizes EN Preset & Planned detail with zero CJK colons and dismisses planned detail on Escape', async () => {
    await loadMetadata()
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'en'
      await nextTick()
      const presetWrapper = mount(QuickPresets, { global: { plugins: [ElementPlus, i18n] } })
      expect(presetWrapper.find('[data-testid="preset-bar"]').text()).toContain('Presets')
      expect(presetWrapper.find('[data-testid="preset-bar"]').text()).not.toContain('：')
      presetWrapper.unmount()

      const typeWrapper = mount(ProjectTypeCards, {
        props: {
          types: meta.projectTypes.filter((t) => !t.comingSoon),
          plannedTypes: meta.projectTypes.filter((t) => t.comingSoon),
          futureExtensions: meta.futureExtensions,
          loading: false,
          modelValue: 'fullstack'
        },
        global: { plugins: [ElementPlus, i18n] }
      })
      await typeWrapper.find('[data-testid="toggle-planned"]').trigger('click')
      const detail = typeWrapper.find('[data-testid="planned-detail"]')
      expect(detail.exists()).toBe(true)
      expect(detail.text()).toContain('Planned capabilities:')
      expect(detail.text()).not.toContain('：')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await nextTick()
      expect(typeWrapper.find('[data-testid="planned-detail"]').exists()).toBe(false)
      typeWrapper.unmount()
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('store previewFile state captures truncated file response cleanly', async () => {
    await loadMetadata()
    previewFilePath.value = 'big.sql'
    previewFileData.value = {
      requestId: '01TEST',
      path: 'big.sql',
      language: 'sql',
      content: 'SELECT 1;\nSELECT 2;\n',
      truncated: true,
      sizeBytes: 300_000
    }
    previewFileState.value = 'ready'
    expect(previewFileData.value.truncated).toBe(true)
  })

  it('BrandLogo renders official Mugsun sunrise SVG mark (zero corporate blue)', async () => {
    const lightLogo = mount(BrandLogo, { props: { dark: false } })
    const darkLogo = mount(BrandLogo, { props: { dark: true } })
    expect(lightLogo.find('img').attributes('src')).toContain('mugsun-icon-dark')
    expect(darkLogo.classes()).toContain('on-dark')
    expect(lightLogo.find('img').attributes('src')).not.toContain('2b5ae0')
  })

  it('StartDrawer shows exact prepared and cached/first-fetch splice banners', async () => {
    await loadMetadata()
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      applyPreparedResult(
        requestKey(),
        {
          downloadUrl: '/starter.zip?rev=abc',
          filename: 'acme-erp.zip',
          sizeBytes: 6_291_456,
          fileCount: 1906,
          rev: 'abc',
          warnings: [],
          nextSteps: { zh: ['unzip acme-erp.zip'], en: ['unzip acme-erp.zip'] },
          cliCommand: 'npx create-mugsun acme-erp',
          curlCommand: 'curl -fSL -o acme-erp.zip https://start.mugsun.com/starter.zip'
        }
      )
      const wrapper = mount(StartDrawer, {
        props: { modelValue: true, narrow: false, downloaded: true },
        global: { plugins: [ElementPlus, i18n], stubs: { ElDrawer: { template: '<div><slot /></div>' } } }
      })
      const banner = wrapper.find('[data-testid="drawer-downloaded-banner"]')
      expect(banner.exists()).toBe(true)
      expect(banner.text()).toContain('acme-erp.zip')
      expect(banner.text()).toContain('6.00 MB')

      applyOverlayResult(
        requestKey(),
        {
          requestId: '01OVL',
          filename: 'acme-erp.zip',
          rootDir: 'acme-erp',
          rev: 'abc',
          fallbackDownloadUrl: '/starter.zip?rev=abc',
          sizeBytes: 6_291_456,
          fileCount: 1906,
          warnings: [],
          nextSteps: { zh: ['unzip acme-erp.zip'], en: ['unzip acme-erp.zip'] },
          cliCommand: 'npx create-mugsun acme-erp',
          curlCommand: 'curl -fSL -o acme-erp.zip https://start.mugsun.com/starter.zip',
          bundles: [],
          keepEntries: {},
          overlayFiles: []
        },
        'spliced-cached',
        5_242_880
      )
      await nextTick()
      expect(banner.text()).toContain('本地秒拼完成')
      expect(banner.text()).toContain('5.00 MB')

      applyOverlayResult(
        requestKey(),
        {
          requestId: '01OVL2',
          filename: 'acme-erp.zip',
          rootDir: 'acme-erp',
          rev: 'abc',
          fallbackDownloadUrl: '/starter.zip?rev=abc',
          sizeBytes: 6_291_456,
          fileCount: 1906,
          warnings: [],
          nextSteps: { zh: ['unzip acme-erp.zip'], en: ['unzip acme-erp.zip'] },
          cliCommand: 'npx create-mugsun acme-erp',
          curlCommand: 'curl -fSL -o acme-erp.zip https://start.mugsun.com/starter.zip',
          bundles: [],
          keepEntries: {},
          overlayFiles: []
        },
        'spliced-fetched',
        5_242_880
      )
      await nextTick()
      expect(banner.text()).toContain('基础包已缓存')
      const skills = wrapper.get('[data-testid="skills-guide"]')
      expect(skills.text()).toContain('npx skills add mugsun/mugsun-skills')
      for (const downloadedType of ['backend', 'fullstack', 'mobile-app', 'starter-service'] as const) {
        await wrapper.setProps({ downloadedType })
        expect(skills.text()).toContain(zh.skills.prompt[downloadedType])
        expect(zh.skills.prompt[downloadedType].endsWith('先只给方案，不修改文件')).toBe(true)
      }
      await wrapper.setProps({ showSkills: false })
      expect(wrapper.find('[data-testid="skills-guide"]').exists()).toBe(false)
      await wrapper.setProps({ showSkills: true })
      await wrapper.get('[data-testid="skip-skills"]').trigger('click')
      expect(wrapper.find('[data-testid="skills-guide"]').exists()).toBe(false)
      wrapper.unmount()
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('shows localized Skills tips only after download and resets skip on reopening', async () => {
    await loadMetadata()
    const previous = i18n.global.locale.value
    const wrapper = mount(StartDrawer, {
      props: { modelValue: true, narrow: true, downloaded: false },
      global: { plugins: [ElementPlus, i18n], stubs: { ElDrawer: { template: '<div><slot /></div>' } } }
    })
    const card = '[data-testid="skills-guide"]'
    try {
      expect(wrapper.find(card).exists()).toBe(false)
      i18n.global.locale.value = 'en'
      await wrapper.setProps({ downloaded: true })
      expect(wrapper.get(card).text()).toContain(en.skills.title)
      expect(wrapper.get(card).get('[data-testid="copy-skills"]').text()).toBe(en.drawer.copy)
      expect(wrapper.get(card).get('[data-testid="copy-prompt"]').text()).toBe(en.drawer.copy)
      for (const downloadedType of ['backend', 'fullstack', 'mobile-app', 'starter-service'] as const) {
        await wrapper.setProps({ downloadedType })
        expect(wrapper.get(card).text()).toContain(en.skills.prompt[downloadedType])
        expect(en.skills.prompt[downloadedType]).toMatch(/plan only\. Do not change files\.$/)
      }
      await wrapper.get('[data-testid="skip-skills"]').trigger('click')
      expect(wrapper.find(card).exists()).toBe(false)
      await wrapper.setProps({ modelValue: false })
      i18n.global.locale.value = 'zh-CN'
      await wrapper.setProps({ modelValue: true })
      expect(wrapper.get(card).text()).toContain(zh.skills.title)
      expect(wrapper.get(card).text()).toContain(zh.skills.prompt['starter-service'])
    } finally {
      wrapper.unmount()
      i18n.global.locale.value = previous
    }
  })

  it('walks all five steps and shares choices with expert mode without silently dropping modules', async () => {
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [ElementPlus, i18n] } })
    try {
      await vi.waitFor(() => expect(wrapper.find('[data-testid="guided-wizard"]').exists()).toBe(true))
      const click = (selector: string) => wrapper.get(selector).trigger('click')
      const advance = () => click('[data-testid="wizard-next"]')
      expect(wrapper.get('[data-testid="mode-guided"]').attributes('aria-pressed')).toBe('true')
      await click('[data-goal="webMobile"]')
      expect(form.includeApp).toBe(true)
      await advance()
      await click('[data-scale="growth"]')
      expect(wrapper.get('aside').text()).not.toContain('Cell/Split')
      await advance()
      await click('[data-requirement="domestic"]')
      expect(form.database).toBe('dameng')
      await advance()
      await click('[data-db="opengauss"]')
      expect(wrapper.get('[data-impact="flyway"]').attributes('data-status')).toBe('external_required')
      await advance()
      await wrapper.get('[data-module="track"]').setValue(true)
      await wrapper.get('[data-module="ai"]').setValue(true)
      expect(wrapper.get('[data-impact="track"]').text()).toContain('TRACK_JDBC_URL')
      await click('[data-testid="switch-pg"]')
      expect(form.database).toBe('postgresql')
      expect(form.modules).toEqual(['track', 'ai'])
      await click('[data-testid="mode-expert"]')
      expect(wrapper.get('[data-testid="spec-sheet"]').isVisible()).toBe(true)
      expect(wrapper.findAll('[data-testid="db-impact"]')).toHaveLength(0)
      form.database = 'mysql'
      await flushPromises()
      expect(wrapper.findAll('[data-testid="db-impact"]')).toHaveLength(1)
      await click('[data-testid="mode-guided"]')
      expect(form.database).toBe('mysql')
      expect(form.modules).toEqual(['track', 'ai'])
      await click('[data-step="goal"]')
      await click('[data-goal="service"]')
      await click('[data-step="extras"]')
      expect(wrapper.findAll('[data-scene]')).toHaveLength(6)
      await click('[data-scene="persistence"]')
      expect(form.starters).toContain('mybatis')
    } finally {
      wrapper.unmount()
      localStorage.removeItem('mugsun-start-mode')
    }
  })

  it('opens a shared database selection directly in expert mode', async () => {
    const original = location.href
    history.replaceState(null, '', '?db=mysql&modules=ai')
    const wrapper = mount(App, { global: { plugins: [ElementPlus, i18n] } })
    try {
      await vi.waitFor(() => expect(wrapper.get('[data-testid="mode-expert"]').attributes('aria-pressed')).toBe('true'))
      expect(form.database).toBe('mysql')
      expect(form.modules).toEqual(['ai'])
    } finally {
      wrapper.unmount()
      history.replaceState(null, '', original)
    }
  })

  it('App fires POST /api/v1/preview strictly once on initial mount (no duplicate mount race) and injects zero analytics scripts when env vars are unset', async () => {
    const previewSpy = vi.spyOn(api, 'preview')
    const wrapper = mount(App, {
      global: { plugins: [ElementPlus, i18n] }
    })
    await vi.waitFor(() => {
      expect(previewRequestKey.value).not.toBe('')
    })
    await new Promise((r) => setTimeout(r, 320))
    expect(previewSpy).toHaveBeenCalledTimes(1)
    expect(document.getElementById('LA_COLLECT')).toBeNull()
    expect(document.getElementById('MS_CLARITY')).toBeNull()
    wrapper.unmount()
  })
})
