export default {
  header: {
    docs: '文档',
    lang: '语言',
    theme: { toDark: '切换到深色模式', toLight: '切换到浅色模式' },
    github: 'GitHub 仓库',
    menu: '菜单',
    mockTag: 'Mock',
    presetPrefix: '预设',
    presetTrigger: '预设：{name}',
    presetCustom: '自定义配置',
    share: '分享',
    downloadBtn: '下载工程 ZIP'
  },
  offline: '网络已断开，恢复后可继续生成与预览',
  sourcesNotReady: '服务端当前缺少 {sources} 源码快照，该形态暂时无法生成（独立业务服务仍可直接生成）。',
  footerBaseline: 'Mugsun {core} · Spring Boot {boot} · JDK {java}',
  footerMobileBaseline: 'mugsun-app {app} · uni-app x 蒸汽模式',
  presets: {
    recommended: '推荐',
    'quickstart-pg': {
      title: '快速体验 PG',
      desc: '全栈平台 · PostgreSQL 16'
    },
    'enterprise-mysql': {
      title: 'MySQL 企业后台',
      desc: '全栈平台 · MySQL 8.4'
    },
    'xinchuang-dm': {
      title: '信创达梦全栈',
      desc: '全栈平台 · 达梦 DM8'
    },
    'lightweight-api': {
      title: '轻量接口服务',
      desc: '独立服务 · 核心 Starters'
    }
  },
  type: {
    sectionTitle: '工程形态',
    plannedBadge: '微服务套件 · 规划中',
    plannedTitle: '微服务套件（mugsun-cloud）',
    plannedNote: '微服务业务插件与网关/Nacos 编排脚手架正在规划中，待插件构件开放后将在生成器直接支持。',
    plannedCapabilitiesLabel: '规划能力：',
    copy: {
      fullstack: {
        title: '全栈平台',
        desc: 'mugsun-boot + mugsun-pc 完整前后端工程，按需裁剪扩展模块'
      },
      backend: {
        title: '单体后端',
        desc: '纯 mugsun-boot 模块化后端工程，适合已有前端或纯接口团队'
      },
      'starter-service': {
        title: '独立服务',
        desc: '基于 mugsun-bom 从零构建轻量 Spring Boot 4 业务服务'
      },
      'mobile-app': {
        title: '跨端移动',
        desc: 'uni-app x 蒸汽模式五端工程（App / 鸿蒙 / 小程序 / H5）'
      }
    }
  },
  form: {
    sectionTitle: '项目坐标',
    projectNameLabel: '项目名称',
    projectNamePlaceholder: '例如 my-erp 或 shop-admin',
    slugFallbackHint: '英文标识沿用 {artifact}',
    customizedBadge: '已自定义',
    advancedToggle: '高级坐标与交付配置',
    group: 'Group ID',
    artifact: 'Artifact ID',
    baseDir: '工程目录名',
    packageName: '基础包名',
    bizPackage: '业务扩展包名（可选）',
    bizPackagePlaceholder: '例如 com.acme.erp（留空则不生成）',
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
        desc: '基于 JDK 21 的生产构建镜像文件'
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
      packageName: '包名须由小写字母、数字和下划线组成的段以点连接，不能包含 Java 21 关键字或 true/false/null。',
      bizPackage: '业务扩展包名须合法且不含 Java 21 关键字或 true/false/null，最长 120 字符。',
      version: '版本号仅支持字母、数字、点、下划线和连字符，须以字母或数字开头，最长 50 字符。',
      description: '项目描述最长 200 个字符。',
      controlChars: '不能包含换行符或不可见控制字符。'
    }
  },
  db: {
    label: '数据库方言',
    metaSeven: '{n} 方言单基线',
    metaNeedsStarter: '未选持久层',
    dimNote: '未勾选持久层 Starter（如 MyBatis）时不写入数据源配置，勾选后立即生效。',
    moreToggle: '更多 ({n})',
    moreCollapse: '收起',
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
      postgresql: '推荐 · 全特性',
      mysql: '通用 8.0+',
      dameng: '国产信创',
      opengauss: '信创 · gsql 建表',
      kingbase: '信创 · ksql 建表',
      oracle: '19c–23c 自动迁移',
      sqlserver: '2022 自动迁移'
    }
  },
  modules: {
    sectionTitle: '扩展模块与移动端',
    selectedRatio: '{n} / {total} 已启',
    builtInSummary: '已内置 {n} 项核心能力（{names}…）',
    builtInDetail: '详情',
    builtInCollapse: '收起',
    docs: '文档',
    docsAria: '{name}文档（在新窗口打开）',
    loadError: '元数据加载失败，请检查网络或后端服务后重试。',
    retry: '重试',
    copy: {
      gis: {
        title: 'GIS 空间引擎',
        desc: '二三维图层、空间查询与 MVT 瓦片'
      },
      track: {
        title: '埋点分析与会话回放',
        desc: '事件采集、错误追踪与 Web Vitals'
      },
      ai: {
        title: 'AI 模型网关与知识库',
        desc: '多模型接入、pgvector 与问数编排'
      }
    },
    alwaysOnShort: {
      'core-rbac': 'RBAC',
      'core-security': '国密',
      'core-workflow': '流程',
      'core-lowcode': '低代码',
      'core-open': '开放平台',
      'core-ops': '文件调度'
    },
    builtInTags: {
      ready: '开箱即用',
      external: '内置适配 · 需外部凭据',
      optional: '内置适配 · 可选本地容器'
    },
    enabledContainers: '已勾选本地容器：{names}'
  },
  infra: {
    sectionTitle: '本地容器服务',
    metaPgRedis: '默认含 PG + Redis',
    metaMysqlRedis: '默认含 MySQL + Redis',
    metaExternalRedis: '外部库 + Redis',
    metaSelected: '已选 +{n} 容器',
    metaStarterAuto: '自动装配 {deps}',
    metaOptional: '按需勾选',
    composeDisabled: '已关闭 Docker Compose · 开启以编排本地容器',
    enableCompose: '开启',
    pillShort: {
      minio: '对象存储',
      powerjob: '定时任务',
      observability: '可观测套件',
      mailpit: '邮件调试',
      nacos: '注册配置中心'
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
      web: 'Web 与安全',
      data: '数据与事务',
      cloud: '云原生观测',
      test: '集成测试'
    },
    titleShort: {
      web: 'Web 基座',
      i18n: '多语言国际化',
      xss: 'XSS 入站防护',
      excel: 'Excel 导入导出',
      holidays: '节假日与工作日历',
      mybatis: '持久层基座',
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
    sectionTitle: '移动应用基础配置',
    addonTitle: '附带 mugsun-app 移动端',
    addonDesc: 'uni-app x 五端工程与合规预配置',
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
    advancedToggle: '工程标识与上架合规 ({n})',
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
      apiBaseUrl: '请填写合法的 http:// 或 https:// 接口地址（不含空格与内嵌凭据）。',
      wxAppId: '微信小程序 AppID 须以 wx 开头并跟 16 位字母数字（如 wx1234567890abcdef）。',
      harmonyBundleName: '鸿蒙包名须为至少三段反向域名（如 com.acme.shop）。',
      harmonyForbiddenPrefix: '鸿蒙包名禁止以 com.example. 开头，请替换为自有域名。',
      dcloudAppId: 'DCloud AppID 须以 __UNI__ 开头并跟字母数字。',
      companyName: '运营主体名称最长 100 个字符。',
      icpNumber: 'ICP 备案号最长 64 个字符。',
      contactEmail: '请填写有效的联系邮箱地址。'
    }
  },
  studio: {
    tabSteps: '启动步骤',
    treeBtn: '目录树',
    treeBtnCount: '目录树 ({n})',
    copyCode: '复制源码',
    copyCmd: '复制',
    copied: '已复制',
    cliTab: 'CLI',
    curlTab: 'cURL',
    syncing: '正在同步实时产物…',
    synced: '实时产物已同步：{summary}',
    calculating: '计算文件清单…',
    filesSize: '{n} 个文件 · 约 {size}',
    runTitle: '下载后 {n} 步在本地跑起来',
    copyAllSteps: '复制全部命令',
    copyStep: '复制命令',
    reqPrefix: '本机需准备：',
    readmeHint: '启动后的访问地址与初始账号指引见工程内 README.md，页面不展示密码。',
    diffBadge: '已更新 {n} 行',
    searchFilesPlaceholder: '筛选文件路径…',
    selectFilePrompt: '请从目录树或上方标签选择一个文本文件查看实时生成代码。',
    lines: '{n} 行',
    truncatedBanner: '该文件总大小为 {size}，超过 256 KiB 预览上限并已截断；下载 ZIP 查看完整文件。',
    binaryError: '该文件为二进制资源，不支持文本预览，请下载 ZIP 查看。',
    notFound: '未在当前配置中找到该文件，可能已被裁剪或更名。',
    loadError: '文件内容加载失败，请稍后重试。',
    binaryTag: '二进制',
    mobileTabConfig: '配置',
    mobileTabPreview: '预览与启动',
    closeTree: '收起目录树',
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
    regionLabel: '配置提醒',
    trackDb: '{db} 暂不支持直接作埋点主库：若不单独配 PG/MySQL，建议先取消埋点。',
    actionRemoveTrack: '先取消埋点',
    manualInit: '{db} 首次启动前需使用命令行手工导入基线 SQL（详见启动步骤）。',
    actionViewInit: '查看建表命令',
    fallbackInfo: '{db} 不含 PostGIS/pgvector，已选的 {mods} 将自动使用应用层兼容模式。',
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
    stale: '预览刷新失败，当前显示上一次结果。',
    invalid: '部分配置有误，修正后自动更新实时产物。',
    unsupported: '包含暂不支持的选项，请刷新页面后重试。',
    templateUnavailable: '当前所选形态依赖的上游源码快照暂未就绪。',
    error: '预览加载失败，请稍后重试。',
    requestId: '请求编号：{id}'
  },
  bar: {
    share: '分享',
    shared: '配置分享链接已复制',
    download: '下载 ZIP',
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
