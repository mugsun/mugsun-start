import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { buildCliCommand, buildCurlCommand, buildNextSteps } from './commands'

const meta = buildMockMetadata()

describe('commands', () => {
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
