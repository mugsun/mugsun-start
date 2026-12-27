import { describe, expect, it } from 'vitest'
import { formatKeyFileLabels, parseRunStep, selectFeaturedKeyFiles, shortenFilePath, slugifyIdentifier } from './slugify'

describe('slugify and UI formatting helpers', () => {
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

  it('selects at most 4 featured key files and preserves mobile/config/env.ts when present', () => {
    const many = [
      'backend/mugsun-demo-biz/src/main/java/com/example/mugsun_demo/MugsunDemoBizAutoConfiguration.java',
      'backend/mugsun-demo-biz/src/main/java/com/example/mugsun_demo/controller/MugsunDemoBizController.java',
      'backend/pom.xml',
      'backend/mugsun-boot-server/pom.xml',
      'frontend/package.json',
      'mobile/config/env.ts',
      'docker-compose.yml',
      'README.md'
    ]
    const picked = selectFeaturedKeyFiles(many, 4)
    expect(picked).toHaveLength(4)
    expect(picked).toContain('README.md')
    expect(picked).toContain('mobile/config/env.ts')
    expect(picked).toContain('docker-compose.yml')
    expect(picked).toContain('backend/pom.xml')
  })

  it('shortens deep file paths by keeping trailing parent segment and disambiguates colliding chips', () => {
    expect(shortenFilePath('README.md')).toBe('README.md')
    expect(shortenFilePath('backend/pom.xml')).toBe('backend/pom.xml')
    expect(shortenFilePath('backend/mugsun-boot-server/src/main/resources/application.yml', 28)).toBe('…/resources/application.yml')

    const batch = [
      'backend/pom.xml',
      'backend/mugsun-demo-biz/pom.xml',
      'backend/mugsun-boot-server/pom.xml',
      'backend/a/src/main/resources/application.yml',
      'backend/b/src/main/resources/application.yml'
    ]
    const labels = formatKeyFileLabels(batch, 28)
    expect(labels.get('backend/mugsun-demo-biz/pom.xml')).toBe('…/mugsun-demo-biz/pom.xml')
    expect(labels.get('backend/mugsun-boot-server/pom.xml')).toBe('…/mugsun-boot-server/pom.xml')
    // Even deeper collisions (same parent dir `resources/application.yml`) get uniquely disambiguated
    expect(new Set(labels.values()).size).toBe(batch.length)
  })

  it('recognizes live backend shell commands (including cp and ./scripts) and separates annotations from prose', () => {
    const cpStep = parseRunStep('cp .env.example .env && docker compose up -d')
    expect(cpStep.copyable).toBe(true)
    expect(cpStep.command).toBe('cp .env.example .env && docker compose up -d')
    expect(cpStep.note).toBe('')

    const scriptStep = parseRunStep('./scripts/init-db.sh')
    expect(scriptStep.copyable).toBe(true)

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
