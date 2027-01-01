/**
 * 高保真前端 Mock 引擎：100% 对齐 catalog/catalog.json 与 docs/api-contract.md（v1.1.0）。
 * 覆盖：
 *   - GET /api/v1/metadata（含 ETag / sourceMode / sourcesReady）
 *   - POST & GET /api/v1/preview（4 工程形态、7 大方言、17 Starters、移动端联动、警告清单、nextSteps、cli/curl 命令）
 *   - POST /api/v1/preview/file（高保真动态源码生成、256 KiB 截断、二进制拒绝、路径穿越防护）
 *   - POST & GET /starter.zip（JSON / form-urlencoded / query、415 校验、Content-Disposition）
 *   - GET /healthz
 * 故障注入（URL ?mock=xxx 或单测 setMockMode）：
 *   meta-error / meta-loading / meta-timeout / meta-degraded /
 *   preview-error / preview-429 / preview-429-short / preview-body-invalid /
 *   preview-file-error / preview-file-429 / preview-file-truncated / preview-file-slow /
 *   download-429 / gen-429 / gen-fail / gen-slow / gen-406 / gen-415 / gen-503 /
 *   gen-invalid / gen-unsupported / gen-unknown-module / gen-stack / gen-invalid-other / gen-invalid-noreason
 */
import rawCatalog from './mockCatalog.json'
import type {
  AppOptionsRequest,
  DeliveryOptionsRequest,
  ErrorBody,
  ErrorDetail,
  GenerateRequest,
  L10n,
  Metadata,
  OverlayFileEntry,
  OverlayResponse,
  PrepareGenerateResult,
  PreviewFileResult,
  PreviewNode,
  PreviewResult
} from './types'
import { buildCliCommand, buildCurlCommand, buildNextSteps, requestToQueryParams, starterCapabilities } from '../lib/commands'
import { isReservedSegment, parseAppApiUrl, resolveRequestFields, validateRequestFields } from '../lib/validate'
import { computeInstantWarnings } from '../lib/warnings'
import { bytesToBase64, spliceZip } from '../lib/zipSplice'
import { businessSources, renderCi, serverPom, starterPom, starterSources } from './mockTemplates'

export const MOCK_BASE = 'mock://start.mugsun.com'
export const MAX_PREVIEW_BYTES = 262_144

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.ttf', '.otf', '.woff', '.woff2',
  '.jar', '.class', '.zip', '.gz', '.tar', '.exe', '.dll', '.so', '.dylib', '.wasm', '.xdb', '.p12', '.jks'
])

let override: string | null = null
export function setMockMode(m: string | null) {
  override = m
}
export function mockMode(): string {
  if (override !== null) return override
  if (typeof location === 'undefined') return ''
  return new URLSearchParams(location.search).get('mock') ?? ''
}

const l = (zh: string, en: string): L10n => ({ zh, en })

export function buildMockMetadata(degraded = false): Metadata {
  const catalog = structuredClone(rawCatalog) as unknown as Metadata
  return {
    ...catalog,
    sourceMode: 'local',
    sourcesReady: degraded ? { boot: false, pc: false, app: false } : { boot: true, pc: true, app: true }
  }
}

function pascal(s: string): string {
  const name = s.split(/[^a-zA-Z0-9]+/).filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')
  return !name || /^\d/.test(name) ? 'App' + name : name
}

function detectLanguage(path: string): string | null {
  const lower = path.toLowerCase()
  for (const ext of BINARY_EXTS) {
    if (lower.endsWith(ext)) return null
  }
  if (lower.endsWith('dockerfile') || lower.includes('/dockerfile')) return 'dockerfile'
  if (lower.endsWith('.xml')) return 'xml'
  if (lower.endsWith('.java')) return 'java'
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml'
  if (lower.endsWith('.json') || lower.endsWith('.json5')) return 'json'
  if (lower.endsWith('.ts') || lower.endsWith('.mts')) return 'typescript'
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript'
  if (lower.endsWith('.vue') || lower.endsWith('.uvue')) return 'vue'
  if (lower.endsWith('.sql')) return 'sql'
  if (lower.endsWith('.md')) return 'markdown'
  if (lower.endsWith('.sh') || lower.endsWith('mvnw')) return 'bash'
  if (lower.endsWith('.properties') || lower.includes('.env')) return 'properties'
  return 'plaintext'
}

interface NormalizedReq {
  projectType: string
  groupId: string
  artifactId: string
  name: string
  description: string
  packageName: string
  bizPackage: string
  version: string
  baseDir: string
  database: string
  modules: string[]
  starters: string[]
  infraServices: string[]
  includeApp: boolean
  appOptions: AppOptionsRequest
  deliveryOptions: DeliveryOptionsRequest
}

function normalizeRequest(raw: GenerateRequest, lang: 'zh' | 'en', meta: Metadata): NormalizedReq {
  const d = meta.defaults
  const projectType = raw.projectType || d.projectType
  const fields = resolveRequestFields(raw, meta)
  const deliveryOptions: DeliveryOptionsRequest = {
    ...d.deliveryOptions,
    ...(raw.deliveryOptions ?? {})
  }
  const ordered = (specs: { id: string }[], ids: string[] = []) => {
    const selected = new Set(ids.map((id) => id.trim()))
    return specs.map((spec) => spec.id).filter((id) => selected.has(id))
  }
  return {
    ...fields,
    projectType,
    description: raw.description?.trim() ?? d.description[lang],
    database: raw.database?.trim() ?? d.database,
    modules: ordered(meta.modules, raw.modules ?? []),
    starters: projectType === 'starter-service' ? ordered(meta.starters, raw.starters ?? d.starters) : [],
    infraServices: ordered(meta.infraServices ?? [], raw.infraServices ?? d.infraServices),
    includeApp: Boolean(raw.includeApp),
    deliveryOptions
  }
}

interface VirtualFile {
  path: string
  content: string
  binary?: boolean
  size?: number
  keyFile?: boolean
}

// Same pre-existing production block as the Server's ValidationVectorTests snapshot.
const upstreamProduction = {
  base: 'https://origin.example.test',
  host: 'origin.example.test',
  restBaseUrl: 'https://origin.example.test/api',
  shareBaseUrl: 'https://origin.example.test/share'
}

