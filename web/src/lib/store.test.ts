import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { ApiError } from '@/api'
import { setMockMode } from '@/api/mock'
import {
  __resetForTest,
  activeProjectTypes,
  activeWarnings,
  applyQuery,
  applyServerErrors,
  beginDownload,
  downloadCooldown,
  effectiveCliCommand,
  effectiveCurlCommand,
  form,
  isMobileOnly,
  loadMetadata,
  loadPreview,
  loadPreviewFile,
  metaState,
  onDownloadRateLimited,
  plannedProjectTypes,
  preview,
  previewCooldown,
  previewFileData,
  previewFilePath,
  previewFileState,
  serverErrors,
  toRequest
} from './store'

afterEach(() => {
  setMockMode(null)
  __resetForTest()
})

describe('store', () => {
  it('hydrates 4 active types + planned cloud dynamically from metadata with zero hardcoded types', async () => {
    await loadMetadata()
    expect(metaState.value).toBe('ready')
    expect(activeProjectTypes.value.map((t) => t.id)).toEqual(['fullstack', 'backend', 'starter-service', 'mobile-app'])
    expect(plannedProjectTypes.value.map((t) => t.id)).toEqual(['cloud'])
    expect(form.projectType).toBe('fullstack')
    expect(form.database).toBe('postgresql')
  })

  it('adapts request payload and baseDir linkage across all 4 project types without inapplicable fields', async () => {
    await loadMetadata()
    form.artifactId = 'acme-erp'
    form.modules = ['gis', 'track']
    form.database = 'opengauss'
    await nextTick()

    expect(form.baseDir).toBe('acme-erp')
    expect(activeWarnings.value.map((w) => w.code)).toEqual(
      expect.arrayContaining(['TRACK_UNSUPPORTED_DATABASE', 'FLYWAY_MANUAL_INIT_REQUIRED', 'DIALECT_EXTENSION_FALLBACK'])
    )

    // Switch to starter-service -> modules omitted, starters preserved (including empty [])
    form.projectType = 'starter-service'
    form.starters = []
    await nextTick()
    const stReq = toRequest()
    expect(stReq.modules).toBeUndefined()
    expect(stReq.includeApp).toBeUndefined()
    expect(stReq.starters).toEqual([])

    // Switch to mobile-app -> Maven coords omitted, baseDir follows appSlug
    form.projectType = 'mobile-app'
    form.appOptions.appSlug = 'acme-mobile'
    await nextTick()
    expect(isMobileOnly.value).toBe(true)
    expect(form.baseDir).toBe('acme-mobile')
    const mobReq = toRequest()
    expect(mobReq.groupId).toBeUndefined()
    expect(mobReq.database).toBeUndefined()
    expect(mobReq.appOptions?.appSlug).toBe('acme-mobile')
  })

  it('restores share URL query after metadata arrives', async () => {
    applyQuery('?type=backend&database=kingbase&modules=ai&bizPackage=com.acme.erp&includeApp=true&appSlug=erp-app&harmonyBundleName=com.acme.erp')
    await loadMetadata()
    expect(form.projectType).toBe('backend')
    expect(form.database).toBe('kingbase')
    expect(form.modules).toEqual(['ai'])
    expect(form.bizPackage).toBe('com.acme.erp')
    expect(form.includeApp).toBe(true)
    expect(form.appOptions.appSlug).toBe('erp-app')
    expect(form.appOptions.harmonyBundleName).toBe('com.acme.erp')
  })

  it('cancels stale previewFile request with AbortController on rapid switching', async () => {
    await loadMetadata()
    await loadPreview()
    expect(preview.value?.keyFiles.length).toBeGreaterThan(0)

    setMockMode('preview-file-slow')
    const first = loadPreviewFile('README.md')
    setMockMode(null)
    const second = loadPreviewFile('backend/pom.xml')
    await Promise.all([first, second])

    expect(previewFilePath.value).toBe('backend/pom.xml')
    expect(previewFileState.value).toBe('ready')
    expect(previewFileData.value?.path).toBe('backend/pom.xml')
  })

  it('keeps download and preview 429 cooldowns independent and maps server field errors including appOptions', async () => {
    await loadMetadata()
    onDownloadRateLimited(new ApiError(429, 'RATE_LIMITED', '', '01DL', [], 3))
    expect(downloadCooldown.active.value).toBe(true)
    expect(previewCooldown.active.value).toBe(false)
    expect(beginDownload()).toBe(false)

    const count = applyServerErrors(
      new ApiError(400, 'INVALID_PARAMETER', 'bad', '01VAL', [
        { field: 'bizPackage', reason: 'keyword' },
        { field: 'appOptions.harmonyBundleName', reason: 'forbiddenPrefix' }
      ])
    )
    expect(count).toBe(2)
    expect(serverErrors.bizPackage).toBeTruthy()
    expect(serverErrors['appOptions.harmonyBundleName']).toBeTruthy()
  })

  it('never serves stale CLI/cURL/warnings immediately after switching projectType before preview finishes', async () => {
    await loadMetadata()
    form.database = 'opengauss'
    form.modules = ['track']
    await loadPreview()
    expect(effectiveCliCommand.value).toContain('--type fullstack')
    expect(activeWarnings.value.map((w) => w.code)).toContain('TRACK_UNSUPPORTED_DATABASE')

    // Switch immediately without awaiting next loadPreview()
    form.projectType = 'mobile-app'
    await nextTick()
    expect(effectiveCliCommand.value).toContain('--type mobile-app')
    expect(effectiveCurlCommand.value).toContain('type=mobile-app')
    expect(activeWarnings.value).toEqual([])
  })
})
