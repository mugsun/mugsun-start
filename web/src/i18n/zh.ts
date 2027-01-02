export default {
  header: {
    docs: '文档',
    lang: '语言',
    theme: { toDark: '切换到深色模式', toLight: '切换到浅色模式' },
    github: 'GitHub',
    menu: '菜单',
    mockTag: 'Mock',
    presetPrefix: '预设',
    nav: {
      guide: '指南',
      boot: '后端',
      pc: '管理后台',
      app: '移动端',
      create: '创建工程'
    }
  },
  guide: {
    guided: '智能向导', novice: '新手推荐', expert: '专家直配', sheet: '单页规格单', mode: '配置模式',
    steps: { goal: '业务目标', scale: '规模与团队', requirement: '信创与国密', database: '数据库', extras: '业务扩展' },
    questions: {
      goal: '你想构建什么？', scale: '业务规模和团队如何？', requirement: '有哪些国产化或合规要求？',
      database: '选用哪种数据库？', extras: '还需要哪些扩展？', service: '选择独立服务场景', mobile: '确认移动端配置'
    },
    goals: {
      admin: '完整管理后台', backend: '仅后端接口', webMobile: 'Web 与移动端',
      service: '独立服务', mobile: '仅移动应用', evaluate: '多服务微服务评估'
    },
    scales: { prototype: '原型体验', small: '中小业务', growth: '高并发成长', domains: '多团队按域独立发版、分库' },
    requirements: { none: '暂无要求', domestic: '需要国产数据库', sm4: '国密传输 SM4-GCM', audit: '需要合规验收提示' },
    scenes: { api: '轻量接口', persistence: '数据持久化', cache: '缓存与锁', events: '消息与事务', reporting: '数据报表', integration: '系统集成' },
    custom: '保留当前自选 Starter，选择场景将替换此组合。',
    noDb: '移动端使用已有 API，无需选择数据库。', noStorage: '当前 Starter 无需数据库。选择持久化场景后可查看容器支持。',
    auto: '帮我推荐', domestic: '国产', addApp: '附带移动端', why: '推荐理由', skills: '下载后显示 Mugsun Skills 引导',
    prev: '上一步', next: '下一步', review: '查看完整规格单', edit: '编辑', progress: '选型进度', result: '当前方案',
    impacts: '查看全部 {count} 项影响', collapse: '收起 {count} 项影响'
  },
  impact: {
    title: '数据库影响', switch: '换回 PostgreSQL', keep: '接受降级', kept: '已接受降级',
    feature: { gis: 'GIS', ai: 'AI 向量', track: '埋点', docker: '本地 Docker', flyway: 'Flyway' },
    status: { native: '原生支持', fallback: '兼容降级', external_required: '需另行配置', unsupported: '不支持' },
    remove: { gis: '关闭 GIS', ai: '关闭 AI', track: '关闭埋点' }
  },
  skills: {
    title: '使用 AI 继续开发？推荐安装 Mugsun Skills（可选）',
    install: '安装命令', first: '第一句提示词', skip: '暂时跳过',
    prompt: {
      fullstack: '请根据项目结构规划一个前后端联动的管理页面，跳过所有密钥和私有配置。先只给方案，不修改文件',
      backend: '请根据后端模块规划一个业务接口及测试，跳过所有密钥和私有配置。先只给方案，不修改文件',
      'starter-service': '请根据已选 Starter 规划一个独立服务接口及测试，跳过所有密钥和私有配置。先只给方案，不修改文件',
      'mobile-app': '请根据移动端目录规划一个跨端列表页面，跳过所有密钥和私有配置。先只给方案，不修改文件'
    }
  },
  masthead: {
    title: '创建 Mugsun 工程',
    stamp: 'v{catalog} · JDK {java} · Spring Boot {boot}',
    stampMobile: 'v{catalog} · mugsun-app {app}'
  },
  offline: '网络已断开，恢复后可继续生成与预览',
  sourcesNotReady: '服务端当前缺少 {sources} 源码快照，该形态暂时无法生成（独立业务服务仍可直接生成）。',
  presets: {
    'quickstart-pg': {
      title: '快速体验'
    },
    'enterprise-mysql': {
      title: 'MySQL 企业后台'
    },
    'xinchuang-dm': {
      title: '信创达梦'
    },
    'lightweight-api': {
      title: '轻量服务'
    }
  },
  type: {
    sectionTitle: '工程形态',
    plannedBadge: '微服务 · 规划中',
    plannedTitle: '微服务套件（mugsun-cloud）',
    plannedNote: 'mugsun-cloud 自治领域微服务架构（6 核心必选 + 4 可选服务、默认 8 物理分库、Transactional Outbox、Cell 单元化与 K8s 极简 Profile，零 src/boot/ 拷贝）插件脚手架正在规划中，待插件模板开放后将在生成器直接支持。',
    plannedCapabilitiesLabel: '规划能力：',
    copy: {
      fullstack: {
        title: '全栈平台',
        desc: '包含 mugsun-boot 后端与 mugsun-pc 管理台，按需裁剪业务模块与本地依赖。'
      },
      backend: {
        title: '单体后端',
        desc: '纯 mugsun-boot 模块化后端工程，适合已有前端或纯接口团队。'
      },
      'starter-service': {
        title: '独立服务',
        desc: '基于 mugsun-bom 从零构建轻量 Spring Boot 4 业务服务。'
      },
      'mobile-app': {
        title: '跨端移动',
        desc: 'uni-app x 蒸汽模式五端工程（App / 鸿蒙 / 小程序 / H5）。'
      }
    }
  },
  form: {
    sectionTitle: '工程坐标',
    projectNameLabel: '项目名称',
    projectNamePlaceholder: '例如 my-erp 或 shop-admin',
    slugFallbackHint: '英文标识沿用 {artifact}',
    customizedBadge: '已自定义',
    deliveryIncluded: '已含 {items}',
    deliveryNone: '未勾选构建与 CI 文件',
    advancedToggle: '展开高级坐标与构建',
    advancedCollapse: '收起高级坐标与构建',
    group: 'Group ID',
    artifact: 'Artifact ID',
    baseDir: '工程目录名',
    packageName: '基础包名',
    bizPackage: '业务扩展包名（可选）',
    bizPackagePlaceholder: '例如 com.acme.erp（留空沿用基础包名）',
    bizPackageHint: '保留框架结构不变，额外生成独立 biz 业务扩展模块并自动装配扫描。',
    version: '初始版本',
    description: '项目描述',
    restore: '恢复联动',
    deliveryTitle: '随工程生成的交付文件',
    delivery: {
      dockerCompose: {
        name: 'Docker Compose',
        desc: '一键启动本地数据库与 Redis 依赖'
      },
      dockerfile: {
        name: '多阶段 Dockerfile',
        desc: '基于 JDK 25 的生产构建镜像文件'
      },
      githubCi: {
        name: 'GitHub Actions CI',
        desc: '提交代码时自动运行编译与检查'
      }
    },
    err: {
      groupRequired: '请填写 Group ID。',
      group: 'Group ID 仅支持小写字母、数字、下划线和点，且各段须以小写字母开头，最长 100 字符。',
      artifactRequired: '请填写 Artifact ID。',
      artifact: 'Artifact ID 仅支持小写字母、数字和连字符，须以字母开头，最长 50 字符。',
      nameRequired: '请填写项目名称。',
      name: '项目名称最长 50 个字符。',
      baseDir: '目录名仅支持字母、数字、点、下划线和连字符，不能以点开头或含 ..，最长 64 字符。',
      packageRequired: '请填写基础包名。',
      packageName: '包名须由小写字母、数字和下划线组成的段以点连接，不能包含 Java 25 关键字或 true/false/null。',
      bizPackage: '业务扩展包名须合法且不含 Java 25 关键字或 true/false/null，最长 120 字符。',
      prohibitedRootPackage: 'JVM 禁止使用 java 作为根包。请更换包名的第一段，例如 com.example。',
      version: '版本号仅支持字母、数字、点、下划线和连字符，须以字母或数字开头，最长 50 字符。',
      description: '项目描述最长 200 个字符。',
      controlChars: '不能包含换行符或不可见控制字符。'
    }
  },
  db: {
    label: '数据库',
    metaSeven: '{n} 方言单基线',
    metaNeedsStarter: '勾选持久层后生效',
    dimNote: '未勾选持久层 Starter（如 MyBatis）时不写入数据源配置，勾选后立即生效。',
    moreToggle: '其余 {n} 种方言',
    moreCollapse: '收起其余方言',
    initHintLabel: '首次建表命令',
    names: {
      postgresql: 'PostgreSQL 16',
      mysql: 'MySQL 8.4',
      dameng: '达梦 DM8',
      opengauss: 'openGauss 6',
      kingbase: '人大金仓 9',
      oracle: 'Oracle 23c',
      sqlserver: 'SQL Server 2022'
    },
    shortDesc: {
      postgresql: '推荐 · 原生 GIS 与向量',
      mysql: '通用关系库 · 8.0+',
      dameng: '国产信创 · Flyway 就绪',
      opengauss: '国产信创 · gsql 初始化',
      kingbase: '国产信创 · ksql 初始化',
      oracle: '19c–23c · 自动 Flyway',
      sqlserver: '2022 · 自动 Flyway'
    }
  },
  modules: {
    sectionTitle: '扩展模块',
    selectedRatio: '{n} / {total}',
    builtInSummary: '基础包内置 RBAC、国密、流程与代码生成等 {n} 项能力',
    builtInDetail: '查看',
    builtInCollapse: '收起',
    docsAria: '{name} 文档（新窗口打开）',
    loadError: '元数据加载失败，请检查网络连接后重试。',
    retry: '重新加载',
    copy: {
      gis: {
        title: 'GIS 空间引擎',
        desc: '二三维图层、空间查询与 MVT 瓦片'
      },
      track: {
        title: '埋点与会话回放',
        desc: '事件采集、错误追踪与 Web Vitals'
      },
      ai: {
        title: 'AI 模型与知识库',
        desc: '多模型路由、pgvector 与问数编排'
      }
    },
    builtInTags: {
      ready: '开箱即用',
      external: '外部凭据',
      optional: '可选容器'
    },
    enabledContainers: '已勾选本地容器：{names}'
  },
  infra: {
    sectionTitle: '本地容器',
    metaPgRedis: '默认 PG + Redis',
    metaMysqlRedis: '默认 MySQL + Redis',
    metaExternalRedis: '外部库 + Redis',
    metaSelected: '已选 +{n} 容器',
    metaStarterAuto: '自动装配 {deps}',
    metaOptional: '按需勾选',
    composeDisabled: '已关闭 Docker Compose · 开启以编排本地容器',
    enableCompose: '开启',
    rowCopy: {
      minio: {
        name: 'RustFS 对象存储',
        desc: 'S3 / MinIO 兼容 · 自动建桶',
        port: ':9001'
      },
      powerjob: {
        name: 'PowerJob 定时任务',
        desc: '单机 H2 调度控制台',
        port: ':7700'
      },
      observability: {
        name: '可观测套件',
        desc: 'Prometheus · Tempo · Loki',
        port: 'Grafana'
      },
      mailpit: {
        name: 'Mailpit 邮件',
        desc: '拦截本地 SMTP 调试',
        port: ':8025'
      },
      nacos: {
        name: 'Nacos 3 注册中心',
        desc: '单机服务发现与配置中心',
        port: ':8849'
      }
    }
  },
  starters: {
    sectionTitle: 'Starters 依赖',
    selectedRatio: '已选 {n} / {total}',
    searchPlaceholder: '搜索 Starter 名称或 artifactId…',
    allCategories: '全部',
    resetDefault: '恢复推荐',
    clearAll: '清空',
    emptyHint: '未勾选任何 Starter 时，仅引入 mugsun-core-tool 与基础 spring-boot-starter。',
    noMatch: '没有匹配的 Starter，请换个关键词试试。',
    tagDbShort: '需库',
    tagDbTip: '需要数据库（测试期自动使用 H2 内存库）',
    tagRedisShort: '需 Redis',
    tagRedisTip: '需要 Redis（测试期自动内存 Mock）',
    tagNacosShort: '需 Nacos',
    tagNacosTip: '需要 Nacos（测试期自动离线模式）',
    tagTestShort: '仅测试',
    tagTestTip: '仅在 test scope 生效',
    catShort: {
      web: 'Web',
      data: '数据',
      cloud: '云原生',
      test: '测试'
    },
    titleShort: {
      web: 'Web 基座',
      i18n: '多语言国际化',
      xss: 'XSS 入站防护',
      excel: 'Excel 导入导出',
      holidays: '节假日与工作日历',
      mybatis: '持久层基座',
      datasource: '读写分离底座',
      cache: '多级缓存',
      lock: '分布式锁',
      mq: '消息队列门面',
      tx: '分布式事务',
      trace: 'W3C 链路追踪',
      observability: '可观测与门控',
      doc: 'OpenAPI 文档',
      http: '声明式 HTTP',
      cloud: '云原生微服务',
      test: '容器集成测试'
    },
    short: {
      web: 'WebMVC、Jackson 3 与鉴权',
      i18n: '按请求头自动翻译多语言消息',
      xss: 'Jsoup 表单与 JSON 入站净化',
      excel: 'FastExcel 流式读写与脱敏',
      holidays: '中国法定节假日与工作日推算',
      mybatis: 'MyBatis-Flex 持久层基座',
      datasource: '副本路由、写后粘滞与延迟熔断',
      cache: 'JetCache + Redis 多级缓存',
      lock: '分布式锁，无 Redis 降级单机',
      mq: '本地事件与 Redis Stream',
      tx: 'Outbox 消息表与 Seata 事务',
      trace: 'W3C traceparent 链路追踪',
      observability: 'Actuator 门控与日志打码',
      doc: 'SpringDoc 3 接口文档',
      http: '声明式 HttpClient 与超时重试',
      cloud: 'Nacos、Feign 与 Sentinel',
      test: 'Testcontainers 容器集成测试'
    }
  },
  app: {
    sectionTitle: '应用基础',
    complianceSectionTitle: '工程标识与上架合规',
    addonTitle: '附带移动端',
    addonDesc: 'mugsun-app · uni-app x 五端工程',
    appNameLabel: '应用名称',
    appNamePlaceholder: '例如 我的应用',
    adapterLabel: '后端适配',
    adapterShort: {
      'mugsun-boot': 'Mugsun 后端',
      rest: '通用 REST',
      mock: '离线模拟'
    },
    apiUrlLabel: '线上接口地址',
    apiUrlMockHint: '离线模拟模式下可暂不填写',
    addonAdvancedToggle: '小程序、鸿蒙与商店合规 ({n})',
    groupIdentity: '标识与目录',
    groupCompliance: '平台与商店合规（可选）',
    harmonyGuardHint: '至少三段反向域名（如 com.acme.shop），不能使用 com.example.*',
    err: {
      appNameRequired: '请填写应用名称。',
      appName: '应用名称最长 50 个字符。',
      appSlugRequired: '请填写工程标识（slug）。',
      appSlug: '工程标识须以小写字母开头，仅含小写字母、数字和连字符（2–50 字符）。',
      adapter: '请选择有效的后端适配器。',
      apiBaseUrl: '请填写 HTTP(S) 地址，使用合法主机名和可选的 1–65535 端口，不含凭据、查询串或片段。留空保留上游配置。',
      wxAppId: '微信小程序 AppID 须以 wx 开头并跟 16 位字母数字（如 wx1234567890abcdef）。',
      harmonyBundleName: '鸿蒙包名须为至少三段反向域名（如 com.acme.shop）。',
      harmonyForbiddenPrefix: '鸿蒙包名禁止以 com.example. 开头，请替换为自有域名。',
      dcloudAppId: 'DCloud AppID 须以 __UNI__ 开头并跟字母数字。',
      companyName: '运营主体名称最长 100 个字符。',
      icpNumber: 'ICP 备案号最长 64 个字符。',
      contactEmail: '请填写有效的联系邮箱地址。'
    }
  },
  inspector: {
    ariaLabel: '工程源码与启动检视',
    tabCode: '源码与目录',
    tabSteps: '启动步骤',
    tabCli: 'CLI 与分享',
    keyFilesTitle: '关键文件',
    treeTitle: '工程目录',
    copyFile: '复制此文件',
    closeEsc: 'ESC 关闭',
    diffLegendInfra: '左栏金线标示本次增编服务',
    diffLegendChanged: '左栏金线标示已更新 {n} 行',
    tagWired: '已编排',
    tagEnv: '环境',
    tagCompliance: '合规',
    shareTitle: '配置分享链接',
    shareHint: '复制当前配置的完整 URL，团队成员打开即可还原相同选项：',
    copyShareLink: '复制分享链接',
    cliDocsLink: 'CLI 与自托管文档'
  },
  dock: {
    filesCount: '{n} 文件',
    copyCli: '复制 CLI',
    inspect: '检视源码与步骤',
    inspectShort: '检视',
    downloadFull: '下载工程 ZIP',
    downloadShort: '下载 ZIP'
  },
  studio: {
    treeBtn: '工程目录',
    copyCmd: '复制',
    copied: '已复制',
    runTitle: '下载后 {n} 步在本地跑起来',
    copyAllSteps: '复制全部命令',
    copyStep: '复制命令',
    reqPrefix: '本机需准备：',
    readmeHint: '启动后的访问地址与初始账号指引见工程内 README.md，页面不展示密码。',
    searchFilesPlaceholder: '筛选文件路径…',
    selectFilePrompt: '请从左侧目录选择一个文本文件查看实时生成代码。',
    lines: '{n} 行',
    truncatedBanner: '该文件总大小为 {size}，超过 256 KiB 预览上限并已截断；下载 ZIP 查看完整文件。',
    binaryError: '该文件为二进制资源，不支持文本预览，请下载 ZIP 查看。',
    notFound: '未在当前配置中找到该文件，可能已被裁剪或更名。',
    loadError: '文件内容加载失败，请稍后重试。',
    binaryTag: '二进制',
    endpoints: {
      title: '本地服务入口',
      colService: '服务',
      colUrl: '本地地址',
      colNote: '说明',
      adminUi: '管理后台',
      adminUiNote: '前端开发服务（pnpm dev）',
      backendApi: '后端 API',
      backendApiNote: 'Spring Boot 接口与在线文档',
      starterApi: '业务服务',
      starterApiNote: '本地运行端口（按已选 Starter 装配）'
    }
  },
  warn: {
    trackDb: '{db} 暂不支持直接作埋点主库：若不单独配 PG/MySQL，建议先取消埋点。',
    actionRemoveTrack: '移除埋点',
    manualInit: '{db} 首次启动前需运行 ./scripts/init-db.sh 按版本号顺序导入基线与增量迁移 SQL。',
    actionViewInit: '查看建表命令',
    starterH2: '测试期自动加入 H2 内存库，离线 ./mvnw test 可直接通过。',
    starterRedis: '生产需 Redis，测试期已自动切换为内存 Mock。',
    starterCloud: '运行期对接 Nacos，测试期自动关闭发现与限流确保离线通过。',
    minioAdmin: '已编排 RustFS 对象存储（S3 / MinIO 兼容，自动建桶 mugsun）；默认保持本地磁盘，需在管理台「存储配置」启用。',
    powerjobInit: 'PowerJob 本地开发已开启延迟建连；首次请访问 :7700 或在管理台「任务服务」登记同名应用。',
    obsMemory: '可观测 5 件套约占 ~1.5 GB 内存，链路与日志即开即看；Prometheus 抓应用指标需按 prometheus.yml 配令牌。'
  },
  cooldown: {
    downloadIn: '下载 ZIP（{s} 秒）',
    retryIn: '重试（{s} 秒）',
    canRetry: '可以重试',
    ready: '请求过于频繁，现在可以重试'
  },
  preview: {
    requestId: '请求编号：{id}'
  },
  bar: {
    shared: '配置分享链接已复制',
    download: '下载工程 ZIP',
    generating: '正在准备下载…',
    cachingProgress: '首次缓存 {loaded} / {total} · {pct}%',
    cachingLoaded: '首次缓存 {loaded}',
    cachingCompactPct: '加载缓存 {pct}%',
    cachingCompactLoaded: '加载缓存 {loaded}',
    splicing: '正在本地秒拼…',
    downloadingProgress: '已下载 {loaded} / {total}',
    downloadingLoaded: '已下载 {loaded}',
    slow: '正在校验与准备下载，请稍候…',
    disabledLoading: '元数据加载中，加载完成后可生成',
    disabledMeta: '元数据加载失败，暂时无法生成',
    disabledSource: '所需上游源码快照未就绪，暂时无法生成',
    invalid: '有 {n} 项配置需要修正',
    rateLimited: '请求过于频繁，请在 {s} 秒后重试',
    rateLimitedNoWait: '请求过于频繁，请稍后重试',
    serverMessage: '{msg}（错误编号：{id}）',
    idSep: '',
    idPart: '（错误编号：{id}）',
    unknownModule: '包含不存在的模块，请刷新页面后重试（错误编号：{id}）',
    unknownStarter: '包含不存在的 Starter，请刷新页面后重试（错误编号：{id}）',
    unknownInfraService: '包含不存在的本地容器服务，请刷新页面后重试（错误编号：{id}）',
    optionNotApplicable: '部分选项不适用于当前工程形态，请检查后重试（错误编号：{id}）',
    invalidOther: '请求参数有误，请检查项目配置后重试（错误编号：{id}）',
    unsupported: '包含暂不支持的选项，请刷新页面后重试（错误编号：{id}）',
    templateUnavailable: '当前形态所需上游源码快照暂未就绪，请稍后重试（错误编号：{id}）',
    timeout: '请求超时，请稍后重试',
    failed: '生成失败，请稍后重试（错误编号：{id}）'
  },
  drawer: {
    title: '启动指南与命令行',
    downloadedBanner: '压缩包已开始下载，解压后按下面 {n} 步即可运行。',
    downloadedBannerDetail: '已开始下载 {file}（约 {size}），按下面 {n} 步即可运行。',
    downloadedBannerFile: '已开始下载 {file}，按下面 {n} 步即可运行。',
    splicedCachedBannerDetail: '本地秒拼完成，已保存 {file}（{size}），按下面 {n} 步即可运行。',
    splicedCachedBannerFile: '本地秒拼完成，已保存 {file}，按下面 {n} 步即可运行。',
    splicedFetchedBannerDetail: '已保存 {file}（{size}），基础包已缓存，下次换配置将本地秒出，按下面 {n} 步即可运行。',
    splicedFetchedBannerFile: '已保存 {file}，基础包已缓存，下次换配置将本地秒出，按下面 {n} 步即可运行。',
    tabCli: 'CLI 命令',
    tabCurl: 'cURL 下载',
    cliHint: '在终端一键生成并自动解压当前配置：',
    curlHint: '使用 curl 直接拉取当前配置的 ZIP 压缩包：',
    copy: '复制',
    copied: '已复制',
    warningsTitle: '配置注意事项',
    docs: '查看 Mugsun 官方文档'
  }
}