function renderMobileFiles(prefix: string, req: NormalizedReq): VirtualFile[] {
  const p = (rel: string) => (prefix ? `${prefix}/${rel}` : rel)
  const a = req.appOptions
  const scheme = a.appSlug.replace(/-/g, '')
  const storagePrefix = `${a.appSlug.replace(/-/g, '_')}_`
  const bundle = a.harmonyBundleName || `com.mugsun.${a.appSlug.replace(/-/g, '_')}`
  const production = a.apiBaseUrl === '' ? upstreamProduction : parseAppApiUrl(a.apiBaseUrl)
  if (!production) throw new Error('Invalid production URL')
  const { host, base, restBaseUrl, shareBaseUrl } = production
  const quote = (value: string) => "'" + value.replaceAll("'", "\\'") + "'"

  return [
    {
      path: p('package.json'),
      keyFile: true,
      content: JSON.stringify(
        {
          name: a.appSlug,
          version: '1.0.0',
          private: true,
          scripts: {
            doctor: 'node scripts/doctor.mjs',
            'check:release': 'node scripts/check-release.mjs',
            test: 'node --test tests/*.test.mjs'
          }
        },
        null,
        2
      ) + '\n'
    },
    {
      path: p('manifest.json'),
      keyFile: true,
      content:
        JSON.stringify(
          {
            name: a.appName,
            appid: a.dcloudAppId || '__UNI__MUGSUN0',
            description: req.description,
            versionName: '1.0.0',
            versionCode: '100',
            'mp-weixin': {
              appid: a.wxAppId || ''
            }
          },
          null,
          2
        ) + '\n'
    },
    {
      path: p('config/env.ts'),
      keyFile: true,
      content: [
        `export type BackendAdapter = 'mugsun-boot' | 'rest' | 'mock'`,
        '',
        `export const APP_CONFIG = {`,
        `  appName: ${JSON.stringify(a.appName)},`,
        `  appSlug: ${JSON.stringify(a.appSlug)},`,
        `  storagePrefix: ${JSON.stringify(storagePrefix)},`,
        `  adapter: ${JSON.stringify(a.adapter)} as BackendAdapter`,
        `}`,
        '',
        `export const DEV_CONFIG = {`,
        `  apiBaseUrl: 'http://localhost:8080',`,
        ...(prefix ? ["  bootBaseUrl: 'http://127.0.0.1:8080',", "  restBaseUrl: 'http://127.0.0.1:8080/api',"] : []),
        `  devTools: true`,
        `}`,
        '',
        `export const PROD_CONFIG = {`,
        `  apiBaseUrl: ${quote(base)},`,
        `  bootBaseUrl: ${quote(base)},`,
        `  restBaseUrl: ${quote(restBaseUrl)},`,
        `  allowedWebviewHosts: [${a.cleanDemo ? JSON.stringify(host) : `${JSON.stringify(host)}, 'docs.mugsun.com'`}],`,
        `  devTools: false`,
        `}`,
        ''
      ].join('\n')
    },
    {
      path: p('config/compliance.ts'),
      keyFile: true,
      content: [
        `export const COMPLIANCE_CONFIG = {`,
        `  appName: ${JSON.stringify(a.appName)},`,
        `  shareBaseUrl: ${quote(shareBaseUrl)},`,
        `  companyName: ${JSON.stringify(a.companyName || 'Your Company')},`,
        `  icpNumber: ${JSON.stringify(a.icpNumber || '')},`,
        `  contactEmail: ${JSON.stringify(a.contactEmail || '')}`,
        `}`,
        ''
      ].join('\n')
    },
    {
      path: p('core/hooks/useDeepLink.ts'),
      content: [
        `export const DEEP_LINK_SCHEME = ${JSON.stringify(scheme)}`,
        '',
        `export function parseDeepLink(url: string): string | null {`,
        `  const prefix = \`\${DEEP_LINK_SCHEME}://\``,
        `  return url.startsWith(prefix) ? url.slice(prefix.length) : null`,
        `}`,
        ''
      ].join('\n')
    },
    {
      path: p('harmony-configs/AppScope/app.json5'),
      keyFile: true,
      content: [
        `{`,
        `  "app": {`,
        `    "bundleName": ${JSON.stringify(bundle)},`,
        `    "vendor": ${JSON.stringify(a.companyName || a.appSlug)},`,
        `    "versionCode": 1000000,`,
        `    "versionName": "1.0.0"`,
        `  }`,
        `}`,
        ''
      ].join('\n')
    },
    {
      path: p('pages.json'),
      content: JSON.stringify({ globalStyle: { navigationBarTitleText: a.appName } }, null, 2) + '\n'
    },
    {
      path: p('static/logo.png'),
      binary: true,
      size: 4096,
      content: ''
    }
  ]
}

function mavenDependency(group: string, artifact: string, scope = 'compile', version?: string | null, type?: string) {
  return [
    '\t\t<dependency>',
    `\t\t\t<groupId>${group}</groupId>`,
    `\t\t\t<artifactId>${artifact}</artifactId>`,
    ...(version ? [`\t\t\t<version>${version}</version>`] : []),
    ...(type ? [`\t\t\t<type>${type}</type>`] : []),
    ...(scope !== 'compile' ? [`\t\t\t<scope>${scope}</scope>`] : []),
    '\t\t</dependency>'
  ].join('\n')
}

