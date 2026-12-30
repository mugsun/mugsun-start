import type { GenerateRequest, Metadata, PreviewNextSteps } from '@/api'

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
  const inferredDir = isMobileOnly ? req.appOptions?.appSlug?.trim() : req.artifactId?.trim()
  const targetDir = req.baseDir?.trim() || inferredDir || 'mugsun-demo'

  const args: string[] = ['npx', 'create-mugsun', shQuote(targetDir), '--type', shQuote(req.projectType)]

  // CLI 的位置参数只决定解压目录，ZIP 根目录由独立的 --base-dir 控制。
  if (req.baseDir?.trim() && targetDir !== inferredDir) args.push('--base-dir', shQuote(targetDir))
  if (!isMobileOnly) {
    if (req.groupId) args.push('--group-id', shQuote(req.groupId))
    if (req.artifactId) args.push('--artifact-id', shQuote(req.artifactId))
    if (req.name && req.name !== req.artifactId) args.push('--name', shQuote(req.name))
    if (req.version && req.version !== (meta?.defaults.version ?? '1.0.0-SNAPSHOT')) {
      args.push('--version-str', shQuote(req.version))
    }
  }
  if (req.description && req.description !== meta?.defaults.description.zh && req.description !== meta?.defaults.description.en) {
    args.push('--description', shQuote(req.description))
  }

  if (typeMeta ? typeMeta.supportsStarters : req.projectType === 'starter-service') {
    if (req.packageName) args.push('--package-name', shQuote(req.packageName))
    if (req.starters !== undefined) args.push('--starters', shQuote(req.starters.join(',')))
  }

  if (typeMeta ? typeMeta.supportsBizPackage : req.projectType === 'fullstack' || req.projectType === 'backend') {
    if (req.bizPackage) args.push('--biz-package', shQuote(req.bizPackage))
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
    if (a.apiBaseUrl) args.push('--app-api-url', shQuote(a.apiBaseUrl))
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
    if (req.version) q.set('version', req.version)
  }
  if (req.baseDir) q.set('baseDir', req.baseDir)
  if (req.description) q.set('description', req.description)

  if (typeMeta ? typeMeta.supportsStarters : req.projectType === 'starter-service') {
    if (req.packageName) q.set('packageName', req.packageName)
    if (req.starters !== undefined) q.set('starters', req.starters.join(','))
  }
  if (typeMeta ? typeMeta.supportsBizPackage : req.projectType === 'fullstack' || req.projectType === 'backend') {
    if (req.bizPackage) q.set('bizPackage', req.bizPackage)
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
    if (a.apiBaseUrl) q.set('apiBaseUrl', a.apiBaseUrl)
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
  const root =
    req.baseDir?.trim() ||
    (req.projectType === 'mobile-app' ? req.appOptions?.appSlug?.trim() : req.artifactId?.trim()) ||
    'mugsun-demo'
  const base = origin.replace(/\/$/, '')
  const qs = requestToQueryParams(req, meta).toString()
  return `curl -fSL -o ${shQuote(`${root}.zip`)} '${base}/starter.zip?${qs}'`
}

/** 生成本地兜底的启动指引（服务端 preview.nextSteps 优先） */
export function buildNextSteps(req: GenerateRequest, meta?: Metadata | null): PreviewNextSteps {
  const root =
    req.baseDir?.trim() ||
    (req.projectType === 'mobile-app' ? req.appOptions?.appSlug?.trim() : req.artifactId?.trim()) ||
    'mugsun-demo'
  const db = meta?.databases.find((d) => d.id === req.database)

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

  if (req.projectType === 'starter-service') {
    const compose = req.deliveryOptions?.dockerCompose !== false
    const st = new Set(req.starters ?? [])
    const needsComposeStack =
      compose &&
      (st.has('mybatis') || st.has('test') || st.has('cache') || st.has('lock') || st.has('mq') || Boolean(req.infraServices?.length))
    return {
      zh: [
        `unzip ${root}.zip && cd ${root}`,
        needsComposeStack ? './scripts/init-env.sh && docker compose up -d && ./mvnw test' : './mvnw test',
        needsComposeStack ? 'set -a && source .env && set +a && ./mvnw spring-boot:run' : './mvnw spring-boot:run'
      ],
      en: [
        `unzip ${root}.zip && cd ${root}`,
        needsComposeStack ? './scripts/init-env.sh && docker compose up -d && ./mvnw test' : './mvnw test',
        needsComposeStack ? 'set -a && source .env && set +a && ./mvnw spring-boot:run' : './mvnw spring-boot:run'
      ]
    }
  }

  const useCompose = req.deliveryOptions?.dockerCompose !== false
  if (req.projectType === 'backend') {
    const step2Zh = db?.initScriptRequired
      ? `按 README 使用 ${db.id === 'opengauss' ? 'gsql' : 'ksql'} 手工导入基线 SQL，并配置数据库连接`
      : useCompose
        ? './scripts/init-env.sh && docker compose up -d'
        : '配置 config/application-local.yml 数据库与 Redis 连接'
    const step2En = db?.initScriptRequired
      ? `Import the baseline SQL via ${db.id === 'opengauss' ? 'gsql' : 'ksql'} as documented in README and configure JDBC`
      : useCompose
        ? './scripts/init-env.sh && docker compose up -d'
        : 'Configure database and Redis connection in config/application-local.yml'
    const runCmd = useCompose
      ? 'set -a && source .env && set +a && ./mvnw -pl mugsun-boot-server -am spring-boot:run'
      : './mvnw -pl mugsun-boot-server -am spring-boot:run'
    return {
      zh: [`unzip ${root}.zip && cd ${root}`, step2Zh, runCmd],
      en: [`unzip ${root}.zip && cd ${root}`, step2En, runCmd]
    }
  }

  // fullstack
  const step2Zh = db?.initScriptRequired
    ? `按 README 使用 ${db.id === 'opengauss' ? 'gsql' : 'ksql'} 导入基线 SQL 后启动后端`
    : useCompose
      ? './scripts/init-env.sh && docker compose up -d'
      : '配置 backend/config/application-local.yml 数据库与 Redis 连接'
  const step2En = db?.initScriptRequired
    ? `Import baseline SQL via ${db.id === 'opengauss' ? 'gsql' : 'ksql'} per README, then launch backend`
    : useCompose
      ? './scripts/init-env.sh && docker compose up -d'
      : 'Configure backend/config/application-local.yml for database and Redis'
  const runPrefix = useCompose ? 'set -a && source .env && set +a && ' : ''

  return {
    zh: [
      `unzip ${root}.zip && cd ${root}`,
      step2Zh,
      req.includeApp
        ? `${runPrefix}cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run（另开终端 cd frontend && pnpm install && pnpm dev，移动端在 mobile/）`
        : `${runPrefix}cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run（另开终端 cd frontend && pnpm install && pnpm dev）`
    ],
    en: [
      `unzip ${root}.zip && cd ${root}`,
      step2En,
      req.includeApp
        ? `${runPrefix}cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run (and in frontend/: pnpm install && pnpm dev; mobile client in mobile/)`
        : `${runPrefix}cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run (and in frontend/: pnpm install && pnpm dev)`
    ]
  }
}
