import type { DatabaseMeta, FeatureSupport, GenerateRequest, L10n, Metadata } from '@/api/types'

export type ImpactAction = 'switch_pg' | 'remove_module' | 'keep_fallback'
export interface Impact {
  id: 'gis' | 'ai' | 'track' | 'flyway' | 'docker'
  status: FeatureSupport
  message: L10n
  actions: ImpactAction[]
}

// Legacy metadata has only the driver, image, initialization and Track flags.
export function capabilities(db: DatabaseMeta) {
  const extension = db.id === 'postgresql' ? 'native' : 'fallback'
  return {
    xinchuang: db.xinchuang ?? ['dameng', 'kingbase', 'opengauss'].includes(db.id),
    localDocker: db.localDocker ?? Boolean(db.dockerImage),
    flywayMode: db.flywayMode ?? (db.initScriptRequired ? 'manual' : db.id === 'dameng' ? 'plugin' : 'auto'),
    gis: db.featureSupport?.gis ?? extension,
    ai: db.featureSupport?.aiVector ?? extension,
    track: db.featureSupport?.track ?? (db.trackSupported ? 'native' : 'external_required')
  } as const
}

export function databaseImpacts(req: GenerateRequest, meta: Metadata): Impact[] {
  const type = meta.projectTypes.find((t) => t.id === req.projectType)
  const db = meta.databases.find((d) => d.id === req.database)
  if (!db || !type?.supportsDatabase) return []
  // Starter services only provision a runtime database container when mybatis is selected (test uses H2).
  if (type.supportsStarters && !req.starters?.includes('mybatis')) return []

  const cap = capabilities(db)
  const rows: Impact[] = []
  function add(id: Impact['id'], status: FeatureSupport, zh: string, en: string) {
    const actions: ImpactAction[] = []
    if (status !== 'native') {
      if (db?.id !== 'postgresql' && meta.databases.some((d) => d.id === 'postgresql')) actions.push('switch_pg')
      if (id === 'gis' || id === 'ai' || id === 'track') actions.push('remove_module')
      if (status === 'fallback') actions.push('keep_fallback')
    }
    rows.push({ id, status, message: { zh, en }, actions })
  }

  if (type.supportsModules) {
    for (const id of ['track', 'gis', 'ai'] as const) {
      if (!req.modules?.includes(id)) continue
      const state = cap[id]
      if (state === 'unsupported') {
        add(id, state, '所选数据库不支持此功能。', 'This database does not support this feature.')
      } else if (id === 'track') {
        if (state === 'native') add(id, state, '埋点可使用主库。', 'Track can use the primary database.')
        else add(id, state, '保留埋点代码，默认 MUGSUN_TRACK_ENABLED=false。启用前用 TRACK_JDBC_URL 连接独立 PostgreSQL 或 MySQL 库。',
          'Track code is retained with MUGSUN_TRACK_ENABLED=false. Set TRACK_JDBC_URL to a separate PostgreSQL or MySQL database before enabling it.')
      } else if (id === 'gis') {
        if (state === 'native') add(id, state, '可用 PostGIS 空间计算与 MVT 矢量瓦片。', 'PostGIS supports spatial queries and MVT vector tiles.')
        else add(id, state, '空间计算回退到 Java 应用层，无 PostGIS MVT 矢量瓦片。', 'Spatial processing falls back to Java. No PostGIS MVT vector tiles.')
      } else if (state === 'native') {
        add(id, state, 'AI 知识库可用 pgvector 向量检索。', 'AI knowledge search can use pgvector.')
      } else {
        add(id, state, 'AI 向量检索回退到关键词搜索，也可接入外部向量库。', 'AI vector retrieval falls back to keyword search or an external vector store.')
      }
    }

    if (cap.flywayMode === 'manual') {
      add('flyway', 'external_required', 'Flyway 默认关闭。首次运行前请用 scripts/init-db.sh 按版本顺序迁移。',
        'Flyway is disabled. Run scripts/init-db.sh to apply migrations in order before first launch.')
    } else if (cap.flywayMode === 'plugin') {
      add('flyway', 'native', '通过方言插件自动迁移。', 'Automatic migration via the dialect plugin.')
    } else {
      add('flyway', 'native', '自动执行数据库迁移。', 'Database migrations run automatically.')
    }
  }

  if (!cap.localDocker) add('docker', 'unsupported', '本地 Compose 不提供此数据库，请自行准备实例。', 'Local Compose does not include this database. Supply an instance.')
  else if (req.deliveryOptions?.dockerCompose === false) add('docker', 'native', '可用本地数据库容器，当前未启用 Compose。', 'A local database container is available. Compose is off.')
  else add('docker', 'native', '可通过 Compose 启动本地数据库。', 'Compose can start the database locally.')
  return rows
}