function buildVirtualFiles(req: NormalizedReq, meta: Metadata, lang: 'zh' | 'en'): VirtualFile[] {
  const files: VirtualFile[] = []
  const db = meta.databases.find((d) => d.id === req.database) ?? meta.databases[0]
  const dbName = req.artifactId.replace(/-/g, '_')
  const jdbcUrl = db.defaultJdbcUrl
    .replace('{host}', 'localhost')
    .replace('{port}', String(db.defaultPort))
    .replace('{dbName}', dbName)
    .replace('{dbSchema}', 'MUGSUN')

  if (req.projectType === 'mobile-app') {
    files.push({
      path: 'README.md',
      keyFile: true,
      content: [
        `# ${req.appOptions.appName}`,
        '',
        req.description,
        '',
        '## 配置摘要',
        `- **工程标识 (slug)**：\`${req.appOptions.appSlug}\``,
        `- **后端适配器**：\`${req.appOptions.adapter}\``,
        `- **生产接口地址**：\`${req.appOptions.apiBaseUrl}\``,
        req.appOptions.harmonyBundleName ? `- **鸿蒙 bundleName**：\`${req.appOptions.harmonyBundleName}\`` : '',
        '',
        '## 快速开始',
        '```bash',
        'node scripts/doctor.mjs',
        'npm run check:release',
        'npm test',
        '```',
        ''
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n')
    })
    files.push(...renderMobileFiles('', req))
    return files
  }

  if (req.projectType === 'starter-service') {
    const pkgPath = req.packageName.replace(/\./g, '/')
    const appClass = `${pascal(req.artifactId)}Application`
    const selectedStarters = meta.starters.filter((s) => req.starters.includes(s.id))
    const { mybatis: needsDb, dbContainer, redis: needsRedis, nacos: hasNacos, hasCompose, startInfra } = starterCapabilities(req, meta)
    const needsCloud = req.starters.includes('cloud')
    const needsWeb = req.starters.includes('web') || selectedStarters.some((s) => s.requiresWeb)
    const needsH2 = needsDb || req.starters.includes('test')
    const boot = 'org.springframework.boot'
    const depsXml = [
      mavenDependency(boot, needsWeb ? 'spring-boot-starter-webmvc' : 'spring-boot-starter'),
      ...(selectedStarters.length === 0 ? [mavenDependency('com.mugsun', 'mugsun-core-tool')] : []),
      ...selectedStarters.map((s) => mavenDependency(s.groupId, s.artifactId, s.scope)),
      ...(needsDb && db.flywayEnabled ? [mavenDependency(boot, 'spring-boot-starter-flyway')] : []),
      ...(needsDb ? db.driverDependencies
        .filter((dep) => dep.purpose !== 'flyway' || db.flywayEnabled)
        .map((dep) => mavenDependency(dep.groupId, dep.artifactId, dep.scope, dep.version)) : []),
      mavenDependency(boot, 'spring-boot-starter-test', 'test'),
      ...(needsH2 ? [mavenDependency('com.h2database', 'h2', 'test')] : [])
    ].join('\n')

    const src = `src/main/java/${pkgPath}`
    const java = starterSources(req.packageName, appClass, req.artifactId, req.starters.includes('web'))
    files.push(
      { path: 'pom.xml', keyFile: true, content: starterPom(req, meta, depsXml) },
      { path: `${src}/${appClass}.java`, keyFile: true, content: java.app },
      { path: `${src}/dto/GreetingResponse.java`, content: java.dto },
      { path: `${src}/service/GreetingService.java`, content: java.service }
    )
    if (needsWeb) files.push({
      path: `${src}/controller/GreetingController.java`,
      keyFile: true,
      content: java.controller
    })
    if (needsDb) files.push({
      path: 'src/main/resources/db/migration/V1__init.sql',
      content: `-- ${req.artifactId} / ${db.name.en}\n`
    })

    files.push({
      path: 'src/main/resources/application.yml',
      keyFile: true,
      content: [
        `spring:`,
        `  application:`,
        `    name: ${req.artifactId}`,
        ...(needsDb
          ? [
              `  datasource:`,
              `    url: \${DB_URL:${jdbcUrl}}`,
              `    username: \${DB_USER:mugsun}`,
              `    password: \${DB_PASSWORD:}`,
              `  flyway:`,
              `    enabled: ${db.flywayEnabled}`,
              `    locations: ${db.flywayLocations}`
            ]
          : []),
        `server:`,
        `  port: \${SERVER_PORT:8080}`,
        ''
      ].join('\n')
    })

    files.push({
      path: 'src/test/resources/application-test.yml',
      keyFile: true,
      content: [
        `mugsun:`,
        `  crypto:`,
        `    api-key: 00000000000000000000000000000000`,
        ...(needsRedis ? [`  cache:`, `    dev-fallback-mode: mock`] : []),
        ...(needsH2 || needsCloud ? ['spring:'] : []),
        ...(needsH2
          ? [
              `  datasource:`,
              `    url: jdbc:h2:mem:mugsun_test;DB_CLOSE_DELAY=-1`,
              `    driver-class-name: org.h2.Driver`,
              `    username: sa`,
              `    password: ""`,
              `  flyway:`,
              `    enabled: false`
            ]
          : []),
        ...(needsCloud
          ? [
              `  cloud:`,
              `    nacos:`,
              `      discovery:`,
              `        enabled: false`,
              `    sentinel:`,
              `      enabled: false`
            ]
          : []),
        ''
      ].join('\n')
    })

    files.push({
      path: `src/test/java/${pkgPath}/${appClass}Tests.java`,
      keyFile: true,
      content: java.tests
    })

    files.push({ path: 'mvnw', content: '#!/bin/sh\n# Maven Wrapper 3.3.x\nexec java -jar .mvn/wrapper/maven-wrapper.jar "$@"\n' })
    files.push({ path: 'mvnw.cmd', content: '@echo off\r\n' },
      { path: '.mvn/wrapper/maven-wrapper.properties', content: '# Maven Wrapper\n' },
      { path: '.gitignore', content: 'target/\n.env\n' })
    files.push({
      path: 'README.md',
      keyFile: true,
      content: [
        `# ${req.name}`,
        '',
        req.description,
        '',
        '## 技术栈',
        `- Spring Boot \`${meta.platform.springBootVersion}\` / JDK \`${meta.platform.javaVersion}\` / Jackson \`${meta.platform.jacksonVersion}\``,
        `- \`com.mugsun:mugsun-bom:${meta.platform.mugsunCoreVersion}\``,
        `- 数据库方言：${db.name[lang]}`,
        `- 已选 Starters：${req.starters.length ? req.starters.map((s) => `\`${s}\``).join(', ') : '仅核心工具'}`,
        '',
        '## 快速开始',
        '```bash',
        ...buildNextSteps(req, meta)[lang].slice(1),
        '```',
        ''
      ].join('\n')
    })

    if (hasCompose) {
      files.push({
        path: 'docker-compose.yml',
        keyFile: true,
        content: [
          `services:`,
          ...(!startInfra ? ['  app:', '    build: .'] : []),
          ...(dbContainer
            ? [
                db.id === 'mysql' ? '  mysql:' : '  postgres:',
                db.id === 'mysql' ? '    image: mysql:8.4' : '    image: postgres:16-alpine',
                '    ports:',
                `      - "127.0.0.1:${db.defaultPort}:${db.defaultPort}"`,
                '    environment:',
                `      - ${db.id === 'mysql' ? 'MYSQL_DATABASE' : 'POSTGRES_DB'}=\${DB_NAME:-${dbName}}`
              ]
            : []),
          ...(needsRedis
            ? [
                `  redis:`,
                `    image: redis:7-alpine`,
                `    ports:`,
                `      - "127.0.0.1:6379:6379"`
              ]
            : []),
          ...(hasNacos
            ? [
                `  nacos:`,
                `    image: nacos/nacos-server:v3.0.3`,
                `    ports:`,
                `      - "127.0.0.1:8848:8848"`,
                `      - "127.0.0.1:9848:9848"`,
                `      - "127.0.0.1:8849:8849"`,
                `    environment:`,
                `      - MODE=standalone`,
                `      - NACOS_AUTH_TOKEN=\${NACOS_AUTH_TOKEN:?Run ./scripts/init-env.sh first}`
              ]
            : []),
          ''
        ].join('\n')
      })
      files.push({
        path: '.env.example',
        keyFile: req.infraServices.length > 0,
        content: [
          ...(needsDb ? [
            'DB_HOST=localhost', `DB_PORT=${db.defaultPort}`, `DB_NAME=${dbName}`, 'DB_USERNAME=mugsun', 'DB_PASSWORD=',
            ...(db.id === 'mysql' ? ['DB_ROOT_PASSWORD='] : [])
          ] : []),
          ...(needsRedis ? ['REDIS_HOST=localhost', 'REDIS_PORT=6379', 'REDIS_PASSWORD='] : []),
          ...(hasNacos ? [`NACOS_AUTH_TOKEN=`] : []),
          ''
        ].join('\n')
      })
      files.push({
        path: 'scripts/init-env.sh',
        content: '#!/usr/bin/env bash\nset -euo pipefail\n# Initializes .env with local random secrets (chmod 600)\n'
      })
    }
    if (req.deliveryOptions.dockerfile) {
      files.push({ path: '.dockerignore', content: 'target/\n.git/\n*.log\n' })
      files.push({
        path: 'Dockerfile',
        content: [
          `FROM eclipse-temurin:25-jdk AS build`,
          `WORKDIR /app`,
          `COPY . .`,
          `RUN ./mvnw -B -DskipTests package`,
          '',
          `FROM eclipse-temurin:25-jre`,
          `WORKDIR /app`,
          `COPY --from=build /app/target/*.jar app.jar`,
          `EXPOSE 8080`,
          `ENTRYPOINT ["java", "-jar", "/app/app.jar"]`,
          ''
        ].join('\n')
      })
    }
    if (req.deliveryOptions.githubCi) {
      files.push({ path: '.github/workflows/ci.yml', content: renderCi(meta, req.projectType) })
    }
    return files
  }

  // fullstack or backend
  const isFullstack = req.projectType === 'fullstack'
  const composite = isFullstack || req.includeApp
  const bk = (rel: string) => (composite ? `backend/${rel}` : rel)
  const bizPackage = req.bizPackage || req.packageName
  const bizMod = `${req.artifactId}-biz`
  const optionalModules = meta.modules.filter((m) => req.modules.includes(m.id))
  const moduleDirs = optionalModules.map((m) => m.bootModuleDir ?? `mugsun-boot-${m.id}`)
  const modList = ['mugsun-boot-core', ...moduleDirs, bizMod, 'mugsun-boot-server']
  const fastTest = `./mvnw -B -pl ${bizMod},mugsun-boot-server -am -Pfast test`
  if (composite) files.push({ path: bk('README.md'), content: `# ${bizMod}\n\n[工程根目录](../README.md)\n\n${fastTest}\n` })

  files.push({
    path: 'README.md',
    keyFile: true,
    content: [
      `# ${req.name}`,
      '',
      req.description,
      '',
      '## 工程配置',
      `- 工程形态：\`${req.projectType}\``,
      `- 平台版本：mugsun-boot \`${meta.platform.bootVersion}\` / Spring Boot \`${meta.platform.springBootVersion}\` / JDK \`${meta.platform.javaVersion}\``,
      `- 数据库方言：${db.name[lang]}（默认端口 \`${db.defaultPort}\`）`,
      `- 可选业务模块：${req.modules.length ? req.modules.join(', ') : '无（仅核心基座）'}`,
      `- 业务扩展模块：\`${bizMod}\`（\`${bizPackage}\`）`,
      `- 快速验证：\`${composite ? 'cd backend && ' : ''}${fastTest}\``,
      req.includeApp ? `- 附带移动端：\`mobile/\`（\`${req.appOptions.appSlug}\`）` : '',
      db.initCommandHint ? `\n## 数据库初始化\n\`\`\`bash\n${db.initCommandHint[lang]}\n\`\`\`` : '',
      ''
    ]
      .filter(Boolean)
      .join('\n')
  })

  files.push({
    path: bk('pom.xml'),
    keyFile: true,
    content: [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<project xmlns="http://maven.apache.org/POM/4.0.0">`,
      `  <modelVersion>4.0.0</modelVersion>`,
      '  <groupId>com.mugsun</groupId>',
      '  <artifactId>mugsun-boot</artifactId>',
      `  <version>${meta.platform.bootVersion}</version>`,
      `  <packaging>pom</packaging>`,
      `  <modules>`,
      ...modList.map((m) => `    <module>${m}</module>`),
      `  </modules>`,
      `</project>`,
      ''
    ].join('\n')
  })

  files.push({
    path: bk('mugsun-boot-server/pom.xml'),
    keyFile: true,
    content: serverPom(meta, bizMod, req.modules, db.id, [
      mavenDependency('com.mugsun', 'mugsun-boot-core'),
      mavenDependency(req.groupId, bizMod, 'compile', req.version),
      ...optionalModules.map((m) => mavenDependency('com.mugsun', m.bootArtifactId ?? `mugsun-boot-${m.id}`)),
      ...db.driverDependencies
        .filter((d) => !(d.groupId === 'org.postgresql' && d.artifactId === 'postgresql'))
        .filter((d) => !(d.groupId === 'org.flywaydb' && d.artifactId === 'flyway-database-postgresql'))
        .filter((d) => d.purpose !== 'flyway' || db.flywayEnabled)
        .map((d) => mavenDependency(d.groupId, d.artifactId, d.scope, d.version)),
      mavenDependency('org.springframework.boot', 'spring-boot-starter-test', 'test'),
      mavenDependency('com.mugsun', 'mugsun-boot-core', 'test', null, 'test-jar'),
      mavenDependency('org.springframework.boot', 'spring-boot-resttestclient', 'test'),
      mavenDependency('org.springframework.boot', 'spring-boot-starter-restclient', 'test'),
      mavenDependency('org.testcontainers', 'testcontainers-junit-jupiter', 'test'),
      mavenDependency('org.testcontainers', 'testcontainers-postgresql', 'test'),
      mavenDependency('com.icegreen', 'greenmail', 'test')
    ].join('\n'))
  })

  const trackEnabled = req.modules.includes('track') && db.trackSupported
  const hasMinio = req.infraServices.includes('minio') && req.deliveryOptions.dockerCompose
  const hasPowerJob = req.infraServices.includes('powerjob') && req.deliveryOptions.dockerCompose
  const hasObs = req.infraServices.includes('observability') && req.deliveryOptions.dockerCompose
  const hasMailpit = req.infraServices.includes('mailpit') && req.deliveryOptions.dockerCompose
  const hasInfra = hasMinio || hasPowerJob || hasObs || hasMailpit

  files.push({
    path: bk('mugsun-boot-server/src/main/resources/mugsun-dialect.yml'),
    keyFile: true,
    content: [
      `spring:`,
      `  config:`,
      `    activate:`,
      `      on-profile: "!test"`,
      `  flyway:`,
      `    enabled: ${db.flywayEnabled}`,
      `    locations: ${db.flywayLocations}`,
      `mybatis-flex:`,
      `  datasource:`,
      `    primary:`,
      `      url: \${DB_URL:${jdbcUrl}}`,
      `mugsun:`,
      `  track:`,
      `    enabled: \${MUGSUN_TRACK_ENABLED:${trackEnabled}}`,
      ...(hasInfra
        ? [
            `---`,
            `# 仅在本地开发环境生效（!test & !prod），绝不泄漏至生产配置`,
            `spring:`,
            `  config:`,
            `    activate:`,
            `      on-profile: "!test & !prod"`,
            ...(hasMailpit
              ? [
                  `  mail:`,
                  `    host: \${SMTP_HOST:127.0.0.1}`,
                  `    port: \${SMTP_PORT:1025}`,
                  `    username: \${SMTP_USERNAME:dev@mugsun.local}`,
                  `    password: \${SMTP_PASSWORD:mailpit-dev}`
                ]
              : []),
            ...(hasMinio || hasObs
              ? [
                  `mugsun:`,
                  ...(hasMinio
                    ? [
                        `  oss:`,
                        `    outbound:`,
                        `      allow-hosts: [localhost, 127.0.0.1, minio, rustfs]`
                      ]
                    : []),
                  ...(hasObs
                    ? [
                        `  trace:`,
                        `    otlp:`,
                        `      enabled: \${MUGSUN_OTLP_ENABLED:true}`,
                        `  log:`,
                        `    format: \${MUGSUN_LOG_FORMAT:json}`
                      ]
                    : [])
                ]
              : []),
            ...(hasPowerJob
              ? [
                  `powerjob:`,
                  `  worker:`,
                  `    enabled: \${POWERJOB_ENABLED:true}`,
                  `    allow-lazy-connect-server: true`,
                  `    app-name: \${POWERJOB_APP_NAME:${req.artifactId}}`,
                  `    server-address: \${POWERJOB_SERVER_ADDRESS:127.0.0.1:7700}`
                ]
              : [])
          ]
        : []),
      ''
    ].join('\n')
  })

  files.push({
    path: bk('mugsun-boot-core/src/main/resources/application.yml'),
    keyFile: true,
    content: [
      `spring:`,
      '  config:',
      '    import:',
      '      - classpath:mugsun-dialect.yml',
      '      - optional:file:./config/application-local.yml',
      `  application:`,
      `    name: ${req.artifactId}`,
      `  datasource:`,
      `    url: \${DB_URL:${jdbcUrl}}`,
      `    username: \${DB_USER:mugsun}`,
      `    password: \${DB_PASSWORD:}`,
      `  flyway:`,
      `    enabled: ${db.flywayEnabled}`,
      `    locations: ${db.flywayLocations}`,
      `mugsun:`,
      `  gis:`,
      `    enabled: \${MUGSUN_GIS_ENABLED:${req.modules.includes('gis')}}`,
      `  track:`,
      `    enabled: \${MUGSUN_TRACK_ENABLED:${trackEnabled}}`,
      `  ai:`,
      `    enabled: \${MUGSUN_AI_ENABLED:${req.modules.includes('ai')}}`,
      ''
    ].join('\n')
  })

  files.push({ path: bk('mvnw'), content: '#!/bin/sh\nexec java -jar .mvn/wrapper/maven-wrapper.jar "$@"\n' })
  files.push(
    { path: bk('mvnw.cmd'), content: '@echo off\r\n' },
    { path: bk('.mvn/wrapper/maven-wrapper.properties'), content: '# Maven Wrapper\n' },
    { path: bk('config/application-local.yml.example'), content: 'spring:\n  datasource:\n    url: ${DB_URL}\n' },
    { path: bk('mugsun-boot-core/pom.xml'), content: '<project><artifactId>mugsun-boot-core</artifactId></project>\n' }
  )
  files.push({
    path: bk(`mugsun-boot-core/src/main/resources/${db.flywayLocations.replace('classpath:', '')}/V1__baseline.sql`),
    content: `-- Mugsun ${db.name.en} baseline DDL\nCREATE TABLE sys_tenant (id BIGINT PRIMARY KEY, name VARCHAR(100) NOT NULL);\n`
  })

  optionalModules.forEach((m, index) => {
    files.push({
      path: bk(`${moduleDirs[index]}/pom.xml`),
      content: `<project><artifactId>${m.bootArtifactId ?? moduleDirs[index]}</artifactId></project>\n`
    })
  })

  const bizPath = bizPackage.replace(/\./g, '/')
  const bizJava = `${bizMod}/src/main/java/${bizPath}`
  const cls = `${pascal(req.artifactId)}BizController`
  const auto = `${pascal(req.artifactId)}BizAutoConfiguration`
  const biz = businessSources(req, meta, bizPackage, bizMod, cls, auto)
  files.push({
    path: bk(`${bizMod}/pom.xml`),
    keyFile: true,
    content: biz.pom
  }, {
    path: bk(`${bizJava}/${auto}.java`),
    keyFile: true,
    content: biz.configuration
  }, {
    path: bk(`${bizJava}/dto/BizInfoResponse.java`),
    content: biz.dto
  }, {
    path: bk(`${bizJava}/controller/${cls}.java`),
    keyFile: true,
    content: biz.controller
  }, {
    path: bk(`${bizMod}/src/test/java/${bizPath}/controller/${cls}Test.java`),
    content: biz.tests
  }, {
    path: bk(`${bizMod}/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`),
    content: `${bizPackage}.${auto}\n`
  })

  if (db.initScriptRequired) {
    files.push({
      path: bk('scripts/init-db.sh'),
      keyFile: true,
      content: `#!/usr/bin/env bash\nset -euo pipefail\n# ${db.initCommandHint?.[lang] ?? ''}\n`
    })
  }

  if (isFullstack) {
    const removed = new Set(meta.modules.filter((m) => !req.modules.includes(m.id)).flatMap((m) => m.pcNpmRemove ?? []))
    const deps: Record<string, string> = {
      vue: '^3.5.22',
      'element-plus': '^2.11.4',
      'vite-plugin-static-copy': '^2.2.0'
    }
    if (!removed.has('cesium')) deps.cesium = '^1.125.0'
    if (!removed.has('@mugsun/track-web')) deps['@mugsun/track-web'] = '^1.0.0'
    if (!removed.has('vue-element-plus-x')) deps['vue-element-plus-x'] = '^1.3.0'

    files.push({
      path: 'frontend/package.json',
      keyFile: true,
      content: JSON.stringify({ name: `${req.artifactId}-pc`, version: '1.0.0', private: true, packageManager: `pnpm@${meta.platform.pnpmVersion}`, dependencies: deps }, null, 2) + '\n'
    })
    files.push({
      path: 'frontend/.env.development',
      keyFile: true,
      content: [
        `VITE_APP_TITLE=${req.name}`,
        `VITE_PORT=3006`,
        `VITE_API_PROXY_URL=http://localhost:8080`,
        `VITE_ENABLE_GIS=${req.modules.includes('gis')}`,
        `VITE_ENABLE_TRACK=${req.modules.includes('track')}`,
        `VITE_ENABLE_AI=${req.modules.includes('ai')}`,
        ''
      ].join('\n')
    })
    if (req.deliveryOptions.dockerfile) files.push({
      path: 'frontend/Dockerfile',
      content: `FROM node:${meta.platform.nodeVersion.match(/\d+/)?.[0]}-alpine\nRUN npm install --global pnpm@${meta.platform.pnpmVersion}\nCOPY package.json ./\nRUN pnpm install --no-frozen-lockfile\n`
    })
    files.push({ path: 'frontend/public/favicon.ico', binary: true, size: 3467, content: '' })
    for (const m of req.modules) {
      files.push({ path: `frontend/modules/${m}/routes.ts`, content: `export default [{ path: '/${m}', name: '${m}' }]\n` })
    }
  }

  if (req.includeApp) {
    files.push(...renderMobileFiles('mobile', req))
  }

  if (req.deliveryOptions.dockerCompose) {
    if (db.id === 'postgresql') {
      files.push({ path: 'docker/postgres/init-db.sql', content: '-- PostgreSQL initialization\n' },
        { path: 'docker/postgres/00-init-db.sh', content: '#!/bin/sh\n# Initialize PostgreSQL\n' })
    } else if (db.id === 'mysql' && req.modules.includes('track')) {
      files.push({ path: 'docker/mysql/01-init-track.sh', content: '#!/bin/sh\n# Initialize track database\n' })
    }
    files.push({
      path: 'docker-compose.yml',
      keyFile: true,
      content: [
        ...(hasObs
          ? [
              `include:`,
              `  - path: ${bk('deploy/observability/docker-compose.observability.yml')}`,
              `    env_file:`,
              `      - .env`,
              ``
            ]
          : []),
        `services:`,
        ...(db.dockerImage
          ? [
            db.id === 'mysql' ? '  mysql:' : '  postgres:',
              `    image: ${db.dockerImage}`,
              `    ports:`,
              `      - "127.0.0.1:${db.defaultPort}:${db.defaultPort}"`
            ]
          : [`  # ${db.name[lang]} 请指向外部数据库实例`]),
        `  redis:`,
        `    image: redis:7-alpine`,
        `    ports:`,
        `      - "127.0.0.1:6379:6379"`,
        ...(hasMinio
          ? [
              `  minio:`,
              `    # Apache 2.0 RustFS（S3v4 / MinIO 协议兼容，原生支持 amd64/arm64）`,
              `    image: \${MUGSUN_OSS_IMAGE:-rustfs/rustfs:1.1.0}`,
              `    command: ["/data"]`,
              `    environment:`,
              `      RUSTFS_ACCESS_KEY: \${MUGSUN_MINIO_ROOT_USER:-mugsunadmin}`,
              `      RUSTFS_SECRET_KEY: \${MUGSUN_MINIO_ROOT_PASSWORD:?Run ./scripts/init-env.sh first}`,
              `      RUSTFS_CONSOLE_ENABLE: "true"`,
              `      RUSTFS_CONSOLE_ADDRESS: ":9001"`,
              `    ports:`,
              `      - "127.0.0.1:\${MUGSUN_MINIO_API_PORT:-9000}:9000"`,
              `      - "127.0.0.1:\${MUGSUN_MINIO_CONSOLE_PORT:-9001}:9001"`,
              `  minio-init:`,
              `    image: \${MUGSUN_OSS_IMAGE:-rustfs/rustfs:1.1.0}`,
              `    depends_on:`,
              `      minio:`,
              `        condition: service_healthy`,
              `    entrypoint: ["/bin/sh", "-c"]`,
              `    command:`,
              `      - |`,
              `        code="$$(printf 'user = "%s:%s"\\n' "$$MUGSUN_MINIO_ROOT_USER" "$$MUGSUN_MINIO_ROOT_PASSWORD" | curl -sS -o /dev/null -w '%{http_code}' -K - -X PUT --aws-sigv4 'aws:amz:us-east-1:s3' "http://minio:9000/$$MUGSUN_MINIO_BUCKET")"`,
              `        [ "$$code" = "200" ] || [ "$$code" = "409" ]`,
              `    restart: "no"`
            ]
          : []),
        ...(hasPowerJob
          ? [
              `  powerjob-server:`,
              `    image: \${MUGSUN_POWERJOB_IMAGE:-powerjob/powerjob-server:5.1.0}`,
              `    ports:`,
              `      - "127.0.0.1:\${MUGSUN_POWERJOB_PORT:-7700}:7700"`,
              `      - "127.0.0.1:\${MUGSUN_POWERJOB_AKKA_PORT:-10086}:10086"`,
              `      - "127.0.0.1:\${MUGSUN_POWERJOB_HTTP_PORT:-10010}:10010"`,
              `    environment:`,
              `      - JVMOPTIONS=-Xms256m -Xmx512m`
            ]
          : []),
        ...(hasMailpit
          ? [
              `  mailpit:`,
              `    image: axllent/mailpit:v1.24`,
              `    ports:`,
              `      - "127.0.0.1:8025:8025"`,
              `      - "127.0.0.1:1025:1025"`,
              `    environment:`,
              `      - MP_SMTP_AUTH_ACCEPT_ANY=1`,
              `      - MP_SMTP_AUTH_ALLOW_INSECURE=1`
            ]
          : []),
        ''
      ].join('\n')
    })
    files.push({
      path: '.env.example',
      keyFile: hasInfra,
      content: [
        `MUGSUN_DB_PASSWORD=`,
        `MUGSUN_REDIS_PASSWORD=`,
        `MUGSUN_API_KEY=`,
        ...(hasMinio
          ? [
              `MUGSUN_MINIO_ROOT_USER=mugsunadmin`,
              `MUGSUN_MINIO_ROOT_PASSWORD=`,
              `MUGSUN_MINIO_BUCKET=mugsun`
            ]
          : []),
        ...(hasPowerJob
          ? [
              `POWERJOB_ENABLED=true`,
              `POWERJOB_SERVER=127.0.0.1:7700`,
              `POWERJOB_APP_NAME=${req.artifactId}`,
              `POWERJOB_OPENAPI_PASSWORD=`
            ]
          : []),
        ...(hasObs
          ? [
              `MUGSUN_GRAFANA_USER=admin`,
              `MUGSUN_GRAFANA_PASSWORD=`,
              `MUGSUN_OTLP_ENABLED=true`,
              `MUGSUN_LOG_FORMAT=json`
            ]
          : []),
        ...(hasMailpit
          ? [
              `SMTP_HOST=127.0.0.1`,
              `SMTP_PORT=1025`
            ]
          : []),
        ''
      ].join('\n')
    })
    files.push({
      path: 'scripts/init-env.sh',
      content: '#!/usr/bin/env bash\nset -euo pipefail\n# Copies .env.example to .env and populates blank secrets (chmod 600)\n'
    })
  }
  if (req.deliveryOptions.dockerfile) {
    const ignore = ['**', '!pom.xml', ...modList.flatMap((m) => [`!${m}/pom.xml`, `!${m}/src/**`])].join('\n')
    for (const path of ['.dockerignore', 'Dockerfile.dockerignore']) files.push({ path: bk(path), content: ignore })
    files.push({
      path: bk('Dockerfile'),
      content: `FROM eclipse-temurin:25-jre\nWORKDIR /app\nCOPY mugsun-boot-server/target/*.jar app.jar\nEXPOSE 8080\nENTRYPOINT ["java","-jar","/app/app.jar"]\n`
    })
  }
  if (req.deliveryOptions.githubCi) {
    files.push({ path: '.github/workflows/ci.yml', content: renderCi(meta, req.projectType, composite, fastTest) })
  }

  return files
}

