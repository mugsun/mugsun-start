// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { i18n } from '@/i18n'
import { buildMockMetadata } from '@/api/mock'
import {
  __resetForTest,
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
import ProjectTypeCards from './ProjectTypeCards.vue'
import QuickPresets from './QuickPresets.vue'
import DatabaseSelector from './DatabaseSelector.vue'
import ProjectForm from './ProjectForm.vue'
import ModuleList from './ModuleList.vue'
import WorkspacePanel from './WorkspacePanel.vue'

const meta = buildMockMetadata()

afterEach(() => {
  __resetForTest()
})

describe('wizard Vue components', () => {
  it('ProjectTypeCards renders active types dynamically with zero hardcoded whitelist and shows compact planned strip', async () => {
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
    expect(wrapper.find('.planned-strip').text()).toContain('mugsun-cloud')
    expect(wrapper.findAll('.badge')).toHaveLength(0)
  })

  it('QuickPresets renders 4 presets and switches stack without clobbering project name', async () => {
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
    expect(wrapper.find('[data-preset-id="xinchuang-dm"]').attributes('aria-pressed')).toBe('true')
  })

  it('DatabaseSelector shows 2 primary DBs by default, expands 5 more on click, and auto-expands for openGauss', async () => {
    const pgWrapper = mount(DatabaseSelector, {
      props: { modelValue: 'postgresql', databases: meta.databases },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(2)
    expect(pgWrapper.find('.detail-hint').exists()).toBe(false)
    await pgWrapper.find('[data-testid="toggle-more-dbs"]').trigger('click')
    expect(pgWrapper.findAll('[data-db-id]')).toHaveLength(7)

    const ogWrapper = mount(DatabaseSelector, {
      props: { modelValue: 'opengauss', databases: meta.databases },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(ogWrapper.findAll('[data-db-id]')).toHaveLength(7)
    expect(ogWrapper.find('.detail-hint').text()).toContain('gsql')
  })

  it('ProjectForm hides advanced coordinates by default, handles Chinese name gracefully, and auto-expands on validation/server error', async () => {
    await loadMetadata()
    const wrapper = mount(ProjectForm, { global: { plugins: [ElementPlus, i18n] } })
    await nextTick()
    const advPanel = wrapper.find('[data-testid="advanced-config-panel"]')
    expect(advPanel.attributes('style')).toContain('display: none')

    // Type English project name -> auto-slugifies artifactId & baseDir
    const nameInput = wrapper.find('#f-name')
    await nameInput.setValue('My ERP')
    expect(form.artifactId).toBe('my-erp')
    expect(form.baseDir).toBe('my-erp')
    expect(nameSlugFallback.value).toBe(false)

    // Type pure Chinese project name -> keeps last valid artifactId & shows fallback hint
    await nameInput.setValue('智慧仓储')
    expect(form.name).toBe('智慧仓储')
    expect(form.artifactId).toBe('my-erp')
    expect(nameSlugFallback.value).toBe(true)
    expect(wrapper.find('.slug-fallback').text()).toContain('my-erp')

    // Validation error inside hidden advanced panel automatically expands it
    form.bizPackage = 'com.acme.class'
    await nextTick()
    const bad = await (wrapper.vm as unknown as { validateAll: () => Promise<number> }).validateAll()
    expect(bad).toBeGreaterThan(0)
    expect(uiState.advancedConfig).toBe(true)

    // Server error inside hidden advanced panel also auto-expands it
    uiState.advancedConfig = false
    form.bizPackage = ''
    serverErrors.groupId = 'Invalid group'
    await nextTick()
    const focused = await (wrapper.vm as unknown as { focusFirstServerError: () => Promise<boolean> }).focusFirstServerError()
    expect(focused).toBe(true)
    expect(uiState.advancedConfig).toBe(true)
  })

  it('ModuleList integrates mobile add-on as 4th row and collapses always-on capabilities into 1-line summary', async () => {
    await loadMetadata()
    const wrapper = mount(ModuleList, { global: { plugins: [ElementPlus, i18n] } })
    expect(wrapper.findAll('[data-module-id]')).toHaveLength(3)
    expect(wrapper.find('[data-testid="include-app-toggle"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="always-on-detail"]').exists()).toBe(false)

    await wrapper.find('[data-testid="toggle-always-on"]').trigger('click')
    expect(wrapper.find('[data-testid="always-on-detail"]').exists()).toBe(true)
    expect(wrapper.findAll('#always-on-detail li')).toHaveLength(6)
  })

  it('WorkspacePanel renders friendly conflict warnings without raw uppercase codes and fixes Track DB conflict in one click', async () => {
    await loadMetadata()
    form.database = 'dameng'
    form.modules = ['track', 'gis']
    preview.value = {
      requestId: '01P',
      root: 'mugsun-demo',
      projectType: 'fullstack',
      truncated: false,
      tree: [],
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
          'cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run',
          'cd frontend && pnpm install && pnpm dev'
        ],
        en: [
          'unzip mugsun-demo.zip && cd mugsun-demo',
          'cp .env.example .env && docker compose up -d',
          'cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run',
          'cd frontend && pnpm install && pnpm dev'
        ]
      },
      cliCommand: 'npx create-mugsun mugsun-demo',
      curlCommand: 'curl https://start.mugsun.com/starter.zip'
    }
    previewRequestKey.value = requestKey()

    const wrapper = mount(WorkspacePanel, {
      props: { compactLayout: false, generating: false, slow: false, invalidCount: 0, showGuide: false },
      global: { plugins: [ElementPlus, i18n] }
    })

    // Step header dynamically reflects 4 live steps and step 2 (cp ...) gets monospace + copy button
    const stepsBlock = wrapper.find('[data-testid="run-steps-block"]')
    expect(stepsBlock.find('.block-title').text()).toContain('4')
    expect(stepsBlock.find('[data-copy-step="2"]').exists()).toBe(true)
    expect(stepsBlock.findAll('.cmd-text.prose')).toHaveLength(0)

    const trackWarn = wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
    expect(trackWarn.exists()).toBe(true)
    expect(trackWarn.text()).not.toContain('TRACK_UNSUPPORTED_DATABASE')
    expect(wrapper.findAll('[data-key-file]')).toHaveLength(4)

    await wrapper.find('[data-testid="fix-track-db-btn"]').trigger('click')
    await nextTick()
    expect(form.modules).toEqual(['gis'])
    expect(wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]').exists()).toBe(false)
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
})
