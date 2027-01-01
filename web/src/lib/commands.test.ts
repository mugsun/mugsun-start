import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { requestToQueryParams, buildCliCommand, buildCurlCommand, buildNextSteps } from './commands'

const meta = buildMockMetadata()

describe('commands', () => {
  it.each(['backend', 'fullstack'])('reproduces custom packages and normalizes versions for %s', (projectType) => {
    const req = { projectType, groupId: 'com.acme', artifactId: 'shop-api', packageName: 'com.acme.shop', version: '  ' }
    for (const bizPackage of ['', 'com.acme.orders']) {
      const cli = buildCliCommand({ ...req, bizPackage }, meta)
      const curl = buildCurlCommand({ ...req, bizPackage }, 'https://api.example.test', meta)
      expect(cli).toContain('--package-name com.acme.shop')
      expect(curl).toContain('packageName=com.acme.shop')
      expect(cli).not.toContain('--version-str')
      expect(curl).not.toContain('version=')
      if (bizPackage) {
        expect(cli).toContain('--biz-package com.acme.orders')
        expect(curl).toContain('bizPackage=com.acme.orders')
      }
    }
    const derived = { ...req, version: ' v1 ', packageName: 'com.acme.shop_api' }
    expect(buildCliCommand(derived, meta)).not.toContain('--package-name')
    expect(buildCliCommand(derived, meta)).toContain('--version-str v1')
    expect(buildCurlCommand(derived, undefined, meta)).toContain('version=v1')
  })

  it.each([
    ['backend', true, true],
    ['fullstack', false, true],
    ['backend', false, false]
  ] as const)('runs backend steps in the correct directory for %s with includeApp=%s', (projectType, includeApp, composite) => {
    for (const dockerCompose of [true, false]) {
      const steps = buildNextSteps({ projectType, includeApp, database: 'opengauss', deliveryOptions: { dockerCompose } }, meta)
      const env = dockerCompose ? 'set -a && source .env && set +a && ' : ''
      for (const commands of [steps.zh, steps.en]) {
        expect(commands).toContain(env + (composite ? '(cd backend && ./scripts/init-db.sh)' : './scripts/init-db.sh'))
        expect(commands).toContain(env + (composite ? 'cd backend && ' : '') + './mvnw -pl mugsun-boot-server -am spring-boot:run')
        expect(commands.includes('./scripts/init-env.sh && docker compose up -d')).toBe(dockerCompose)
        expect(commands.join(' ').includes('cd frontend')).toBe(projectType === 'fullstack')
      }
    }
  })

  it('preserves custom ZIP roots separately from the CLI destination', () => {
    const starter = buildCliCommand({ projectType: 'starter-service', artifactId: 'billing', baseDir: 'suite', starters: [] }, meta)
    expect(starter).toContain('create-mugsun suite --type starter-service --base-dir suite --artifact-id billing')
    expect(starter).toContain("--starters ''")
    const mobile = buildCliCommand({ projectType: 'mobile-app', baseDir: 'suite', appOptions: { appSlug: 'shop' } }, meta)
    expect(mobile).toContain('create-mugsun suite --type mobile-app --base-dir suite --app-slug shop')
    expect(buildCliCommand({ projectType: 'mobile-app', baseDir: 'shop', appOptions: { appSlug: 'shop' } }, meta))
      .not.toContain('--base-dir')
  })

  it('builds CLI and cURL commands for fullstack with modules, bizPackage, and mobile add-on', () => {
    const req = {
      projectType: 'fullstack',
      groupId: 'com.acme',
      artifactId: 'acme-erp',
      name: 'Acme ERP',
      baseDir: 'acme-erp',
      bizPackage: 'com.acme.erp',
      database: 'kingbase',
      modules: ['gis', 'ai'],
      includeApp: true,
      appOptions: {
        appName: 'Acme App',
        appSlug: 'acme-app',
        adapter: 'mugsun-boot',
        apiBaseUrl: 'https://api.acme.com',
        wxAppId: 'wx1234567890abcdef',
        harmonyBundleName: 'com.acme.app'
      },
      deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: false }
    }
    const cli = buildCliCommand(req, meta)
    expect(cli).toContain('npx create-mugsun acme-erp --type fullstack')
    expect(cli).not.toContain('--base-dir')
    expect(cli).toContain('--biz-package com.acme.erp')
    expect(cli).toContain('--database kingbase')
    expect(cli).toContain('--modules gis,ai')
    expect(cli).toContain('--include-app')
    expect(cli).toContain("--app-name 'Acme App'")
    expect(cli).toContain('--harmony-bundle com.acme.app')
    expect(cli).toContain('--no-docker-compose')
    expect(cli).toContain('--no-github-ci')

    const curl = buildCurlCommand(req, 'https://start.mugsun.com', meta)
    expect(curl).toContain('curl -fSL -o acme-erp.zip')
    expect(curl).toContain('type=fullstack')
    expect(curl).toContain('database=kingbase')
    expect(curl).toContain('includeApp=true')
    expect(curl).toContain('dockerCompose=false')
  })

  it.each(['backend', 'fullstack', 'mobile-app'])('retains an explicit empty URL for %s', (projectType) => {
    const req = { projectType, includeApp: projectType !== 'mobile-app', appOptions: { apiBaseUrl: '' } }
    expect(buildCliCommand(req, meta)).toContain("--app-api-url ''")
    expect(requestToQueryParams(req, meta).get('apiBaseUrl')).toBe('')
    const curl = buildCurlCommand(req, 'https://api.example.test', meta)
    expect(curl).toContain('"apiBaseUrl": ""')
    expect(JSON.parse(curl.split("--data-raw '")[1].split("' 'https://")[0])).toEqual(req)
    const omitted = { ...req, appOptions: {} }
    expect(buildCliCommand(omitted, meta)).not.toContain('--app-api-url')
    expect(requestToQueryParams(omitted, meta).has('apiBaseUrl')).toBe(false)
  })

  it('builds CLI and nextSteps for starter-service with empty starters and mobile-app', () => {
    const stCli = buildCliCommand(
      { projectType: 'starter-service', groupId: 'com.acme', artifactId: 'mini', packageName: 'com.acme.mini', database: 'postgresql', starters: [] },
      meta
    )
    expect(stCli).toContain("--starters ''")

    const mobSteps = buildNextSteps({ projectType: 'mobile-app', baseDir: 'shop-app', appOptions: { appSlug: 'shop-app' } }, meta)
    expect(mobSteps.zh).toHaveLength(3)
    expect(mobSteps.en[0]).toContain('unzip shop-app.zip')
    expect(mobSteps.zh[1]).toBe('node scripts/doctor.mjs && npm run check:release')
    expect(mobSteps.en[1]).toBe('node scripts/doctor.mjs && npm run check:release')
    expect(mobSteps.zh.join('\n')).not.toContain('check:compliance')
  })

  it('emits --infra and infraServices query when enabled, and omits when dockerCompose is disabled', () => {
    const req = {
      projectType: 'fullstack',
      groupId: 'com.acme',
      artifactId: 'acme-erp',
      database: 'postgresql',
      infraServices: ['minio', 'powerjob'],
      deliveryOptions: { dockerCompose: true, dockerfile: true, githubCi: true }
    }
    expect(buildCliCommand(req, meta)).toContain('--infra minio,powerjob')
    expect(buildCurlCommand(req, 'https://start.mugsun.com', meta)).toContain('infraServices=minio%2Cpowerjob')

    const steps = buildNextSteps(req, meta)
    expect(steps.zh[1]).toBe('./scripts/init-env.sh && docker compose up -d')
    expect(steps.zh[2]).toContain('set -a && source .env && set +a')

    const noCompose = { ...req, deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: true } }
    expect(buildCliCommand(noCompose, meta)).not.toContain('--infra')
    expect(buildCurlCommand(noCompose, 'https://start.mugsun.com', meta)).not.toContain('infraServices=')
  })
})