function toPreviewTree(files: VirtualFile[]): { tree: PreviewNode[]; dirCount: number; totalSizeBytes: number; keyFiles: string[] } {
  const root: PreviewNode = { name: '', path: '', type: 'dir', children: [] }
  let totalSizeBytes = 0
  const keyFiles: string[] = []
  const enc = new TextEncoder()

  for (const f of files) {
    const size = f.binary ? (f.size ?? 2048) : enc.encode(f.content).byteLength
    totalSizeBytes += size
    if (f.keyFile) keyFiles.push(f.path)

    const parts = f.path.split('/')
    let cur = root
    parts.forEach((name, idx) => {
      const p = parts.slice(0, idx + 1).join('/')
      const isFile = idx === parts.length - 1
      let next = cur.children!.find((c) => c.name === name)
      if (!next) {
        if (isFile) {
          const lang = f.binary ? null : detectLanguage(f.path)
          next = {
            name,
            path: p,
            type: 'file',
            size,
            previewable: !f.binary && lang !== null,
            keyFile: Boolean(f.keyFile),
            language: lang
          }
        } else {
          next = { name, path: p, type: 'dir', children: [] }
        }
        cur.children!.push(next)
      }
      cur = next
    })
  }

  let dirCount = 0
  const sort = (nodes: PreviewNode[]) => {
    nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    for (const n of nodes) {
      if (n.type === 'dir') {
        dirCount++
        if (n.children) sort(n.children)
      }
    }
  }
  sort(root.children!)
  return { tree: root.children!, dirCount, totalSizeBytes, keyFiles }
}

