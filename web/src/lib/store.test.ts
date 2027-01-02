import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { api, ApiError } from '@/api'
import { buildMockMetadata, setMockMode } from '@/api/mock'
import { toQuery } from './share'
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
  manual,
  metaState,
  nameSlugFallback,
  onArtifactIdInput,
  onDownloadRateLimited,
  onProjectNameInput,
  plannedProjectTypes,
  preview,
  previewCooldown,
  previewFileData,
  previewFilePath,
  previewFileState,
  previewState,
  previewRequestKey,
  removeModule,
  restoreArtifactId,
  serverErrors,
  toRequest,
  uiState
} from './store'

afterEach(() => {
  setMockMode(null)
  __resetForTest()
})

describe('store', () => {
  it.each(['apiBaseUrl', 'appApiBaseUrl', 'appOptions.apiBaseUrl'])('round trips an empty %s through sharing', async (key) => {
    applyQuery(`?type=mobile-app&appSlug=my--app--&${key}=`)
    await loadMetadata()
    await nextTick()
    const request = toRequest()
    expect(request.baseDir).toBe('my-app')
    expect(request.appOptions?.apiBaseUrl).toBe('')
    expect(new URLSearchParams(toQuery(request)).get('apiBaseUrl')).toBe('')
    expect(effectiveCliCommand.value).toContain("--app-api-url ''")
    expect(effectiveCurlCommand.value).toContain('"apiBaseUrl": ""')
  })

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

  it('keeps a shared backend package and defaults blank versions', async () => {
    applyQuery('?type=backend&artifactId=shop-api&packageName=com.acme.shop')
    await loadMetadata()
    const version = toRequest().version
    expect(version).toBeTruthy()
    form.version = '   '
    expect(toRequest()).toMatchObject({ packageName: 'com.acme.shop', version })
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

  it('auto-slugifies project name, falls back cleanly on Chinese names, respects manual artifactId, and supports removeModule', async () => {
    await loadMetadata()
    onProjectNameInput('Order Center')
    await nextTick()
    expect(form.artifactId).toBe('order-center')
    expect(form.baseDir).toBe('order-center')
    expect(form.packageName).toBe('com.example.order_center')
    expect(nameSlugFallback.value).toBe(false)

    // Pure Chinese keeps existing valid slug and toggles fallback hint
    onProjectNameInput('订单中心')
    await nextTick()
    expect(form.name).toBe('订单中心')
    expect(form.artifactId).toBe('order-center')
    expect(nameSlugFallback.value).toBe(true)

    // Manual artifactId locks linkage until restored
    form.artifactId = 'custom-id'
    onArtifactIdInput()
    onProjectNameInput('New Portal')
    await nextTick()
    expect(form.artifactId).toBe('custom-id')
    expect(manual.artifactId).toBe(true)
    restoreArtifactId()
    expect(form.artifactId).toBe('new-portal')
    expect(manual.artifactId).toBe(false)

    // One-click removeModule removes track cleanly
    form.modules = ['gis', 'track', 'ai']
    removeModule('track')
    expect(form.modules).toEqual(['gis', 'ai'])
  })

  it('auto-expands advanced panels when share URL restores non-default coordinates or mobile compliance fields', async () => {
    applyQuery('?type=backend&groupId=com.acme&bizPackage=com.acme.erp&includeApp=true&harmonyBundleName=com.acme.erp')
    await loadMetadata()
    expect(uiState.advancedConfig).toBe(true)
    expect(uiState.addonAdvanced).toBe(true)
  })

  it('sanitizes infraServices in toRequest() across projectTypes, starters, and dockerCompose toggles without losing visual state', async () => {
    await loadMetadata()
    form.infraServices = ['minio', 'powerjob']
    expect(toRequest().infraServices).toEqual(['minio', 'powerjob'])

    // Disabling dockerCompose sanitizes request to [] while retaining form.infraServices
    form.deliveryOptions.dockerCompose = false
    expect(toRequest().infraServices).toEqual([])
    form.deliveryOptions.dockerCompose = true
    expect(toRequest().infraServices).toEqual(['minio', 'powerjob'])

    // Switching to starter-service drops fullstack-only minio/powerjob from request
    form.projectType = 'starter-service'
    expect(toRequest().infraServices).toEqual([])

    // Adding nacos without cloud starter stays sanitized until cloud is selected
    form.infraServices = ['nacos']
    expect(toRequest().infraServices).toEqual([])
    form.starters = [...form.starters, 'cloud']
    expect(toRequest().infraServices).toEqual(['nacos'])

    // Switching to mobile-app omits infraServices completely
    form.projectType = 'mobile-app'
    expect(toRequest().infraServices).toBeUndefined()
  })
})

it.each(['database', 'module', 'both'])('invalidates stale previews on catalog removal of %s', async removal => {
  await loadMetadata()
  form.database = 'mysql'
  form.modules = ['gis', 'ai']
  await loadPreview()
  expect(preview.value).not.toBeNull()
  previewFilePath.value = 'v1'
  const updated = buildMockMetadata()
  if (removal !== 'module') updated.databases = updated.databases.filter(d => d.id !== 'mysql')
  if (removal !== 'database') updated.modules = updated.modules.filter(m => m.id !== 'gis')
  const refresh = vi.spyOn(api, 'getMetadata').mockResolvedValueOnce(updated)
  try {
    await loadMetadata()
    expect(form.database).toBe(removal === 'module' ? 'mysql' : updated.defaults.database)
    expect(form.modules).toEqual(removal === 'database' ? ['gis', 'ai'] : ['ai'])
    expect(preview.value).toBeNull()
    expect(previewState.value).toBe('idle')
    expect(previewRequestKey.value).toBe('')
    expect(previewFilePath.value).toBeNull()
  } finally {
    refresh.mockRestore()
  }
})
