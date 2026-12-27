import { describe, expect, it } from 'vitest'
import { formatStudioTabLabels, parseRunStep, selectStudioKeyFiles, slugifyIdentifier } from './slugify'

describe('slugify and Studio formatting helpers', () => {
  it('slugifies English/mixed project names and falls back to null on pure Chinese', () => {
    expect(slugifyIdentifier('my-erp')).toBe('my-erp')
    expect(slugifyIdentifier('My ERP_Admin')).toBe('my-erp-admin')
    expect(slugifyIdentifier('2026 Shop Portal')).toBe('shop-portal')
    expect(slugifyIdentifier('智慧 ERP 平台')).toBe('erp')
    expect(slugifyIdentifier('智慧仓储')).toBeNull()
    expect(slugifyIdentifier('12345')).toBeNull()
    expect(slugifyIdentifier('a', 2)).toBeNull()
    expect(slugifyIdentifier('ab', 2)).toBe('ab')
  })

  it('prioritizes real-server dialect YAML, compliance, and build files for Studio tabs with unique readable labels', () => {
    const realFullstackKeys = [
      'README.md',
      'docker-compose.yml',
      'backend/pom.xml',
      'backend/mugsun-boot-server/pom.xml',
      'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
      'frontend/package.json'
    ]
    const tabs = selectStudioKeyFiles(realFullstackKeys, 4)
    expect(tabs).toEqual([
      'backend/pom.xml',
      'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
      'docker-compose.yml',
      'frontend/package.json'
    ])
    const labels = formatStudioTabLabels(tabs)
    expect(labels.get('backend/pom.xml')).toBe('backend/pom.xml')
    expect(labels.get('backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml')).toBe('mugsun-dialect.yml')
    expect(labels.get('docker-compose.yml')).toBe('docker-compose.yml')
    expect(labels.get('frontend/package.json')).toBe('frontend/package.json')

    const mobileKeys = ['README.md', 'package.json', 'manifest.json', 'config/env.ts', 'config/compliance.ts']
    const mobileTabs = selectStudioKeyFiles(mobileKeys, 4)
    expect(mobileTabs).toEqual(['config/env.ts', 'manifest.json', 'config/compliance.ts', 'package.json'])
    expect(formatStudioTabLabels(mobileTabs).get('config/compliance.ts')).toBe('compliance.ts')

    // Mobile add-on ensures mobile/config/env.ts enters curated tabs
    const withAppTabs = selectStudioKeyFiles([...realFullstackKeys, 'mobile/config/env.ts'], 4)
    expect(withAppTabs).toContain('mobile/config/env.ts')

    // Colliding filenames across nested modules are disambiguated automatically
    const colliding = [
      'backend/pom.xml',
      'backend/mugsun-boot-server/pom.xml',
      'backend/mugsun-demo-biz/pom.xml'
    ]
    const colLabels = formatStudioTabLabels(colliding)
    expect(new Set(colLabels.values()).size).toBe(colliding.length)

    // When infraServices enabled, prioritize docker-compose.yml, mugsun-dialect.yml, .env.example, backend/pom.xml
    const infraTabs = selectStudioKeyFiles([...realFullstackKeys, '.env.example'], 4, { hasInfra: true })
    expect(infraTabs).toEqual([
      'docker-compose.yml',
      'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
      '.env.example',
      'backend/pom.xml'
    ])
  })

  it('recognizes live backend shell commands (including cp, ./scripts, and set -a && source .env) and separates annotations from prose', () => {
    const cpStep = parseRunStep('cp .env.example .env && docker compose up -d')
    expect(cpStep.copyable).toBe(true)
    expect(cpStep.command).toBe('cp .env.example .env && docker compose up -d')
    expect(cpStep.note).toBe('')

    const scriptStep = parseRunStep('./scripts/init-env.sh && docker compose up -d')
    expect(scriptStep.copyable).toBe(true)

    const envRunStep = parseRunStep('set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run')
    expect(envRunStep.copyable).toBe(true)

    const zh = parseRunStep('cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run（另开终端 cd frontend && pnpm dev）')
    expect(zh.command).toBe('cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run')
    expect(zh.note).toBe('另开终端 cd frontend && pnpm dev')
    expect(zh.copyable).toBe(true)

    const en = parseRunStep('cd backend && ./mvnw spring-boot:run (and in frontend/: pnpm dev)')
    expect(en.command).toBe('cd backend && ./mvnw spring-boot:run')
    expect(en.note).toBe('and in frontend/: pnpm dev')
    expect(en.copyable).toBe(true)

    const prose = parseRunStep('使用 HBuilderX 4.x 打开项目目录并运行到目标端')
    expect(prose.copyable).toBe(false)
    expect(prose.note).toBe('')
  })
})