/* ---------- 服务端校验（对齐 docs/api-contract.md §3.3 & §8.2） ---------- */
const ERROR_MSG: Record<string, L10n> = {
  INVALID_PARAMETER: l('部分参数格式不正确，请修正后重试。', 'Some parameters are invalid. Fix the highlighted fields and try again.'),
  UNSUPPORTED_OPTION: l('请求包含暂不支持的选项：{0}。', 'Unsupported option: {0}.'),
  UNKNOWN_MODULE: l('未知的可选模块：{0}。', 'Unknown module: {0}.'),
  UNKNOWN_STARTER: l('未知的 Starter：{0}。', 'Unknown starter: {0}.'),
  UNKNOWN_INFRA_SERVICE: l('未知的本地容器服务：{0}。', 'Unknown local service: {0}.'),
  OPTION_NOT_APPLICABLE: l('选项 {0} 不适用于当前工程形态。', 'Option {0} is not applicable to the selected project type.'),
  BINARY_FILE_NOT_PREVIEWABLE: l('二进制文件不支持文本预览。', 'Binary files cannot be previewed as text.'),
  FILE_NOT_FOUND: l('未找到指定预览文件。', 'The requested file does not exist in the generated project.'),
  RATE_LIMITED: l('请求过于频繁，请在 {0} 秒后重试。', 'Too many requests. Try again in {0} seconds.'),
  GENERATION_FAILED: l('生成失败，请稍后重试。', 'Generation failed. Try again later.'),
  TEMPLATE_UNAVAILABLE: l('上游源码快照暂未就绪，请稍后重试。', 'Upstream source snapshot is unavailable. Try again later.'),
  NOT_FOUND: l('请求的接口不存在。', 'The requested resource does not exist.'),
  NOT_ACCEPTABLE: l('无法满足请求 Accept 格式。', 'The response format cannot satisfy the Accept header.'),
  UNSUPPORTED_MEDIA_TYPE: l('不支持的请求体类型。', 'Unsupported Content-Type.')
}

