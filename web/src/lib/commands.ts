import type { GenerateRequest, Metadata, PreviewNextSteps } from '@/api'
import { derivePackage, normalizeAppSlug } from './validate'

function requestRoot(req: GenerateRequest, meta?: Metadata | null) {
  const slug = req.appOptions?.appSlug ?? meta?.defaults.appOptions.appSlug ?? ''
  return req.baseDir || req.artifactId?.trim() ||
    (req.projectType === 'mobile-app' ? normalizeAppSlug(slug) : meta?.defaults.artifactId) || 'mugsun-demo'
}

function reproductionPackage(req: GenerateRequest, meta?: Metadata | null): string | undefined {
  const pkg = req.packageName?.trim()
  if (!pkg || req.projectType === 'mobile-app') return
  const group = req.groupId ?? meta?.defaults.groupId ?? ''
  const artifact = req.artifactId ?? meta?.defaults.artifactId ?? ''
  if (req.projectType === 'starter-service' || pkg !== derivePackage(group, artifact)) return pkg
}

/** 轻量 POSIX shell 参数转义 */
function shQuote(v: string): string {
  if (/^[A-Za-z0-9_./:@,+-]+$/.test(v)) return v
  return `'${v.replace(/'/g, `'\\''`)}'`
}

/**
 * 依据 docs/api-contract.md §9 参数映射表，生成可一键复现当前配置的 npx create-mugsun 命令。
 */
export function buildCliCommand(req: GenerateRequest, meta?: Metadata | null): string {
  const typeMeta = meta?.projectTypes.find((t) => t.id === req.projectType)
  const isMobileOnly = req.projectType === 'mobile-app'
  const inferredDir = isMobileOnly ? normalizeAppSlug(req.appOptions?.appSlug ?? '') : req.artifactId?.trim()
  const targetDir = requestRoot(req, meta)

  const args: string[] = ['npx', 'create-mugsun', shQuote(targetDir), '--type', shQuote(req.projectType)]

  // CLI 的位置参数只决定解压目录，ZIP 根目录由独立的 --base-dir 控制。
  if (req.baseDir?.trim() && targetDir !== inferredDir) args.push('--base-dir', shQuote(targetDir))
  if (!isMobileOnly) {
    if (req.groupId) args.push('--group-id', shQuote(req.groupId))
    if (req.artifactId) args.push('--artifact-id', shQuote(req.artifactId))
    if (req.name && req.name !== req.artifactId) args.push('--name', shQuote(req.name))
    const version = req.version?.trim()
    if (version && version !== meta?.defaults.version) {
      args.push('--version-str', shQuote(version))
    }
  }
  if (req.description && req.description !== meta?.defaults.description.zh && req.description !== meta?.defaults.description.en) {
    args.push('--description', shQuote(req.description))
  }

  const pkg = reproductionPackage(req, meta)
  if (pkg) args.push('--package-name', shQuote(pkg))
  if (typeMeta ? typeMeta.supportsStarters : req.projectType === 'starter-service') {
    if (req.starters !== undefined) args.push('--starters', shQuote(req.starters.join(',')))
  }

  if (typeMeta ? typeMeta.supportsBizPackage : req.projectType === 'fullstack' || req.projectType === 'backend') {
    if (req.bizPackage?.trim()) args.push('--biz-package', shQuote(req.bizPackage.trim()))
  }

  if (typeMeta ? typeMeta.supportsDatabase : !isMobileOnly) {
    if (req.database) args.push('--database', shQuote(req.database))
  }

  if ((typeMeta ? typeMeta.supportsModules : req.projectType === 'fullstack' || req.projectType === 'backend') && req.modules?.length) {
    args.push('--modules', shQuote(req.modules.join(',')))
  }

  const supportsInfra = typeMeta ? Boolean(typeMeta.supportsInfraServices) : !isMobileOnly
  if (supportsInfra && req.deliveryOptions?.dockerCompose !== false && req.infraServices?.length) {
    args.push('--infra', shQuote(req.infraServices.join(',')))
  }

  const hasApp = isMobileOnly || Boolean(req.includeApp)
  if (!isMobileOnly && req.includeApp) args.push('--include-app')
  if (hasApp && req.appOptions) {
    const a = req.appOptions
    if (a.appName) args.push('--app-name', shQuote(a.appName))
    if (a.appSlug) args.push('--app-slug', shQuote(a.appSlug))
    if (a.adapter) args.push('--app-adapter', shQuote(a.adapter))
    if (a.apiBaseUrl != null) args.push('--app-api-url', shQuote(a.apiBaseUrl))
    if (a.wxAppId) args.push('--wx-appid', shQuote(a.wxAppId))
    if (a.harmonyBundleName) args.push('--harmony-bundle', shQuote(a.harmonyBundleName))
    if (a.dcloudAppId) args.push('--dcloud-appid', shQuote(a.dcloudAppId))
    if (a.companyName) args.push('--company', shQuote(a.companyName))
    if (a.icpNumber) args.push('--icp', shQuote(a.icpNumber))
    if (a.contactEmail) args.push('--email', shQuote(a.contactEmail))
    if (a.cleanDemo) args.push('--clean-demo')
  }

  if (typeMeta ? typeMeta.supportsDeliveryOptions : !isMobileOnly) {
    if (req.deliveryOptions?.dockerCompose === false) args.push('--no-docker-compose')
    if (req.deliveryOptions?.dockerfile === false) args.push('--no-dockerfile')
    if (req.deliveryOptions?.githubCi === false) args.push('--no-github-ci')
  }

  args.push('--yes')
  return args.join(' ')
}

/** 将 GenerateRequest 转换为 GET /starter.zip 契约 Query 参数（docs/api-contract.md §3.2） */
export function requestToQueryParams(req: GenerateRequest, meta?: Metadata | null): URLSearchParams {
  const q = new URLSearchParams()
  const typeMeta = meta?.projectTypes.find((t) => t.id === req.projectType)
  const isMobileOnly = req.projectType === 'mobile-app'

  q.set('type', req.projectType)
  if (!isMobileOnly) {
    if (req.groupId) q.set('groupId', req.groupId)
    if (req.artifactId) q.set('artifactId', req.artifactId)
    if (req.name) q.set('name', req.name)
    const version = req.version?.trim()
    if (version && version !== meta?.defaults.version) q.set('version', version)
  }
  if (req.baseDir) q.set('baseDir', req.baseDir)
  if (req.description) q.set('description', req.description)

  const pkg = reproductionPackage(req, meta)
  if (pkg) q.set('packageName', pkg)
  if (typeMeta ? typeMeta.supportsStarters : req.projectType === 'starter-service') {
    if (req.starters !== undefined) q.set('starters', req.starters.join(','))
  }
  if (typeMeta ? typeMeta.supportsBizPackage : req.projectType === 'fullstack' || req.projectType === 'backend') {
    if (req.bizPackage?.trim()) q.set('bizPackage', req.bizPackage.trim())
  }
  if (typeMeta ? typeMeta.supportsDatabase : !isMobileOnly) {
    if (req.database) q.set('database', req.database)
  }
  if ((typeMeta ? typeMeta.supportsModules : req.projectType === 'fullstack' || req.projectType === 'backend') && req.modules?.length) {
    q.set('modules', req.modules.join(','))
  }

  const supportsInfra = typeMeta ? Boolean(typeMeta.supportsInfraServices) : !isMobileOnly
  if (supportsInfra && req.deliveryOptions?.dockerCompose !== false && req.infraServices?.length) {
    q.set('infraServices', req.infraServices.join(','))
  }

  const hasApp = isMobileOnly || Boolean(req.includeApp)
  if (!isMobileOnly && req.includeApp) q.set('includeApp', 'true')
  if (hasApp && req.appOptions) {
    const a = req.appOptions
    if (a.appName) q.set('appName', a.appName)
    if (a.appSlug) q.set('appSlug', a.appSlug)
    if (a.adapter) q.set('adapter', a.adapter)
    if (a.apiBaseUrl != null) q.set('apiBaseUrl', a.apiBaseUrl)
    if (a.wxAppId) q.set('wxAppId', a.wxAppId)
    if (a.harmonyBundleName) q.set('harmonyBundleName', a.harmonyBundleName)
    if (a.dcloudAppId) q.set('dcloudAppId', a.dcloudAppId)
    if (a.companyName) q.set('companyName', a.companyName)
    if (a.icpNumber) q.set('icpNumber', a.icpNumber)
    if (a.contactEmail) q.set('contactEmail', a.contactEmail)
    if (a.cleanDemo) q.set('cleanDemo', 'true')
  }

  if (typeMeta ? typeMeta.supportsDeliveryOptions : !isMobileOnly) {
    if (req.deliveryOptions?.dockerCompose === false) q.set('dockerCompose', 'false')
    if (req.deliveryOptions?.dockerfile === false) q.set('dockerfile', 'false')
    if (req.deliveryOptions?.githubCi === false) q.set('githubCi', 'false')
  }

  return q
}

/** 依据 docs/api-contract.md §6 生成一键 curl 下载命令 */
export function buildCurlCommand(req: GenerateRequest, origin = 'https://start.mugsun.com', meta?: Metadata | null): string {
  const root = requestRoot(req, meta)
  const base = origin.replace(/\/$/, '')
  // Keep the empty override visible even in clients that discard blank query values.
  if ((req.projectType === 'mobile-app' || req.includeApp) && req.appOptions?.apiBaseUrl === '') {
    return `curl -fSL -o ${shQuote(`${root}.zip`)} -H 'Content-Type: application/json' --data-raw ${shQuote(JSON.stringify(req, null, 2))} '${base}/starter.zip'`
  }
  const qs = requestToQueryParams(req, meta).toString()
  return `curl -fSL -o ${shQuote(`${root}.zip`)} '${base}/starter.zip?${qs}'`
}

// StarterAppGenerator.hasLocalInfraContainers and its separate app-only Compose target.
export function starterCapabilities(req: GenerateRequest, meta?: Metadata | null) {
  const starters = new Set(req.starters ?? meta?.defaults.starters)
  const db = req.database ?? meta?.defaults.database
  const compose = req.deliveryOptions?.dockerCompose ?? meta?.defaults.deliveryOptions.dockerCompose ?? true
  const dockerfile = req.deliveryOptions?.dockerfile ?? meta?.defaults.deliveryOptions.dockerfile ?? true
  const mybatis = starters.has('mybatis')
  const dbContainer = mybatis && (db === 'postgresql' || db === 'mysql')
  const redis = starters.has('cache') || starters.has('lock') || starters.has('mq')
  const nacos = (req.infraServices ?? meta?.defaults.infraServices ?? []).includes('nacos')
  const startInfra = compose && (dbContainer || redis || nacos)
  return { mybatis, dbContainer, redis, nacos, startInfra, hasCompose: startInfra || (compose && dockerfile) }
}

/** 生成本地兜底的启动指引（服务端 preview.nextSteps 优先） */
export function buildNextSteps(req: GenerateRequest, meta?: Metadata | null): PreviewNextSteps {
  const root = requestRoot(req, meta)
  const db = meta?.databases.find((d) => d.id === (req.database ?? meta.defaults.database))

  if (req.projectType === 'mobile-app') {
    return {
      zh: [
        `unzip ${root}.zip && cd ${root}`,
        'node scripts/doctor.mjs && npm run check:release',
        '使用 HBuilderX 4.x 打开项目目录并运行到目标端（App / 鸿蒙 / 小程序 / H5），或执行 npm test 验证预初始化配置'
      ],
      en: [
        `unzip ${root}.zip && cd ${root}`,
        'node scripts/doctor.mjs && npm run check:release',
        'Open the folder in HBuilderX 4.x to run on App / HarmonyOS / Mini Program / H5, or run npm test to verify config'
      ]
    }
  }

  const steps = [`unzip ${root}.zip && cd ${root}`]
  if (req.projectType === 'starter-service') {
    const { startInfra } = starterCapabilities(req, meta)
    if (startInfra) steps.push('./scripts/init-env.sh && docker compose up -d')
    steps.push('./mvnw -B test')
    steps.push((startInfra ? 'set -a && source .env && set +a && ' : '') + './mvnw spring-boot:run')
    return { zh: steps, en: [...steps] }
  }

  const useCompose = req.deliveryOptions?.dockerCompose ?? meta?.defaults.deliveryOptions.dockerCompose ?? true
  const fullstack = req.projectType === 'fullstack'
  const composite = fullstack || Boolean(req.includeApp)
  const backend = composite ? 'cd backend && ' : ''
  const env = useCompose ? 'set -a && source .env && set +a && ' : ''
  if (useCompose) steps.push('./scripts/init-env.sh && docker compose up -d')
  if (db?.initScriptRequired) {
    const init = composite ? '(cd backend && ./scripts/init-db.sh)' : './scripts/init-db.sh'
    steps.push(env + init)
  }
  steps.push(`${env}${backend}./mvnw -pl mugsun-boot-server -am spring-boot:run`)
  if (fullstack) steps.push('cd frontend && pnpm install && pnpm dev')
  return { zh: steps, en: [...steps] }
}
