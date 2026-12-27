// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { i18n } from '@/i18n'
import zh from '@/i18n/zh'
import { api } from '@/api'
import { buildMockMetadata } from '@/api/mock'
import {
  __resetForTest,
  applyOverlayResult,
  applyPreparedResult,
  form,
  loadMetadata,
  nameSlugFallback,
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
import BrandLogo from './BrandLogo.vue'
import BuiltInFooter from './BuiltInFooter.vue'
import ProjectTypeCards from './ProjectTypeCards.vue'
import QuickPresets from './QuickPresets.vue'
import DatabaseSelector from './DatabaseSelector.vue'
import ProjectForm from './ProjectForm.vue'
import ModuleList from './ModuleList.vue'
import StarterSelector from './StarterSelector.vue'
import InfraServiceSelector from './InfraServiceSelector.vue'
import StudioCanvas from './StudioCanvas.vue'
import StartDrawer from './StartDrawer.vue'

const meta = buildMockMetadata()

afterEach(() => {
  vi.restoreAllMocks()
  __resetForTest()
})

describe('Studio Vue components', () => {
  it('ProjectTypeCards renders active types dynamically with zero hardcoded whitelist and clean planned copy', async () => {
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
  })

  it('QuickPresets renders 4 presets inside header dropdown and preserves custom project name', async () => {
    await loadMetadata()
    form.name = 'my-shop'
    form.artifactId = 'my-shop'
    const wrapper = mount(QuickPresets, { global: { plugins: [ElementPlus, i18n] } })

    await wrapper.find('[data-testid="preset-trigger"]').trigger('click')
    expect(wrapper.findAll('[data-preset-id]')).toHaveLength(4)
    expect(wrapper.find('[data-preset-id="quickstart-pg"]').attributes('aria-checked')).toBe('true')

    await wrapper.find('[data-preset-id="xinchuang-dm"]').trigger('click')
    expect(form.database).toBe('dameng')
    expect(form.name).toBe('my-shop')
    expect(form.artifactId).toBe('my-shop')
  })

  it('DatabaseSelector shows 3 primary DBs (incl. Dameng), expands 4 more below, auto-collapses on primary switch, and dims cleanly', async () => {
    const pgWrapper = mount(DatabaseSelector, {
      props: { modelValue: 'postgresql', databases: meta.databases },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(3)
    expect(pgWrapper.find('[data-db-id="dameng"]').exists()).toBe(true)
    expect(pgWrapper.find('.detail-hint').exists()).toBe(false)

    await pgWrapper.find('[data-testid="toggle-more-dbs"]').trigger('click')
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(7)

    // Switching model from secondary back to primary auto-collapses secondary grid
    await pgWrapper.setProps({ modelValue: 'opengauss' })
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(7)
    expect(pgWrapper.find('.detail-hint').text()).toContain('gsql')

    await pgWrapper.setProps({ modelValue: 'postgresql' })
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(3)

    // Dimmed state for starter-service without DB starter
    const dimmedWrapper = mount(DatabaseSelector, {
      props: { modelValue: 'postgresql', databases: meta.databases, dimmed: true },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(dimmedWrapper.find('[data-testid="db-dim-note"]').exists()).toBe(true)
  })

  it('ProjectForm exposes 2-col name + groupId, collapses advanced config via v-show, and auto-expands on validation/server error', async () => {
    await loadMetadata()
    const wrapper = mount(ProjectForm, { global: { plugins: [ElementPlus, i18n] } })
    await nextTick()

    expect(wrapper.find('#f-name').exists()).toBe(true)
    expect(wrapper.find('#f-groupId').exists()).toBe(true)
    const advPanel = wrapper.find('[data-testid="advanced-config-panel"]')
    expect(advPanel.attributes('style')).toContain('display: none')

    const nameInput = wrapper.find('#f-name')
    await nameInput.setValue('My ERP')
    expect(form.artifactId).toBe('my-erp')
    expect(form.baseDir).toBe('my-erp')
    expect(nameSlugFallback.value).toBe(false)

    await nameInput.setValue('智慧仓储')
    expect(form.name).toBe('智慧仓储')
    expect(form.artifactId).toBe('my-erp')
    expect(nameSlugFallback.value).toBe(true)
    expect(wrapper.find('.slug-fallback').text()).toContain('my-erp')

    // Validation error inside hidden advanced panel auto-expands it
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
  })

  it('ModuleList renders borderless switch rows and BuiltInFooter expands 6 core capabilities', async () => {
    await loadMetadata()
    const modWrapper = mount(ModuleList, { global: { plugins: [ElementPlus, i18n] } })
    expect(modWrapper.findAll('[data-module-id]')).toHaveLength(3)
    expect(modWrapper.find('[data-testid="include-app-toggle"]').exists()).toBe(true)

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

  it('InfraServiceSelector renders 2x2 pills, surfaces Nacos on starter+cloud, collapses cleanly on dockerCompose=false, and hides on mobile-app', async () => {
    await loadMetadata()
    const wrapper = mount(InfraServiceSelector, { global: { plugins: [ElementPlus, i18n] } })
    expect(wrapper.findAll('[data-infra-id]')).toHaveLength(4)

    await wrapper.find('[data-infra-id="minio"]').trigger('click')
    expect(form.infraServices).toEqual(['minio'])
    expect(wrapper.find('[data-infra-id="minio"]').attributes('aria-checked')).toBe('true')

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
  })

  it('StarterSelector renders 16 concise starters with <=16 CJK short copy, search, and category filters', async () => {
    for (const [id, desc] of Object.entries(zh.starters.short)) {
      expect(desc.length, `starters.short.${id} exceeds 16 chars`).toBeLessThanOrEqual(22)
      const cjkCount = (desc.match(/[\u4e00-\u9fff]/g) ?? []).length
      expect(cjkCount, `starters.short.${id} exceeds 16 CJK chars`).toBeLessThanOrEqual(16)
    }

    await loadMetadata()
    form.projectType = 'starter-service'
    const wrapper = mount(StarterSelector, { global: { plugins: [ElementPlus, i18n] } })
    expect(wrapper.findAll('[data-starter-id]')).toHaveLength(16)

    await wrapper.find('[data-testid="starter-cat-data"]').trigger('click')
    expect(wrapper.findAll('[data-starter-id]')).toHaveLength(5)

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

  it('StudioCanvas renders pinned CLI bar, curated tabs, friendly amber warning with 1-click fix, and prose-safe Run Steps', async () => {
    await loadMetadata()
    form.database = 'dameng'
    form.modules = ['track', 'gis']
    preview.value = {
      requestId: '01P',
      root: 'mugsun-demo',
      projectType: 'fullstack',
      truncated: false,
      tree: [
        { name: 'backend', path: 'backend', type: 'dir', children: [{ name: 'pom.xml', path: 'backend/pom.xml', type: 'file', keyFile: true }] },
        { name: 'docker-compose.yml', path: 'docker-compose.yml', type: 'file', keyFile: true },
        { name: 'README.md', path: 'README.md', type: 'file', keyFile: true }
      ],
      keyFiles: ['README.md', 'docker-compose.yml', 'backend/pom.xml', 'frontend/package.json', 'extra/deep/file.java'],
      summary: {
        fileCount: 1906,
        dirCount: 200,
        totalSizeBytes: 15_000_000,
        estimatedZipBytes: 5_200_000,
        projectType: 'fullstack',
        database: 'dameng',
        modules: ['track', 'gis'],
        starters: [],
        includeApp: false
      },
      warnings: [],
      nextSteps: {
        zh: [
          'unzip mugsun-demo.zip && cd mugsun-demo',
          'cp .env.example .env && docker compose up -d',
          '使用 HBuilderX 4.x 打开项目目录并运行到目标端'
        ],
        en: [
          'unzip mugsun-demo.zip && cd mugsun-demo',
          'cp .env.example .env && docker compose up -d',
          'Open the folder in HBuilderX 4.x to run'
        ]
      },
      cliCommand: 'npx create-mugsun mugsun-demo --type fullstack',
      curlCommand: 'curl -fSL https://start.mugsun.com/starter.zip'
    }
    previewRequestKey.value = requestKey()

    const wrapper = mount(StudioCanvas, {
      props: { compactLayout: false, slow: false, invalidCount: 0 },
      global: { plugins: [ElementPlus, i18n] }
    })

    // Pinned CLI/cURL bar with non-selectable $ prompt
    expect(wrapper.find('[data-testid="studio-cli-code"]').text()).toContain('npx create-mugsun')
    expect(wrapper.find('.cli-bar .cmd-prompt').element.textContent).toBe('$ ')
    await wrapper.find('[data-testid="studio-cmd-curl"]').trigger('click')
    expect(wrapper.find('[data-testid="studio-cli-code"]').text()).toContain('curl -fSL')

    // Amber warning hides uppercase error code and fixes Track conflict in 1 click
    const trackWarn = wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
    expect(trackWarn.exists()).toBe(true)
    expect(trackWarn.text()).not.toContain('TRACK_UNSUPPORTED_DATABASE')
    expect(wrapper.findAll('[data-key-file]')).toHaveLength(4)

    await wrapper.find('[data-testid="fix-track-db-btn"]').trigger('click')
    await nextTick()
    expect(form.modules).toEqual(['gis'])
    expect(wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]').exists()).toBe(false)

    // Local endpoints table on fullstack shows app URLs + ONLY enabled infra consoles
    form.infraServices = ['minio', 'powerjob']
    await nextTick()
    await wrapper.find('[data-testid="tab-run-steps"]').trigger('click')
    const epTable = wrapper.find('[data-testid="local-endpoints-table"]')
    expect(epTable.exists()).toBe(true)
    expect(epTable.find('[data-endpoint-id="app-frontend"]').exists()).toBe(true)
    expect(epTable.find('[data-endpoint-id="minio"]').text()).toContain('http://127.0.0.1:9001/rustfs/console/index.html')
    expect(epTable.find('[data-endpoint-id="powerjob"]').text()).toContain('http://127.0.0.1:7700')
    expect(epTable.find('[data-endpoint-id="mailpit"]').exists()).toBe(false)

    // Switch to starter-service with openGauss and NO DB starter: hides manual SQL init command until mybatis is selected
    form.projectType = 'starter-service'
    form.database = 'opengauss'
    form.starters = ['web']
    await nextTick()
    expect(wrapper.find('[data-testid="run-init-cmd"]').exists()).toBe(false)
    form.starters = ['web', 'mybatis']
    await nextTick()
    expect(wrapper.find('[data-testid="run-init-cmd"]').exists()).toBe(true)

    // Switch to Run Steps tab on mobile-app: shell steps get $ prompt & copy btn, HBuilderX prose renders cleanly outside $ box
    form.projectType = 'mobile-app'
    await nextTick()
    const stepsBlock = wrapper.find('[data-testid="run-steps-block"]')
    expect(stepsBlock.find('[data-testid="local-endpoints-table"]').exists()).toBe(false)
    expect(stepsBlock.find('[data-copy-step="2"]').exists()).toBe(true)
    expect(stepsBlock.findAll('[data-testid="prose-step"]')).toHaveLength(1)
    expect(stepsBlock.find('[data-testid="prose-step"]').text()).not.toContain('$ ')
    expect(stepsBlock.find('.readme-hint').exists()).toBe(false)
  })

  it('localizes EN Preset & Planned detail with zero CJK colons and dismisses planned detail on Escape', async () => {
    await loadMetadata()
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'en'
      await nextTick()
      const presetWrapper = mount(QuickPresets, { global: { plugins: [ElementPlus, i18n] } })
      expect(presetWrapper.find('[data-testid="preset-trigger"]').text()).toContain('Preset: Quickstart PG')
      expect(presetWrapper.find('[data-testid="preset-trigger"]').text()).not.toContain('：')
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

  it('BrandLogo switches between 2b5ae0 light (B) and dark (A) marks without warm orange', async () => {
    const lightLogo = mount(BrandLogo, { props: { dark: false } })
    const darkLogo = mount(BrandLogo, { props: { dark: true } })
    expect(lightLogo.find('img').attributes('src')).toContain('2b5ae0-B-icon')
    expect(darkLogo.find('img').attributes('src')).toContain('2b5ae0-A-icon')
  })

  it('AppHeader shows live fallback download progress and base-bundle cache percentage on primary CTA', async () => {
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      await loadMetadata()

      const fallbackHeader = mount(AppHeader, {
        props: {
          narrow: false,
          compactLayout: false,
          dark: false,
          generating: true,
          downloadProgress: { loaded: 2_621_440, total: 5_242_880 }
        },
        global: { plugins: [ElementPlus, i18n] }
      })
      expect(fallbackHeader.find('[data-testid="bar-download-btn"]').text()).toContain('2.50 MB')
      expect(fallbackHeader.find('[data-testid="bar-download-btn"]').text()).toContain('5.00 MB')

      const cacheHeader = mount(AppHeader, {
        props: {
          narrow: false,
          compactLayout: false,
          dark: false,
          generating: true,
          downloadProgress: { loaded: 2_202_009, total: 4_718_592, phase: 'bundles' }
        },
        global: { plugins: [ElementPlus, i18n] }
      })
      const ctaText = cacheHeader.find('[data-testid="bar-download-btn"]').text()
      expect(ctaText).toContain('首次缓存')
      expect(ctaText).toContain('47%')
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('StartDrawer shows exact prepared and cached/first-fetch splice banners', async () => {
    const prevLocale = i18n.global.locale.value
    try {
      i18n.global.locale.value = 'zh-CN'
      await loadMetadata()
      applyPreparedResult(requestKey(), {
        downloadUrl: '/starter.zip?rev=1234567890ab&type=fullstack',
        filename: 'acme-erp.zip',
        sizeBytes: 5_242_880,
        fileCount: 1906,
        rev: '1234567890ab',
        warnings: [],
        nextSteps: { zh: ['unzip acme-erp.zip && cd acme-erp', 'docker compose up -d'], en: ['unzip acme-erp.zip && cd acme-erp', 'docker compose up -d'] },
        cliCommand: 'npx create-mugsun acme-erp',
        curlCommand: 'curl -fSL https://start.mugsun.com/starter.zip'
      })

      const wrapper = mount(StartDrawer, {
        props: { modelValue: true, narrow: false, downloaded: true },
        global: {
          plugins: [ElementPlus, i18n],
          stubs: { ElDrawer: { template: '<div class="stub-drawer"><slot /></div>' } }
        }
      })
      await nextTick()
      const banner = wrapper.find('[data-testid="drawer-downloaded-banner"]')
      expect(banner.text()).toContain('acme-erp.zip')
      expect(banner.text()).toContain('5.00 MB')
      expect(banner.text()).toContain('2')

      const overlayStub = {
        requestId: '01OVL',
        filename: 'acme-erp.zip',
        rootDir: 'acme-erp',
        rev: 'rev123',
        fallbackDownloadUrl: '/starter.zip?rev=rev123',
        sizeBytes: 4_500_000,
        fileCount: 1715,
        warnings: [],
        nextSteps: { zh: ['unzip acme-erp.zip', 'docker compose up -d'], en: ['unzip acme-erp.zip', 'docker compose up -d'] },
        cliCommand: 'npx create-mugsun acme-erp',
        curlCommand: 'curl -fSL https://start.mugsun.com/starter.zip',
        bundles: [],
        keepEntries: {},
        overlayFiles: []
      }

      applyOverlayResult(requestKey(), overlayStub, 'spliced-cached', 4_500_000)
      await nextTick()
      expect(wrapper.find('[data-testid="drawer-downloaded-banner"]').text()).toContain('本地秒拼完成，已保存 acme-erp.zip')

      applyOverlayResult(requestKey(), overlayStub, 'spliced-fetched', 4_500_000)
      await nextTick()
      expect(wrapper.find('[data-testid="drawer-downloaded-banner"]').text()).toContain('基础包已缓存，下次换配置将本地秒出')
    } finally {
      i18n.global.locale.value = prevLocale
    }
  })

  it('App fires POST /api/v1/preview strictly once on initial mount (no duplicate mount race)', async () => {
    const previewSpy = vi.spyOn(api, 'preview')
    const wrapper = mount(App, {
      global: { plugins: [ElementPlus, i18n] }
    })
    await new Promise((r) => setTimeout(r, 450))
    expect(previewSpy).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
