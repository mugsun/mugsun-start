import { describe, expect, it } from 'vitest'
import type { GenerateRequest } from '@/api'
import { buildMockMetadata, MOCK_BASE, mockFetch } from '@/api/mock'
import { hasClientValidationErrors, parseAppApiUrl, resolveRequestFields, validateRequestFields } from './validate'

interface Vector {
  id: string
  request: GenerateRequest
  valid: boolean
  field?: string
  reason?: string
  expected?: Record<string, string>
}

const meta = buildMockMetadata()
const [corpus] = Object.values(import.meta.glob<{ schemaVersion: number; cases: Vector[] }>(
  '../../../catalog/validation-vectors.json', { eager: true, import: 'default' }
))

function post(path: string, body: unknown) {
  return mockFetch(MOCK_BASE + '/api/v1/' + path, { method: 'POST', body: JSON.stringify(body) })
}

it.each([
  ['/v1//a/', '/v1/a/api'],
  ['/v1/%2e%2e/x', '/v1/%2e%2e/x/api'],
  ['/api/./', '/api/api'],
  ['/a%2Fb///', '/a%2Fb/api'],
  ['/api/../api', '/api/../api'],
  ['/v1/api/', '/v1/api'],
  ['/../a', '/../a/api'],
  ['/api/..', '/api']
])('preserves raw URI segments like AppClientSlicer for %s', (input, expected) => {
  const origin = 'https://api.example.test'
  expect(parseAppApiUrl(origin + input)?.restBaseUrl).toBe(origin + expected)
})

describe('Server validation vectors', () => {
  it('loads the complete shared corpus with unique cases', () => {
    expect(corpus.schemaVersion).toBe(1)
    expect(corpus.cases).toHaveLength(141)
    expect(new Set(corpus.cases.map((v) => v.id)).size).toBe(corpus.cases.length)
  })

  it.concurrent.each(corpus.cases)('$id', async ({ request, valid, field, reason, expected }) => {
    const errors = validateRequestFields(request, meta)
    expect(hasClientValidationErrors(request, meta)).toBe(!valid)
    const response = await post('preview', request)
    const body = await response.json()
    if (!valid) {
      expect(errors).toContainEqual({ field, reason })
      expect(response.status).toBe(400)
      expect(body.details).toContainEqual(expect.objectContaining({ field, reason }))
      return
    }
    expect(errors).toEqual([])
    expect(response.status).toBe(200)
    const resolved = resolveRequestFields(request, meta)
    expect(body.root).toBe(resolved.baseDir)
    const { restBaseUrl, ...fields } = expected!
    expect({ ...resolved, ...resolved.appOptions }).toMatchObject(fields)
    const file = async (path: string) => (await (await post('preview/file', { request, path })).json()).content as string
    if (fields.appSlug) {
      expect(body.root).toBe(fields.appSlug)
      expect(JSON.parse(await file('package.json')).name).toBe(fields.appSlug)
    }
    if (restBaseUrl) {
      const base = fields.apiBaseUrl === '' ? 'https://origin.example.test' : fields.apiBaseUrl.replace(/\/+$/, '')
      const env = await file('config/env.ts')
      expect(env).toContain(`apiBaseUrl: '${base}'`)
      expect(env).toContain(`bootBaseUrl: '${base}'`)
      expect(env).toContain(`restBaseUrl: '${restBaseUrl}'`)
      expect(await file('config/compliance.ts')).toContain(`shareBaseUrl: '${base}/share'`)
    }
  })
})

it.each(['fullstack', 'backend', 'starter-service'])('validates catalog root packages for %s', async (projectType) => {
  const base = { projectType, artifactId: 'billing' }
  for (const field of ['packageName', 'bizPackage'] as const) {
    for (const value of ['java', 'java.billing']) {
      const request = { ...base, [field]: value }
      expect(validateRequestFields(request, meta)).toContainEqual({ field, reason: 'prohibitedRootPackage' })
      const response = await post('preview', request)
      expect((await response.json()).details).toContainEqual(expect.objectContaining({ field, reason: 'prohibitedRootPackage' }))
    }
    for (const value of ['com.java.billing', 'com.example.billing', 'javax.billing']) {
      expect(hasClientValidationErrors({ ...base, [field]: value }, meta)).toBe(false)
    }
  }
  const derived = { ...base, groupId: 'java' }
  expect(validateRequestFields(derived, meta)).toContainEqual({ field: 'packageName', reason: 'prohibitedRootPackage' })
  expect((await post('preview', derived)).status).toBe(400)
  expect(hasClientValidationErrors({ ...derived, packageName: 'org.demo' }, meta)).toBe(false)
})

it('honors field-specific roots and falls back when older catalogs omit them', () => {
  const custom = structuredClone(meta)
  custom.fields.packageName!.prohibitedRootPackages = ['internal']
  delete custom.fields.bizPackage!.prohibitedRootPackages
  const request = { projectType: 'backend', packageName: 'internal.demo', bizPackage: 'java.demo' }
  expect(validateRequestFields(request, custom)).toEqual([
    { field: 'packageName', reason: 'prohibitedRootPackage' },
    { field: 'bizPackage', reason: 'prohibitedRootPackage' },
  ])
  expect(validateRequestFields({ ...request, packageName: 'com.internal.demo', bizPackage: 'internal.demo' }, custom)).toEqual([])
})

it('rejects all ASCII controls in raw fields before defaulting or trimming', () => {
  for (const code of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
    const control = String.fromCharCode(code)
    const request = { projectType: 'backend', name: control + 'Test', version: control, packageName: 'org.demo' + control,
      includeApp: true, appOptions: { apiBaseUrl: control } }
    expect(validateRequestFields(request, meta).map((e) => e.field)).toEqual(
      expect.arrayContaining(['name', 'version', 'packageName', 'appOptions.apiBaseUrl'])
    )
  }
})