const fmt = (s: string, args: unknown[]) => s.replace(/\{(\d)\}/g, (_m, i) => String(args[Number(i)] ?? ''))

type Problem = { field: string; reason: string; message?: L10n; args?: unknown[] }

function json(status: number, body: unknown, id: string, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Request-Id': id, ...extra }
  })
}

function problemResponse(
  status: number,
  code: string,
  problems: Problem[],
  lang: 'zh' | 'en',
  id: string,
  extra: Record<string, string> = {}
) {
  if (status === 429 && extra['Retry-After'] === undefined) extra = { ...extra, 'Retry-After': '5' }
  const details: ErrorDetail[] = problems.map((p) => ({
    field: p.field,
    reason: p.reason,
    message: p.message ? fmt(p.message[lang], p.args ?? []) : p.reason
  }))
  const joined = [...new Set(problems.map((p) => String(p.args?.[0] ?? p.field)))].join(', ')
  const message = fmt((ERROR_MSG[code] ?? l(code, code))[lang], [extra['Retry-After'] ?? joined])
  const body: ErrorBody = { code, message, requestId: id, timestamp: new Date().toISOString(), details }
  return json(status, body, id, extra)
}

function validateServerRequest(raw: GenerateRequest, meta: Metadata, lang: 'zh' | 'en', id: string): Response | null {
  const ptId = raw.projectType || meta.defaults.projectType
  const norm = normalizeRequest(raw, lang, meta)
  const invalid: Problem[] = validateRequestFields(raw, meta).map(({ field, reason }) => {
    if (reason === 'prohibitedRootPackage') {
      const root = norm[field as 'packageName' | 'bizPackage'].split('.')[0]
      return { field, reason, args: [root], message: l('JVM 禁止使用根包 {0} 或其子包。', 'The JVM prohibits the root package {0} and its subpackages.') }
    }
    if (reason === 'keyword') {
      const pkg = norm[field as 'packageName' | 'bizPackage']
      return { field, reason, args: [pkg.split('.').find(isReservedSegment)], message: l('包名中不能包含 Java 关键字：{0}', 'Package segment "{0}" is a Java keyword.') }
    }
    return { field, reason }
  })
  if (invalid.length) return problemResponse(400, 'INVALID_PARAMETER', invalid, lang, id)
  const typeMeta = meta.projectTypes.find((t) => t.id === ptId)
  if (!typeMeta) {
    return problemResponse(400, 'UNSUPPORTED_OPTION', [{ field: 'projectType', reason: 'unsupported', args: [ptId] }], lang, id)
  }
  if (typeMeta.comingSoon || typeMeta.status === 'planned') {
    return problemResponse(400, 'UNSUPPORTED_OPTION', [{ field: 'projectType', reason: 'comingSoon', args: [ptId] }], lang, id)
  }


  if (typeMeta.supportsDatabase && !meta.databases.some((d) => d.id === norm.database)) {
    return problemResponse(400, 'UNSUPPORTED_OPTION', [{ field: 'database', reason: 'unsupported', args: [norm.database] }], lang, id)
  }

  if (Array.isArray(raw.modules) && raw.modules.length > 0) {
    const known = new Set(meta.modules.map((m) => m.id))
    const unknown = raw.modules.filter((m) => !known.has(m))
    if (unknown.length) {
      return problemResponse(400, 'UNKNOWN_MODULE', unknown.map((m) => ({ field: 'modules', reason: 'unknown', args: [m] })), lang, id)
    }
    if (!typeMeta.supportsModules) {
      return problemResponse(400, 'OPTION_NOT_APPLICABLE', [{ field: 'modules', reason: 'notApplicable', args: ['modules'] }], lang, id)
    }
  }

  if (Array.isArray(raw.starters) && raw.starters.length > 0) {
    const known = new Set(meta.starters.map((s) => s.id))
    const unknown = raw.starters.filter((s) => !known.has(s))
    if (unknown.length) {
      return problemResponse(400, 'UNKNOWN_STARTER', unknown.map((s) => ({ field: 'starters', reason: 'unknown', args: [s] })), lang, id)
    }
    if (!typeMeta.supportsStarters) {
      return problemResponse(400, 'OPTION_NOT_APPLICABLE', [{ field: 'starters', reason: 'notApplicable', args: ['starters'] }], lang, id)
    }
  }

  if (Array.isArray(raw.infraServices) && raw.infraServices.length > 0) {
    const infraMap = new Map((meta.infraServices ?? []).map((s) => [s.id, s]))
    const unknown = raw.infraServices.filter((id) => !infraMap.has(id))
    if (unknown.length) {
      return problemResponse(400, 'UNKNOWN_INFRA_SERVICE', unknown.map((s) => ({ field: 'infraServices', reason: 'unknown', args: [s] })), lang, id)
    }
    if (!typeMeta.supportsInfraServices || !norm.deliveryOptions.dockerCompose) {
      return problemResponse(400, 'OPTION_NOT_APPLICABLE', [{ field: 'infraServices', reason: 'notApplicable', args: ['infraServices'] }], lang, id)
    }
    const activeStarters = new Set(norm.starters)
    const invalidInfra = raw.infraServices.filter((sid) => {
      const spec = infraMap.get(sid)!
      return !spec.projectTypes.includes(ptId) || !spec.requiresStarters.every((r) => activeStarters.has(r))
    })
    if (invalidInfra.length) {
      return problemResponse(400, 'OPTION_NOT_APPLICABLE', invalidInfra.map((s) => ({ field: 'infraServices', reason: 'notApplicable', args: [s] })), lang, id)
    }
  }

  if (raw.includeApp && !typeMeta.supportsAppAddon) {
    return problemResponse(400, 'OPTION_NOT_APPLICABLE', [{ field: 'includeApp', reason: 'notApplicable', args: ['includeApp'] }], lang, id)
  }

  return null
}

