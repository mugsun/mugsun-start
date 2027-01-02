import type { GenerateRequest, Metadata, PreviewWarning } from '@/api'

/**
 * 基于 metadata 实时计算冲突与方言/本地容器防呆提醒（对齐 docs/api-contract.md §3.4 全部 9 条规则）。
 * 表单切换瞬间生效，不等预览网络往返；服务端 preview.warnings[] 返回后按 code 合并去重。
 */
import { capabilities, databaseImpacts } from './capabilities'

export function computeInstantWarnings(req: GenerateRequest, meta: Metadata | null): PreviewWarning[] {
  if (!meta) return []
  const out: PreviewWarning[] = []
  const typeMeta = meta.projectTypes.find((t) => t.id === req.projectType)
  if (!typeMeta) return []

  const db = typeMeta.supportsDatabase ? meta.databases.find((d) => d.id === req.database) : undefined
  const mods = typeMeta.supportsModules ? new Set(req.modules ?? []) : new Set<string>()
  const starters = typeMeta.supportsStarters ? new Set(req.starters ?? []) : new Set<string>()
  const infra =
    typeMeta.supportsInfraServices && req.deliveryOptions?.dockerCompose !== false
      ? new Set(req.infraServices ?? [])
      : new Set<string>()

  // 1. TRACK_UNSUPPORTED_DATABASE
  if (mods.has('track') && db && capabilities(db).track !== 'native') {
    out.push({
      code: 'TRACK_UNSUPPORTED_DATABASE',
      severity: 'warning',
      field: 'modules',
      message: {
        zh: `当前所选方言 ${db.name.zh} 不原生支持埋点主库：生成配置将默认设置 MUGSUN_TRACK_ENABLED=false，并保留 Track 模块代码；如需启用，请通过 TRACK_JDBC_URL 独立指向 PostgreSQL 或 MySQL 实例。`,
        en: `${db.name.en} does not natively support the analytics database: MUGSUN_TRACK_ENABLED=false will be written by default while keeping Track code. Point TRACK_JDBC_URL to a dedicated PostgreSQL or MySQL instance to enable it.`
      }
    })
  }

  // 2. FLYWAY_MANUAL_INIT_REQUIRED
  if (typeMeta.supportsModules && db && capabilities(db).flywayMode === 'manual') {
    const hintZh = db.initCommandHint?.zh ? `（建议命令：${db.initCommandHint.zh}）` : ''
    const hintEn = db.initCommandHint?.en ? ` (Hint: ${db.initCommandHint.en})` : ''
    out.push({
      code: 'FLYWAY_MANUAL_INIT_REQUIRED',
      severity: 'warning',
      field: 'database',
      message: {
        zh: `${db.name.zh} 默认关闭自动 Flyway（spring.flyway.enabled=false），首次启动前需使用数据库 CLI 手工导入基线脚本${hintZh}。`,
        en: `Flyway auto-migration is disabled by default for ${db.name.en} (spring.flyway.enabled=false); initialize the schema via the database CLI before first launch${hintEn}.`
      }
    })
  }

  // 3. DIALECT_EXTENSION_FALLBACK
  for (const impact of databaseImpacts(req, meta)) {
    if (!db || (impact.id !== 'gis' && impact.id !== 'ai') || impact.status === 'native') continue
    const label = impact.id.toUpperCase()
    out.push({
      code: impact.id === 'gis' ? 'DIALECT_EXTENSION_FALLBACK' : 'AI_VECTOR_FALLBACK',
      severity: 'info',
      field: 'database',
      message: {
        zh: `${db.name.zh} · ${label} — ${impact.message.zh}`,
        en: `${db.name.en} · ${label} — ${impact.message.en}`
      }
    })
  }
  if (typeMeta.supportsStarters && (starters.has('mybatis') || starters.has('test'))) {
    out.push({
      code: 'STARTER_DATABASE_TEST_H2',
      severity: 'info',
      field: 'starters',
      message: {
        zh: '已选持久化或集成测试 Starter：生成器会自动加入测试期 H2 内存库与 application-test.yml，确保离线 mvn test 直接通过。',
        en: 'Persistence or test starter selected: the generator automatically adds test-scoped H2 and application-test.yml so offline mvn test passes out of the box.'
      }
    })
  }

  // 5. STARTER_REDIS_DEV_FALLBACK
  if (typeMeta.supportsStarters && starters.has('cache')) {
    out.push({
      code: 'STARTER_REDIS_DEV_FALLBACK',
      severity: 'info',
      field: 'starters',
      message: {
        zh: '已选多级缓存 Starter：生产环境需要 Redis；测试配置自动开启 @ActiveProfiles("test") 与内存 mock 降级，无需本地 Redis 即可通过单测。',
        en: 'Cache starter selected: Redis is required in production; generated tests enable @ActiveProfiles("test") with in-memory mock fallback.'
      }
    })
  }

  // 6. STARTER_CLOUD_OFFLINE_TEST
  if (typeMeta.supportsStarters && starters.has('cloud')) {
    out.push({
      code: 'STARTER_CLOUD_OFFLINE_TEST',
      severity: 'info',
      field: 'starters',
      message: {
        zh: '已选云原生微服务 Starter：运行期对接 Nacos 注册中心；测试配置自动关闭 Nacos 发现与 Sentinel，确保离线 mvn test 稳定通过。',
        en: 'Cloud starter selected: connects to Nacos at runtime; test profile disables Nacos discovery and Sentinel for reliable offline mvn test.'
      }
    })
  }

  // 7. MINIO_ADMIN_ENABLE_REQUIRED
  if (infra.has('minio')) {
    out.push({
      code: 'MINIO_ADMIN_ENABLE_REQUIRED',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: '已编排 RustFS 对象存储（S3 / MinIO 兼容，API :9000 / 控制台 :9001/rustfs/console/index.html）：自动建桶 mugsun 并预配本地开发 SSRF 白名单，默认仍保持本地磁盘，可在管理台「存储配置」新增并启用。',
        en: 'RustFS (S3 / MinIO-compatible on :9000, console :9001/rustfs/console/index.html) auto-creates bucket mugsun and whitelists local dev probe hosts; local disk stays default until enabled in Admin Storage Settings.'
      }
    })
  }

  // 8. POWERJOB_APP_INIT_REQUIRED
  if (infra.has('powerjob')) {
    out.push({
      code: 'POWERJOB_APP_INIT_REQUIRED',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: '已勾选 PowerJob：本地开发已自动开启延迟建连（防止启动阻塞），首次运行请访问 http://127.0.0.1:7700 或在管理台「任务服务」登记同名应用。',
        en: 'PowerJob enabled: lazy connect is configured for local dev so startup never blocks; register the matching app name at http://127.0.0.1:7700 or Admin Job Servers.'
      }
    })
  }

  // 9. OBSERVABILITY_MEMORY_NOTICE
  if (infra.has('observability')) {
    out.push({
      code: 'OBSERVABILITY_MEMORY_NOTICE',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: '已勾选全栈可观测套件（约占 ~1.5 GB 内存）：链路与日志即开即看；Prometheus 抓取 /actuator/prometheus 指标需按 prometheus.yml 配置令牌。',
        en: 'Observability stack (~1.5 GB RAM): traces and logs work immediately; Prometheus scraping /actuator/prometheus requires a bearer token per prometheus.yml.'
      }
    })
  }

  return out
}

/** 合并前端实时提醒与后端预览返回的 warnings（按 code 去重，后端优先保留精确信息） */
export function mergeWarnings(instant: readonly PreviewWarning[], server: readonly PreviewWarning[] | undefined): PreviewWarning[] {
  const map = new Map<string, PreviewWarning>()
  for (const w of instant) map.set(w.code, w)
  for (const w of server ?? []) {
    // Older servers combine GIS and AI into one notice, even when only one was selected.
    if (w.code === 'DIALECT_EXTENSION_FALLBACK' && (map.has(w.code) || map.has('AI_VECTOR_FALLBACK'))) continue
    map.set(w.code, w)
  }
  return [...map.values()]
}
