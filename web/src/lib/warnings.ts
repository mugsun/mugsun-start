import type { GenerateRequest, Metadata, PreviewWarning } from '@/api'

/**
 * 基于 metadata 实时计算冲突与方言防呆提醒（对齐 docs/api-contract.md §3.4 全部 6 条规则）。
 * 表单切换瞬间生效，不等预览网络往返；服务端 preview.warnings[] 返回后按 code 合并去重。
 */
export function computeInstantWarnings(req: GenerateRequest, meta: Metadata | null): PreviewWarning[] {
  if (!meta) return []
  const out: PreviewWarning[] = []
  const typeMeta = meta.projectTypes.find((t) => t.id === req.projectType)
  if (!typeMeta) return []

  const db = typeMeta.supportsDatabase ? meta.databases.find((d) => d.id === req.database) : undefined
  const mods = typeMeta.supportsModules ? new Set(req.modules ?? []) : new Set<string>()
  const starters = typeMeta.supportsStarters ? new Set(req.starters ?? []) : new Set<string>()

  // 1. TRACK_UNSUPPORTED_DATABASE
  if (mods.has('track') && db && !db.trackSupported) {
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
  if (typeMeta.supportsModules && db?.initScriptRequired) {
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
  if (typeMeta.supportsModules && db && db.id !== 'postgresql' && (mods.has('gis') || mods.has('ai'))) {
    const picked = [mods.has('gis') ? 'GIS' : null, mods.has('ai') ? 'AI' : null].filter(Boolean).join(' / ')
    out.push({
      code: 'DIALECT_EXTENSION_FALLBACK',
      severity: 'info',
      field: 'database',
      message: {
        zh: `${db.name.zh} 不含 PostGIS / pgvector 扩展：${picked} 的空间计算将自动回落至 Java 应用层，AI 知识库检索回落至关键词或外置向量库。`,
        en: `${db.name.en} lacks PostGIS / pgvector extensions: ${picked} automatically falls back to Java-side spatial processing and keyword or external vector search.`
      }
    })
  }

  // 4. STARTER_DATABASE_TEST_H2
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

  return out
}

/** 合并前端实时提醒与后端预览返回的 warnings（按 code 去重，后端优先保留精确信息） */
export function mergeWarnings(instant: readonly PreviewWarning[], server: readonly PreviewWarning[] | undefined): PreviewWarning[] {
  const map = new Map<string, PreviewWarning>()
  for (const w of instant) map.set(w.code, w)
  for (const w of server ?? []) map.set(w.code, w)
  return [...map.values()]
}
