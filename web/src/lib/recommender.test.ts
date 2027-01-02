import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { capabilities, databaseImpacts } from './capabilities'
import { goals, recommend, requirements, scales, scenarios, type Answers } from './recommender'
import { computeInstantWarnings, mergeWarnings } from './warnings'

const meta = buildMockMetadata()
const base: Answers = {
  goal: 'admin', scale: 'small', requirement: 'none', database: 'auto',
  modules: [], includeApp: false, scenario: 'api', showSkills: true
}
const plan = (override: Partial<Answers>) => recommend(meta, { ...base, ...override })

describe('catalog recommendations', () => {
  it('uses the default database and keeps all UI-only options out of the payload', () => {
    const result = plan({})
    expect(result.request).toEqual({ projectType: 'fullstack', database: 'postgresql', modules: [], includeApp: false })
    expect(plan({ showSkills: false }).request).toEqual(result.request)
    expect(plan({ requirement: 'domestic' }).request.database).toBe('dameng')
    expect(plan({ requirement: 'sm4' }).reasons.at(-1)?.zh).toContain('SM4-GCM')
    expect(plan({ requirement: 'audit' }).reasons.at(-1)?.en).toContain('certify')
  })

  it.each(goals)('chooses a supported project for %s across all team structures', goal => {
    for (const scale of scales) {
      const result = plan({ goal, scale })
      expect(result.request.projectType).toBe({
        admin: 'fullstack', backend: 'backend', webMobile: 'fullstack',
        service: 'starter-service', mobile: 'mobile-app', evaluate: 'backend'
      }[goal])
      expect(result.reasons.some(r => r.en.includes('Cell/Split'))).toBe(scale === 'domains')
      if (goal === 'webMobile') expect(result.request.includeApp).toBe(true)
      if (goal === 'mobile') {
        expect(result.request.database).toBeUndefined()
        expect(result.impacts).toEqual([])
      }
    }
  })

  it.each(meta.databases)('$id respects explicit database choice, scale and compliance for every module subset', db => {
    for (const scale of scales) for (const requirement of requirements) {
      for (let mask = 0; mask < 8; mask++) {
        const modules = ['gis', 'ai', 'track'].filter((_, i) => mask & (1 << i))
        const answers = { database: db.id, modules, scale, requirement }
        const result = plan(answers)
        expect(plan(answers)).toEqual(result)
        expect(result.reasons.length).toBeGreaterThanOrEqual(3)
        expect(result.reasons.length).toBeLessThanOrEqual(4)
        expect(result.request.database).toBe(db.id)
        expect(result.request.modules?.slice().sort()).toEqual([...modules].sort())
        const byId = new Map(result.impacts.map(row => [row.id, row]))
        expect(byId.size).toBe(2 + modules.length)
        expect(byId.get('docker')?.status).toBe(db.localDocker ? 'native' : 'unsupported')
        expect(byId.get('flyway')?.status).toBe(db.flywayMode === 'manual' ? 'external_required' : 'native')
        for (const id of ['gis', 'ai', 'track'] as const) {
          const support = db.featureSupport?.[id === 'ai' ? 'aiVector' : id]
          expect(byId.get(id)?.status).toBe(modules.includes(id) ? support : undefined)
          if (modules.includes(id) && support !== 'native') {
            expect(byId.get(id)?.actions).toEqual(expect.arrayContaining(['remove_module', 'switch_pg']))
            expect(byId.get(id)?.actions.includes('keep_fallback')).toBe(support === 'fallback')
          }
        }
      }
    }
  })

  it.each(Object.keys(scenarios) as (keyof typeof scenarios)[])('builds %s from available starters only', scenario => {
    const result = plan({ goal: 'service', scenario, modules: ['gis'], includeApp: true })
    expect(result.request.starters?.slice().sort()).toEqual([...scenarios[scenario]].sort())
    expect(result.request.modules).toBeUndefined()
    expect(result.request.includeApp).toBeUndefined()
    expect(result.impacts.some(row => row.id === 'flyway')).toBe(false)
  })

  it('uses legacy database fields when the matrix is absent and respects explicit overrides', () => {
    for (const db of meta.databases) {
      const old = { ...db, featureSupport: undefined, localDocker: undefined, flywayMode: undefined, xinchuang: undefined }
      expect(capabilities(old)).toEqual(capabilities(db))
    }
    const changed = buildMockMetadata()
    changed.databases[0].featureSupport = { gis: 'unsupported', aiVector: 'fallback' }
    const result = recommend(changed, { ...base, modules: ['gis', 'ai'] })
    expect(result.impacts[0].status).toBe('unsupported')
    expect(result.impacts[1].status).toBe('fallback')
  })

  it('keeps single-feature notices precise even after receiving a legacy combined warning', () => {
    const warnings = (modules: string[]) => computeInstantWarnings({ projectType: 'backend', database: 'mysql', modules }, meta)
    const gis = warnings(['gis'])
    const ai = warnings(['ai'])
    expect(JSON.stringify(gis)).toContain('PostGIS MVT')
    expect(JSON.stringify(gis)).not.toMatch(/AI |pgvector|向量/)
    expect(JSON.stringify(ai)).not.toMatch(/GIS|MVT|空间/)
    expect(mergeWarnings(ai, gis)).toEqual(ai)
    expect(mergeWarnings(warnings(['gis', 'ai']), gis)).toHaveLength(2)
  })

  it('reports starter-service database container impacts only when mybatis is selected', () => {
    const integration = plan({ goal: 'service', scenario: 'integration', database: 'postgresql' })
    expect(integration.impacts.some(row => row.id === 'docker')).toBe(false)

    const testOnly = databaseImpacts(
      { projectType: 'starter-service', database: 'opengauss', starters: ['web', 'test'] },
      meta
    )
    expect(testOnly).toEqual([])

    const persistence = plan({ goal: 'service', scenario: 'persistence', database: 'postgresql' })
    expect(persistence.impacts.some(row => row.id === 'docker' && row.status === 'native')).toBe(true)
  })
})
