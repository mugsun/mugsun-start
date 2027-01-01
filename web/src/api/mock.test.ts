import { afterEach, describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { createHttpApi } from './http'
import { MOCK_BASE, buildMockMetadata, mockFetch, setMockMode } from './mock'
import { spliceZip } from '../lib/zipSplice'
import mockCatalog from './mockCatalog.json'

const siblingCatalogs = import.meta.glob('../../../catalog/catalog.json', { eager: true, import: 'default' })

afterEach(() => {
  setMockMode(null)
})

describe('mock API & catalog SSOT alignment', () => {
  it('mockCatalog.json matches ../catalog/catalog.json exactly when sibling catalog exists', () => {
    const ssot = Object.values(siblingCatalogs)[0]
    if (ssot) {
      expect(mockCatalog).toEqual(ssot)
    }
    const meta = buildMockMetadata()
    expect(meta.platform.springBootVersion).toBe('4.1.4')
    expect(meta.platform.jacksonVersion).toBe('3.1.9')
    expect(meta.platform.mugsunCoreVersion).toBe('2.0.0')
    expect(meta.databases.map((d) => d.id)).toEqual([
      'postgresql',
      'mysql',
      'dameng',
      'opengauss',
      'kingbase',
      'oracle',
      'sqlserver'
    ])
    expect(meta.starters.length).toBe(17)
  })

  it('reports provenance only for ready sources, using the catalog template versions', async () => {
    for (const ready of [true, false]) {
      setMockMode(ready ? null : 'meta-degraded')
      const response = await mockFetch(MOCK_BASE + '/healthz')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.status).toBe(ready ? 'UP' : 'DEGRADED')
      expect(body.catalogVersion).toBe(mockCatalog.catalogVersion)
      for (const repo of ['boot', 'pc', 'app'] as const) {
        expect(body.sources[repo]).toStrictEqual({
          ready,
          version: mockCatalog.platform[`${repo}Version`],
          mode: 'local',
          ...(ready ? { provenance: { origin: 'local', commit: 'unknown', tag: '', sha256: '' } } : {})
        })
      }
    }
  })

  it('supports preview, preview/file, and zip across all 4 active project types', async () => {
    const client = createHttpApi(MOCK_BASE, mockFetch)

    // 1. fullstack with gis+ai, bizPackage, includeApp
    const fsReq = {
      projectType: 'fullstack',
      groupId: 'com.acme',
      artifactId: 'acme-erp',
      bizPackage: 'com.acme.erp',
      database: 'mysql',
      modules: ['gis', 'ai'],
      includeApp: true,
      appOptions: {
        appName: 'Acme Mobile',
        appSlug: 'acme-mobile',
        adapter: 'mugsun-boot',
        apiBaseUrl: 'https://api.acme.com',
        harmonyBundleName: 'com.acme.mobile'
      }
    }
    const fsPreview = await client.preview(fsReq, { locale: 'zh-CN' })
    expect(fsPreview.warnings.some((w) => w.code === 'DIALECT_EXTENSION_FALLBACK')).toBe(true)
    expect(fsPreview.keyFiles).toContain('backend/pom.xml')
    expect(fsPreview.keyFiles).toContain('mobile/config/env.ts')
    expect(fsPreview.cliCommand).toContain('--include-app')

    const bizFile = await client.previewFile(fsReq, 'backend/acme-erp-biz/src/main/java/com/acme/erp/controller/AcmeErpBizController.java', {
      locale: 'zh-CN'
    })
    expect(bizFile.language).toBe('java')
    expect(bizFile.content).toContain('package com.acme.erp.controller;')

    // 2. backend with opengauss + track -> two warnings
    const bkPreview = await client.preview(
      { projectType: 'backend', groupId: 'com.acme', artifactId: 'erp-api', database: 'opengauss', modules: ['track'] },
      { locale: 'en' }
    )
    expect(bkPreview.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['TRACK_UNSUPPORTED_DATABASE', 'FLYWAY_MANUAL_INIT_REQUIRED'])
    )

    // 3. starter-service with mybatis + cache + cloud
    const stReq = {
      projectType: 'starter-service',
      groupId: 'com.acme',
      artifactId: 'order-svc',
      packageName: 'com.acme.order',
      database: 'dameng',
      starters: ['web', 'mybatis', 'cache', 'cloud']
    }
    const stPreview = await client.preview(stReq, { locale: 'zh-CN' })
    expect(stPreview.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['STARTER_DATABASE_TEST_H2', 'STARTER_REDIS_DEV_FALLBACK', 'STARTER_CLOUD_OFFLINE_TEST'])
    )
    const pom = await client.previewFile(stReq, 'pom.xml', { locale: 'zh-CN' })
    expect(pom.content).toContain('DmJdbcDriver18')
    expect(pom.content).toContain('mugsun-starter-mybatis')

    // 4. mobile-app standalone
    const mobReq = {
      projectType: 'mobile-app',
      baseDir: 'shop-mobile',
      appOptions: {
        appName: 'Shop Mobile',
        appSlug: 'shop-mobile',
        adapter: 'rest',
        apiBaseUrl: 'https://shop.acme.com',
        harmonyBundleName: 'com.acme.shop'
      }
    }
    const mobPreview = await client.preview(mobReq, { locale: 'zh-CN' })
    expect(mobPreview.summary.database).toBeNull()
    const harmony = await client.previewFile(mobReq, 'harmony-configs/AppScope/app.json5', { locale: 'zh-CN' })
    expect(harmony.content).toContain('"bundleName": "com.acme.shop"')

    const zip = await client.generate(mobReq, { locale: 'zh-CN' })
    expect(zip.fileName).toBe('shop-mobile.zip')
  })

  it('enforces contract error rules: planned cloud, path traversal, binary file, forbidden harmony prefix, truncation', async () => {
    const client = createHttpApi(MOCK_BASE, mockFetch)

    await expect(client.preview({ projectType: 'cloud' }, { locale: 'en' })).rejects.toMatchObject({
      status: 400,
      code: 'UNSUPPORTED_OPTION'
    })

    await expect(
      client.previewFile({ projectType: 'starter-service', starters: ['web'] }, '../etc/passwd', { locale: 'en' })
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_PARAMETER'
    })

    await expect(
      client.previewFile({ projectType: 'fullstack', artifactId: 'demo' }, 'frontend/public/favicon.ico', { locale: 'en' })
    ).rejects.toMatchObject({
      status: 400,
      code: 'BINARY_FILE_NOT_PREVIEWABLE'
    })

    await expect(
      client.preview(
        {
          projectType: 'mobile-app',
          appOptions: { appName: 'A', appSlug: 'my-app', adapter: 'rest', harmonyBundleName: 'com.example.bad' }
        },
        { locale: 'en' }
      )
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_PARAMETER'
    })

    setMockMode('preview-file-truncated')
    const trunc = await client.previewFile({ projectType: 'starter-service', starters: ['web'] }, 'pom.xml', { locale: 'zh-CN' })
    expect(trunc.truncated).toBe(true)
    expect(trunc.sizeBytes).toBeGreaterThan(262_144)
  })

  it('supports POST /api/v1/generate/prepare and mirrors all download fault injection modes', async () => {
    const client = createHttpApi(MOCK_BASE, mockFetch)
    const prep = await client.prepareGenerate(
      { projectType: 'fullstack', groupId: 'com.acme', artifactId: 'acme-erp', baseDir: 'acme-erp', database: 'postgresql' },
      { locale: 'zh-CN' }
    )
    expect(prep.filename).toBe('acme-erp.zip')
    expect(prep.sizeBytes).toBeGreaterThan(0)
    expect(prep.fileCount).toBeGreaterThan(0)
    expect(prep.downloadUrl).toMatch(/^\/starter\.zip\?rev=mock[0-9a-f]{8}&/)
    expect(prep.cliCommand).toContain('acme-erp')
    expect(prep.curlCommand).toContain('acme-erp.zip')

    setMockMode('download-429')
    await expect(client.prepareGenerate({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 2
    })

    setMockMode('download-500')
    await expect(client.prepareGenerate({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 500,
      code: 'GENERATION_FAILED'
    })

    setMockMode('prepare-404')
    await expect(client.prepareGenerate({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND'
    })
  })

  it('supports POST /api/v1/generate/overlay producing real unzippable ZIPs and all fault modes', async () => {
    const client = createHttpApi(MOCK_BASE, mockFetch)
    const ovl = await client.generateOverlay(
      { projectType: 'fullstack', groupId: 'com.acme', artifactId: 'acme-erp', baseDir: 'acme-erp', database: 'postgresql' },
      { locale: 'zh-CN' }
    )
    expect(ovl.filename).toBe('acme-erp.zip')
    expect(ovl.rootDir).toBe('acme-erp')
    expect(ovl.bundles).toEqual([])
    expect(ovl.overlayFiles.length).toBeGreaterThan(5)
    expect(ovl.fallbackDownloadUrl).toMatch(/^\/starter\.zip\?rev=mock[0-9a-f]{8}&/)

    const zipBytes = spliceZip({
      rootDir: ovl.rootDir,
      bundles: [],
      keepEntries: ovl.keepEntries,
      overlayFiles: ovl.overlayFiles
    })
    const entries = unzipSync(zipBytes)
    expect(entries['acme-erp/README.md']).toBeDefined()
    expect(entries['acme-erp/backend/pom.xml']).toBeDefined()
    expect(entries['acme-erp/frontend/package.json']).toBeDefined()

    setMockMode('download-429')
    await expect(client.generateOverlay({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 2
    })

    setMockMode('download-500')
    await expect(client.generateOverlay({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 500,
      code: 'GENERATION_FAILED'
    })

    setMockMode('overlay-404')
    await expect(client.generateOverlay({ projectType: 'fullstack' }, { locale: 'zh-CN' })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND'
    })
  })

  it('synthesizes infraServices compose, .env.example, two-doc mugsun-dialect.yml, and enforces validation errors', async () => {
    const client = createHttpApi(MOCK_BASE, mockFetch)
    const req = {
      projectType: 'fullstack',
      groupId: 'com.acme',
      artifactId: 'acme-erp',
      database: 'postgresql',
      infraServices: ['minio', 'powerjob', 'mailpit', 'observability']
    }
    const pv = await client.preview(req, { locale: 'zh-CN' })
    expect(pv.summary.infraServices).toEqual(['minio', 'powerjob', 'observability', 'mailpit'])
    expect(pv.keyFiles).toContain('.env.example')
    expect(pv.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['MINIO_ADMIN_ENABLE_REQUIRED', 'POWERJOB_APP_INIT_REQUIRED', 'OBSERVABILITY_MEMORY_NOTICE'])
    )

    const compose = await client.previewFile(req, 'docker-compose.yml', { locale: 'zh-CN' })
    expect(compose.content).toContain('rustfs/rustfs:1.1.0')
    expect(compose.content).toContain('powerjob/powerjob-server:5.1.0')
    expect(compose.content).toContain('axllent/mailpit:v1.24')
    expect(compose.content).toContain('docker-compose.observability.yml')

    const dialect = await client.previewFile(req, 'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml', { locale: 'zh-CN' })
    expect(dialect.content).toContain('on-profile: "!test & !prod"')
    expect(dialect.content).toContain('allow-lazy-connect-server: true')
    expect(dialect.content).toContain('allow-hosts: [localhost, 127.0.0.1, minio, rustfs]')

    // Unknown infra ID -> UNKNOWN_INFRA_SERVICE; nacos without cloud -> OPTION_NOT_APPLICABLE
    await expect(
      client.preview({ projectType: 'fullstack', infraServices: ['unknown-svc'] }, { locale: 'en' })
    ).rejects.toMatchObject({ status: 400, code: 'UNKNOWN_INFRA_SERVICE' })
    await expect(
      client.preview({ projectType: 'starter-service', starters: ['web'], infraServices: ['nacos'] }, { locale: 'en' })
    ).rejects.toMatchObject({ status: 400, code: 'OPTION_NOT_APPLICABLE' })
  })
})