function isSafeRelativePath(path: string): boolean {
  if (!path || path.length > 512) return false
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0') || path.includes('//')) return false
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(path)) return false
  return !path.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
}

const RID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const mockRequestId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return `01MOCK${Array.from(bytes, (b) => RID_ALPHABET[b & 31]).join('')}`
}

const wait = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

const hang = (signal?: AbortSignal | null) => wait(1e9, signal)

// Bind raw query values before validation. Share hydration intentionally discards invalid fields.
function bindQuery(query: string, meta: Metadata): GenerateRequest {
  const q = new URLSearchParams(query)
  const raw: GenerateRequest = { projectType: q.get('projectType') ?? q.get('type') ?? meta.defaults.projectType }
  for (const key of ['groupId', 'artifactId', 'name', 'description', 'packageName', 'bizPackage', 'version', 'baseDir'] as const) {
    const value = q.get(key)
    if (value !== null) raw[key] = value
  }
  raw.database = q.get('database') ?? q.get('db') ?? undefined
  for (const key of ['modules', 'starters', 'infraServices'] as const) {
    const values = q.getAll(key)
    if (key === 'infraServices') values.push(...q.getAll('infra'))
    if (values.length) raw[key] = values.flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)
  }
  const enabled = (s: string) => /^(true|1|yes|on)$/i.test(s.trim())
  if (q.has('includeApp')) raw.includeApp = enabled(q.get('includeApp')!)
  for (const { id, type } of meta.appOptions.fields) {
    const value = q.get(id) ?? q.get('appOptions.' + id) ?? (id === 'apiBaseUrl' ? q.get('appApiBaseUrl') : null)
    if (value !== null) raw.appOptions = { ...raw.appOptions, [id]: type === 'boolean' ? enabled(value) : value }
  }
  for (const key of ['dockerCompose', 'dockerfile', 'githubCi'] as const) {
    const value = q.get(key) ?? q.get('deliveryOptions.' + key)
    if (value !== null) raw.deliveryOptions = { ...raw.deliveryOptions, [key]: enabled(value) }
  }
  return raw
}

function readBodyJson<T>(init?: RequestInit): T | null {
  if (typeof init?.body !== 'string') return null
  try {
    return JSON.parse(init.body) as T
  } catch {
    return null
  }
}

function checkGenerateFault(mode: string, lang: 'zh' | 'en', id: string): Response | null {
  if (mode === 'gen-fail' || mode === 'download-500') return problemResponse(500, 'GENERATION_FAILED', [], lang, id)
  if (mode === 'gen-503') return problemResponse(503, 'TEMPLATE_UNAVAILABLE', [], lang, id)
  if (mode === 'gen-406') return problemResponse(406, 'NOT_ACCEPTABLE', [], lang, id)
  if (mode === 'gen-415') return problemResponse(415, 'UNSUPPORTED_MEDIA_TYPE', [], lang, id)
  if (mode === 'download-429') return problemResponse(429, 'RATE_LIMITED', [], lang, id, { 'Retry-After': '2' })
  if (mode === 'gen-429') return problemResponse(429, 'RATE_LIMITED', [], lang, id, { 'Retry-After': '30' })
  if (mode === 'gen-unknown-module') {
    return problemResponse(400, 'UNKNOWN_MODULE', [{ field: 'modules', reason: 'unknown', args: ['legacy-report'] }], lang, id)
  }
  if (mode === 'gen-invalid-other') {
    return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'request', reason: 'invalid' }], lang, id)
  }
  if (mode === 'gen-unsupported') {
    return problemResponse(400, 'UNSUPPORTED_OPTION', [{ field: 'projectType', reason: 'comingSoon', args: ['cloud'] }], lang, id)
  }
  if (mode === 'gen-invalid') {
    return problemResponse(
      400,
      'INVALID_PARAMETER',
      [
        { field: 'groupId', reason: 'pattern' },
        { field: 'packageName', reason: 'keyword', args: ['class'] }
      ],
      lang,
      id
    )
  }
  if (mode === 'gen-stack') {
    const stack =
      'java.lang.IllegalStateException: Cannot parse request body\n\tat com.mugsun.start.web.GenerateController.zip(GenerateController.java:42)'
    return json(400, { code: 'INVALID_PARAMETER', message: stack, requestId: id, details: [{ field: 'request', reason: 'invalid', message: stack }] }, id)
  }
  if (mode === 'gen-invalid-noreason') {
    return json(400, { code: 'INVALID_PARAMETER', message: '', requestId: id, details: [{ field: 'groupId', reason: 'required', message: '' }] }, id)
  }
  return null
}

function mockRev(catalogVersion: string): string {
  let h = 2166136261
  for (let i = 0; i < catalogVersion.length; i++) {
    h ^= catalogVersion.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `mock${(h >>> 0).toString(16).padStart(8, '0')}`
}

export async function mockFetch(url: string, init?: RequestInit): Promise<Response> {
  const [path, ...queryParts] = url.replace(MOCK_BASE, '').split('?')
  const query = queryParts.join('?')
  const signal = init?.signal
  const headers = new Headers(init?.headers)
  const lang: 'zh' | 'en' = headers.get('Accept-Language') === 'zh' ? 'zh' : 'en'
  const mode = mockMode()
  const id = mockRequestId()
  const meta = buildMockMetadata(mode === 'meta-degraded')

  if (path === '/healthz') {
    const ready = mode !== 'meta-degraded'
    const source = (version: string) => ({
      ready,
      version,
      mode: 'local',
      ...(ready ? { provenance: { origin: 'local', commit: 'unknown', tag: '', sha256: '' } } : {})
    })
    return json(
      200,
      {
        status: mode === 'meta-degraded' ? 'DEGRADED' : 'UP',
        catalogVersion: meta.catalogVersion,
        mugsunCoreVersion: meta.platform.mugsunCoreVersion,
        sourceMode: 'local',
        sources: {
          boot: source(meta.platform.bootVersion),
          pc: source(meta.platform.pcVersion),
          app: source(meta.platform.appVersion)
        }
      },
      id
    )
  }

  if (path === '/api/v1/metadata') {
    if (mode === 'meta-loading' || mode === 'meta-timeout') await hang(signal)
    await wait(120, signal)
    if (mode === 'meta-error') return problemResponse(503, 'TEMPLATE_UNAVAILABLE', [], lang, id)
    return json(200, meta, id, { ETag: `"mock-${meta.catalogVersion}"`, 'Cache-Control': 'public, max-age=300' })
  }

  if (path === '/api/v1/preview') {
    await wait(100, signal)
    if (mode === 'preview-error') return problemResponse(500, 'GENERATION_FAILED', [], lang, id)
    if (mode === 'preview-429' || mode === 'preview-429-short') {
      return problemResponse(429, 'RATE_LIMITED', [], lang, id, { 'Retry-After': mode === 'preview-429' ? '30' : '2' })
    }
    if (mode === 'preview-body-invalid') {
      return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'body', reason: 'invalid' }], lang, id)
    }
    const raw = init?.body != null ? readBodyJson<GenerateRequest>(init) : bindQuery(query, meta)
    if (!raw) return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'body', reason: 'invalid' }], lang, id)
    const bad = validateServerRequest(raw, meta, lang, id)
    if (bad) return bad

    const norm = normalizeRequest(raw, lang, meta)
    const files = buildVirtualFiles(norm, meta, lang)
    const { tree, dirCount, totalSizeBytes, keyFiles } = toPreviewTree(files)
    const warnings = computeInstantWarnings(raw, meta)
    const result: PreviewResult = {
      requestId: id,
      root: norm.baseDir,
      projectType: norm.projectType,
      truncated: false,
      tree,
      keyFiles,
      summary: {
        fileCount: files.length,
        dirCount,
        totalSizeBytes,
        estimatedZipBytes: Math.max(2048, Math.round(totalSizeBytes * 0.42)),
        projectType: norm.projectType,
        database: norm.projectType === 'mobile-app' ? null : norm.database,
        modules: norm.modules,
        starters: norm.starters,
        infraServices: norm.infraServices,
        includeApp: norm.includeApp
      },
      warnings,
      nextSteps: buildNextSteps(norm, meta),
      cliCommand: buildCliCommand(raw, meta),
      curlCommand: buildCurlCommand(raw, 'https://start.mugsun.com', meta)
    }
    return json(200, result, id)
  }

  if (path === '/api/v1/preview/file') {
    if (mode === 'preview-file-slow') await wait(800, signal)
    else await wait(80, signal)
    if (mode === 'preview-file-error') return problemResponse(500, 'GENERATION_FAILED', [], lang, id)
    if (mode === 'preview-file-429') return problemResponse(429, 'RATE_LIMITED', [], lang, id, { 'Retry-After': '2' })

    const body = readBodyJson<{ request?: GenerateRequest; path?: string }>(init)
    if (!body?.request) {
      return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'request', reason: 'required' }], lang, id)
    }
    if (!body.path || !isSafeRelativePath(body.path)) {
      return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'path', reason: 'invalidPath' }], lang, id)
    }
    const bad = validateServerRequest(body.request, meta, lang, id)
    if (bad) return bad

    const norm = normalizeRequest(body.request, lang, meta)
    const files = buildVirtualFiles(norm, meta, lang)
    const found = files.find((f) => f.path === body.path)
    if (!found) return problemResponse(404, 'FILE_NOT_FOUND', [], lang, id)
    if (found.binary || detectLanguage(found.path) === null) {
      return problemResponse(400, 'BINARY_FILE_NOT_PREVIEWABLE', [], lang, id)
    }

    let content = found.content
    let truncated = false
    const enc = new TextEncoder()
    let sizeBytes = enc.encode(content).byteLength
    if (mode === 'preview-file-truncated') {
      sizeBytes = MAX_PREVIEW_BYTES + 12_345
      truncated = true
    } else if (sizeBytes > MAX_PREVIEW_BYTES) {
      content = content.slice(0, MAX_PREVIEW_BYTES)
      truncated = true
    }

    const res: PreviewFileResult = {
      requestId: id,
      path: found.path,
      language: detectLanguage(found.path),
      content,
      truncated,
      sizeBytes
    }
    return json(200, res, id)
  }

