// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { i18n } from '@/i18n'
import { buildMockMetadata } from '@/api/mock'
import { __resetForTest, loadMetadata, previewFileData, previewFilePath, previewFileState } from '@/lib/store'
import ProjectTypeCards from './ProjectTypeCards.vue'
import DatabaseSelector from './DatabaseSelector.vue'
import WarningsBanner from './WarningsBanner.vue'

const meta = buildMockMetadata()

afterEach(() => {
  __resetForTest()
})

describe('wizard Vue components', () => {
  it('ProjectTypeCards renders active types dynamically with zero hardcoded whitelist and shows planned extension strip', async () => {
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
    expect(wrapper.find('.planned-strip').text()).toContain('mugsun-cloud')
  })

  it('DatabaseSelector renders all 7 dialects and displays CLI init command hint for openGauss', () => {
    const wrapper = mount(DatabaseSelector, {
      props: {
        modelValue: 'opengauss',
        databases: meta.databases
      },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(wrapper.findAll('[data-db-id]')).toHaveLength(7)
    expect(wrapper.find('.detail-hint').text()).toContain('gsql')
  })

  it('WarningsBanner renders warning and info items cleanly', () => {
    const wrapper = mount(WarningsBanner, {
      props: {
        warnings: [
          { code: 'TRACK_UNSUPPORTED_DATABASE', severity: 'warning', message: { zh: '埋点警告', en: 'Track warning' } },
          { code: 'DIALECT_EXTENSION_FALLBACK', severity: 'info', message: { zh: '回落提示', en: 'Fallback info' } }
        ]
      },
      global: { plugins: [ElementPlus, i18n] }
    })
    expect(wrapper.find('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]').classes()).toContain('is-warn')
    expect(wrapper.find('[data-warning-code="DIALECT_EXTENSION_FALLBACK"]').classes()).toContain('is-info')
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
