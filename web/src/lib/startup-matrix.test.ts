import { unzipSync, strFromU8 } from 'fflate'
import { expect, it } from 'vitest'
import { MOCK_BASE, mockFetch, buildMockMetadata } from '@/api/mock'
import { buildNextSteps } from './commands'

const meta = buildMockMetadata()

// Golden service targets from StarterAppGenerator (test uses H2, cloud alone is offline).
// Nacos requires Compose. Vary CI instead of constructing an invalid disabled-Compose request.
const cases = meta.databases.flatMap(({ id: database }) => [
  { starters: [], service: '' },
  { starters: ['web'], service: '' },
  { starters: ['test'], service: '' },
  { starters: ['mybatis'], service: database === 'postgresql' ? 'postgres' : database === 'mysql' ? 'mysql' : '' },
  { starters: ['cache'], service: 'redis' },
  { starters: ['lock'], service: 'redis' },
  { starters: ['mq'], service: 'redis' },
  { starters: ['cloud'], service: '' },
  { starters: ['cloud'], service: 'nacos' },
].flatMap(({ starters, service }) => [false, true].flatMap((dockerfile) => [false, true].map((flag) => {
  const nacos = service === 'nacos'
  const dockerCompose = nacos || flag
  const deliveryOptions = { dockerCompose, dockerfile, githubCi: nacos && flag }
  const request = {
    projectType: 'starter-service', artifactId: 'billing', database, starters, deliveryOptions,
    infraServices: nacos ? ['nacos'] : []
  }
  const start = dockerCompose && Boolean(service)
  const expected = [
    ...(start ? ['./scripts/init-env.sh && docker compose up -d'] : []),
    './mvnw -B test',
    (start ? 'set -a && source .env && set +a && ' : '') + './mvnw spring-boot:run',
  ]
  return { request, expected, service, composeFile: dockerCompose && (!!service || dockerfile) }
}))))

it('covers 252 distinct legal starter configurations', () => {
  expect(cases).toHaveLength(252)
  expect(new Set(cases.map(({ request }) => JSON.stringify(request))).size).toBe(252)
})

it.concurrent.each(cases)('Server fallback #%# $request', async ({ request, expected, composeFile, service }) => {
  const steps = buildNextSteps(request, meta)
  const guide = ['unzip billing.zip && cd billing', ...expected]
  expect(steps).toEqual({ zh: guide, en: guide })

  const response = await mockFetch(MOCK_BASE + '/starter.zip', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request)
  })
  expect(response.status).toBe(200)
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()))
  const compose = zip['billing/docker-compose.yml']
  expect(!!compose).toBe(composeFile)
  expect(!!zip['billing/scripts/init-env.sh']).toBe(composeFile)
  expect(!!zip['billing/Dockerfile']).toBe(request.deliveryOptions.dockerfile)
  expect(!!zip['billing/.github/workflows/ci.yml']).toBe(request.deliveryOptions.githubCi)
  expect(zip['billing/scripts/init-db.sh']).toBeUndefined()
  expect(!!zip['billing/src/main/resources/db/migration/V1__init.sql']).toBe(request.starters.includes('mybatis'))
  if (compose) {
    const targets = [...strFromU8(compose).matchAll(/^ {2}(\w+):$/gm)].map((m) => m[1])
    expect(targets).toEqual([service || 'app'])
  }
})