const MOCK_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82
])
const MOCK_BIN_PLACEHOLDER = new Uint8Array([0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x01, 0x00, 0x00])

function virtualFilesToOverlayEntries(files: VirtualFile[]): OverlayFileEntry[] {
  const enc = new TextEncoder()
  return files.map((f) => {
    const bytes = f.binary
      ? f.path.toLowerCase().endsWith('.png')
        ? MOCK_PNG_BYTES
        : MOCK_BIN_PLACEHOLDER
      : enc.encode(f.content)
    const executable = f.path === 'mvnw' || f.path.endsWith('/mvnw') || f.path.endsWith('.sh')
    return {
      path: f.path,
      contentBase64: bytesToBase64(bytes),
      executable
    }
  })
}

function sortedStarterQuery(raw: GenerateRequest, meta: Metadata, rev: string): string {
  const params = requestToQueryParams(raw, meta)
  const sorted = new URLSearchParams()
  sorted.set('rev', rev)
  for (const key of [...new Set(params.keys())].sort()) {
    for (const val of params.getAll(key)) sorted.append(key, val)
  }
  return sorted.toString()
}

  if (path === '/api/v1/generate/overlay') {
    if (mode === 'gen-slow') await hang(signal)
    await wait(50, signal)
    if (mode === 'overlay-404') return problemResponse(404, 'NOT_FOUND', [], lang, id)
    const fault = checkGenerateFault(mode, lang, id)
    if (fault) return fault

    const raw = readBodyJson<GenerateRequest>(init)
    if (!raw) return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'body', reason: 'invalid' }], lang, id)
    const bad = validateServerRequest(raw, meta, lang, id)
    if (bad) return bad

    const norm = normalizeRequest(raw, lang, meta)
    const files = buildVirtualFiles(norm, meta, lang)
    const { totalSizeBytes } = toPreviewTree(files)
    const rev = mockRev(meta.catalogVersion)
    const overlayFiles = virtualFilesToOverlayEntries(files)

    const res: OverlayResponse = {
      requestId: id,
      filename: `${norm.baseDir}.zip`,
      rootDir: norm.baseDir,
      rev,
      fallbackDownloadUrl: `/starter.zip?${sortedStarterQuery(raw, meta, rev)}`,
      sizeBytes: Math.max(2048, Math.round(totalSizeBytes * 0.42)),
      fileCount: files.length,
      warnings: computeInstantWarnings(raw, meta),
      nextSteps: buildNextSteps(norm, meta),
      cliCommand: buildCliCommand(raw, meta),
      curlCommand: buildCurlCommand(raw, 'https://start.mugsun.com', meta),
      bundles: [],
      keepEntries: {},
      overlayFiles
    }
    return json(200, res, id, { 'Cache-Control': 'no-store', 'Server-Timing': 'overlay;dur=4' })
  }

  if (path === '/api/v1/generate/prepare') {
    if (mode === 'gen-slow') await hang(signal)
    await wait(60, signal)
    if (mode === 'prepare-404') return problemResponse(404, 'NOT_FOUND', [], lang, id)
    const fault = checkGenerateFault(mode, lang, id)
    if (fault) return fault

    const raw = readBodyJson<GenerateRequest>(init)
    if (!raw) return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'body', reason: 'invalid' }], lang, id)
    const bad = validateServerRequest(raw, meta, lang, id)
    if (bad) return bad

    const norm = normalizeRequest(raw, lang, meta)
    const files = buildVirtualFiles(norm, meta, lang)
    const { totalSizeBytes } = toPreviewTree(files)
    const rev = mockRev(meta.catalogVersion)

    const res: PrepareGenerateResult = {
      requestId: id,
      downloadUrl: `/starter.zip?${sortedStarterQuery(raw, meta, rev)}`,
      filename: `${norm.baseDir}.zip`,
      sizeBytes: Math.max(2048, Math.round(totalSizeBytes * 0.42)),
      fileCount: files.length,
      rev,
      warnings: computeInstantWarnings(raw, meta),
      nextSteps: buildNextSteps(norm, meta),
      cliCommand: buildCliCommand(raw, meta),
      curlCommand: buildCurlCommand(raw, 'https://start.mugsun.com', meta)
    }
    return json(200, res, id, { 'Cache-Control': 'no-store', 'Server-Timing': 'build;dur=8' })
  }

  if (path === '/starter.zip') {
    if (mode === 'gen-slow') await hang(signal)
    await wait(80, signal)
    const fault = checkGenerateFault(mode, lang, id)
    if (fault) return fault

    const ct = (headers.get('Content-Type') ?? '').toLowerCase()
    if (init?.method === 'POST' && !ct.includes('application/json') && !ct.includes('application/x-www-form-urlencoded')) {
      return problemResponse(415, 'UNSUPPORTED_MEDIA_TYPE', [], lang, id)
    }
    const raw = init?.body == null ? bindQuery(query, meta)
      : ct.includes('application/x-www-form-urlencoded') ? bindQuery(String(init.body), meta) : readBodyJson<GenerateRequest>(init)
    if (!raw) return problemResponse(400, 'INVALID_PARAMETER', [{ field: 'body', reason: 'invalid' }], lang, id)
    const bad = validateServerRequest(raw, meta, lang, id)
    if (bad) return bad

    const norm = normalizeRequest(raw, lang, meta)
    const files = buildVirtualFiles(norm, meta, lang)
    const zipBytes = spliceZip({
      rootDir: norm.baseDir,
      bundles: [],
      keepEntries: {},
      overlayFiles: virtualFilesToOverlayEntries(files)
    })
    return new Response(zipBytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(zipBytes.byteLength),
        'Content-Disposition': `attachment; filename="${norm.baseDir}.zip"; filename*=UTF-8''${encodeURIComponent(norm.baseDir)}.zip`,
        'X-Request-Id': id,
        'Cache-Control': 'no-store'
      }
    })
  }

  return problemResponse(404, 'NOT_FOUND', [], lang, id)
}
