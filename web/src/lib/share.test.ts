import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { fromQuery, toQuery } from './share'

const meta = buildMockMetadata()

describe('share URL serialization', () => {
  it('round-trips fullstack with dialect, modules, bizPackage, appOptions, and delivery flags', () => {
    const qs = toQuery(
      {
        projectType: 'fullstack',
        groupId: 'com.acme',
        artifactId: 'erp-suite',
        name: 'ERP Suite',
        baseDir: 'erp-suite',
        bizPackage: 'com.acme.erp',
        version: '2.0.0',
        database: 'dameng',
        modules: ['gis', 'ai'],
        includeApp: true,
        appOptions: {
          appName: 'ERP Mobile',
          appSlug: 'erp-mobile',
          adapter: 'mugsun-boot',
          apiBaseUrl: 'https://api.acme.com',
          harmonyBundleName: 'com.acme.erp',
          cleanDemo: true
        },
        deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: false }
      },
      meta
    )
    const parsed = fromQuery(`?${qs}`, meta)
    expect(parsed.projectType).toBe('fullstack')
    expect(parsed.database).toBe('dameng')
    expect(parsed.modules).toEqual(['gis', 'ai'])
    expect(parsed.bizPackage).toBe('com.acme.erp')
    expect(parsed.includeApp).toBe(true)
    expect(parsed.appOptions?.harmonyBundleName).toBe('com.acme.erp')
    expect(parsed.appOptions?.cleanDemo).toBe(true)
    expect(parsed.deliveryOptions).toEqual({ dockerCompose: false, githubCi: false })
  })

  it('preserves explicit empty starters on starter-service and accepts aliases (projectType, db)', () => {
    const parsed = fromQuery('?projectType=starter-service&db=mysql&starters=', meta)
    expect(parsed.projectType).toBe('starter-service')
    expect(parsed.database).toBe('mysql')
    expect(parsed.starters).toEqual([])
  })

  it('drops planned projectType (cloud), unknown databases/modules, invalid harmonyBundleName, and path traversal baseDir', () => {
    const parsed = fromQuery(
      '?type=cloud&database=sqlite&modules=gis,ghost&infra=minio,ghost&baseDir=../hack&harmonyBundleName=com.example.bad&packageName=com.acme.class',
      meta
    )
    expect(parsed.projectType).toBeUndefined()
    expect(parsed.database).toBeUndefined()
    expect(parsed.modules).toEqual(['gis'])
    expect(parsed.infraServices).toEqual(['minio'])
    expect(parsed.baseDir).toBeUndefined()
    expect(parsed.packageName).toBeUndefined()
    expect(parsed.appOptions).toBeUndefined()
  })

  it('round-trips infraServices and accepts ?infra= alias', () => {
    const qs = toQuery(
      {
        projectType: 'fullstack',
        database: 'postgresql',
        infraServices: ['minio', 'powerjob'],
        deliveryOptions: { dockerCompose: true, dockerfile: true, githubCi: true }
      },
      meta
    )
    expect(qs).toContain('infraServices=minio%2Cpowerjob')
    expect(fromQuery(`?${qs}`, meta).infraServices).toEqual(['minio', 'powerjob'])
    expect(fromQuery('?infra=mailpit,observability', meta).infraServices).toEqual(['mailpit', 'observability'])
  })
})
