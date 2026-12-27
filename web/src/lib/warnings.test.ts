import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { computeInstantWarnings, mergeWarnings } from './warnings'

const meta = buildMockMetadata()

describe('warnings', () => {
  it('emits TRACK_UNSUPPORTED_DATABASE and DIALECT_EXTENSION_FALLBACK for Dameng + track + gis', () => {
    const list = computeInstantWarnings(
      { projectType: 'fullstack', database: 'dameng', modules: ['track', 'gis'] },
      meta
    )
    expect(list.map((w) => w.code)).toEqual(['TRACK_UNSUPPORTED_DATABASE', 'DIALECT_EXTENSION_FALLBACK'])
    expect(list[0].severity).toBe('warning')
    expect(list[1].severity).toBe('info')
  })

  it('emits FLYWAY_MANUAL_INIT_REQUIRED for openGauss and KingbaseES on fullstack/backend', () => {
    for (const db of ['opengauss', 'kingbase']) {
      const list = computeInstantWarnings({ projectType: 'backend', database: db, modules: [] }, meta)
      expect(list.map((w) => w.code)).toContain('FLYWAY_MANUAL_INIT_REQUIRED')
    }
    expect(computeInstantWarnings({ projectType: 'backend', database: 'postgresql', modules: ['gis', 'track', 'ai'] }, meta)).toEqual([])
  })

  it('emits starter test hints for mybatis/test, cache, and cloud on starter-service', () => {
    const list = computeInstantWarnings(
      { projectType: 'starter-service', database: 'mysql', starters: ['web', 'mybatis', 'cache', 'cloud'] },
      meta
    )
    expect(list.map((w) => w.code)).toEqual([
      'STARTER_DATABASE_TEST_H2',
      'STARTER_REDIS_DEV_FALLBACK',
      'STARTER_CLOUD_OFFLINE_TEST'
    ])
  })

  it('deduplicates merged instant and server warnings by code', () => {
    const instant = computeInstantWarnings({ projectType: 'backend', database: 'opengauss', modules: [] }, meta)
    const merged = mergeWarnings(instant, [
      { code: 'FLYWAY_MANUAL_INIT_REQUIRED', severity: 'warning', message: { zh: '服务端文案', en: 'Server text' } },
      { code: 'CUSTOM_SERVER_NOTICE', severity: 'info', message: { zh: '补充提示', en: 'Extra' } }
    ])
    expect(merged).toHaveLength(2)
    expect(merged.find((w) => w.code === 'FLYWAY_MANUAL_INIT_REQUIRED')?.message.zh).toBe('服务端文案')
  })

  it('emits infra service info notices when dockerCompose is active and suppresses them when disabled', () => {
    const active = computeInstantWarnings(
      {
        projectType: 'fullstack',
        database: 'postgresql',
        infraServices: ['minio', 'powerjob', 'observability'],
        deliveryOptions: { dockerCompose: true, dockerfile: true, githubCi: true }
      },
      meta
    )
    expect(active.map((w) => w.code)).toEqual([
      'MINIO_ADMIN_ENABLE_REQUIRED',
      'POWERJOB_APP_INIT_REQUIRED',
      'OBSERVABILITY_MEMORY_NOTICE'
    ])

    const disabled = computeInstantWarnings(
      {
        projectType: 'fullstack',
        database: 'postgresql',
        infraServices: ['minio', 'powerjob', 'observability'],
        deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: true }
      },
      meta
    )
    expect(disabled).toEqual([])
  })
})
