export default {
  header: {
    docs: '文档',
    lang: '语言',
    theme: { toDark: '切换到深色模式', toLight: '切换到浅色模式' },
    github: 'GitHub 仓库',
    menu: '菜单',
    darkLabel: '深色模式',
    mockTag: 'Mock'
  },
  title: '创建你的 Mugsun 项目',
  subtitle: '选好模板，下载解压，几条命令即可在本地跑起来。',
  offline: '网络已断开，恢复后可继续生成与预览',
  sourcesNotReady: '服务端当前缺少 {sources} 源码快照，该形态暂时无法生成（轻量接口服务仍可直接生成）。',
  footerBaseline: 'Mugsun {core} · Spring Boot {boot} · JDK {java}',
  presets: {
    label: '快速起步',
    recommended: '推荐',
    'quickstart-pg': {
      title: '快速本地体验',
      desc: '前后端全栈 · PostgreSQL'
    },
    'enterprise-mysql': {
      title: 'MySQL 企业后台',
      desc: '前后端全栈 · MySQL 8'
    },
    'xinchuang-dm': {
      title: '国产信创全栈',
      desc: '前后端全栈 · 达梦 DM8'
    },
    'lightweight-api': {
      title: '轻量接口服务',
      desc: '仅后端 · 核心 Starter'
    }
  },
  step: {
    s1: '你想建什么项目？',
    s2: '取个名字，选好数据库',
    s2Mobile: '填写应用基础信息',
    s3: '按需扩展功能',
    s3Hint: '全部可选，不勾也能直接运行',
    s3Starters: '选择需要的 Starter',
    s3Mobile: '标识与上架配置'
  },
  type: {
    title: '你想建什么项目？',
    plannedStrip: '微服务套件（mugsun-cloud）规划中',
    plannedToggle: '了解计划',
    plannedCollapse: '收起计划',
    plannedCapabilities: '规划能力',
    copy: {
      fullstack: {
        title: '全栈后台系统',
        desc: '含管理端页面与 Java 后端，下载即可运行完整后台'
      },
      backend: {
        title: '纯后端系统',
        desc: '仅生成业务后端工程，适合已有前端或纯接口团队'
      },
      'starter-service': {
        title: '轻量接口服务',
        desc: '从零创建轻巧 Spring Boot 4 服务，按需勾选组件'
      },
      'mobile-app': {
        title: '跨端移动应用',
        desc: '一套代码发布 App、鸿蒙、小程序与 H5'
      }
    }
  },
  info: {
    title: '项目配置',
    meta: '项目身份与坐标',
    database: '数据库',
    delivery: '随工程生成的交付文件',
    mobileDir: '工程目录与说明'
  },
  form: {
    projectNameLabel: '项目名称',
    projectNamePlaceholder: '例如 my-erp 或 shop-admin',
    autoSummary: '目录 {dir} · 坐标 {group}:{artifact}',
    autoSummaryStarter: '目录 {dir} · 包名 {pkg}',
    autoSummaryDeliveryAll: '含 Docker & CI',
    autoSummaryDeliveryNone: '未勾选 Docker/CI',
    slugFallbackHint: '英文标识沿用 {artifact}',
    customizedBadge: '已自定义',
    expandAdvanced: '自定义坐标与高级配置',
    collapseAdvanced: '收起高级配置',
    group: 'Group ID',
    artifact: 'Artifact ID',
    name: '项目名称',
    baseDir: '工程目录名',
    packageName: '基础包名',
    bizPackage: '业务扩展包名（可选）',
    bizPackagePlaceholder: '例如 com.acme.erp（留空则不生成）',
    bizPackageHint: '保留框架结构不变，额外生成独立 biz 业务扩展模块并自动装配扫描。',
    version: '初始版本',
    description: '项目描述',
    restore: '恢复联动',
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
    label: '数据库',
    recommended: '推荐',
    moreToggle: '国产信创与更多数据库（{n}）',
    moreCollapse: '收起更多数据库',
    initHintLabel: '首次建表命令',
    names: {
      postgresql: 'PostgreSQL 16',
      mysql: 'MySQL 8.4',
      dameng: '达梦 DM8',
      opengauss: 'openGauss 6',
      kingbase: '人大金仓 KingbaseES 9',
      oracle: 'Oracle 23c',
      sqlserver: 'SQL Server 2022'
    },
    desc: {
      postgresql: '开箱即跑，原生支持 GIS 地图与 AI 知识库',
      mysql: '最常见关系型数据库，支持 Docker 一键启动',
      dameng: '国产信创首选，支持自动建表',
      opengauss: '国产信创，首次需命令行建表',
      kingbase: '国产信创（PG 模式），首次需命令行建表',
      oracle: 'Oracle 19c–23c，支持自动建表',
      sqlserver: 'SQL Server 2022，支持自动建表'
    }
  },
  modules: {
    title: '按需扩展功能',
    alwaysOnPrefix: '已默认自带：',
    alwaysOnDetails: '查看详情',
    alwaysOnCollapse: '收起详情',
    docs: '文档',
    docsAria: '{name}文档（在新窗口打开）',
    loadError: '元数据加载失败，请检查网络或后端服务后重试。',
    retry: '重试',
    copy: {
      gis: {
        title: 'GIS 地图',
        desc: '地图图层管理、空间范围查询与矢量瓦片'
      },
      track: {
        title: '行为埋点',
        desc: '网站访问统计、前端报错追踪与操作回放'
      },
      ai: {
        title: 'AI 助手',
        desc: '大模型接入、知识库检索与自然语言问数'
      }
    },
    alwaysOnShort: {
      'core-rbac': '账号权限',
      'core-security': '国密安全',
      'core-workflow': '审批流',
      'core-lowcode': '代码生成',
      'core-open': '开放平台',
      'core-ops': '文件存储'
    }
  },
  starters: {
    title: '选择需要的 Starter',
    subtitle: '基于 mugsun-bom {version}',
    selectedCount: '已选 {n} 项',
    resetDefault: '恢复推荐',
    clearAll: '清空',
    tagDbShort: '需库',
    tagDbTip: '需要数据库（测试期自动使用 H2 内存库）',
    tagRedisShort: '需 Redis',
    tagRedisTip: '需要 Redis（测试期自动内存 Mock）',
    tagNacosShort: '需 Nacos',
    tagNacosTip: '需要 Nacos（测试期自动离线模式）',
    tagTestShort: '仅测试',
    tagTestTip: '仅在 test scope 生效',
    emptyHint: '不勾选任何 Starter 时，仅引入 mugsun-core-tool 与基础 spring-boot-starter。'
  },
  app: {
    addonTitle: '附带移动端（mugsun-app）',
    addonDesc: '同步生成多端移动工程（App / 鸿蒙 / 小程序 / H5），自动对接后端',
    sectionMain: '填写应用基础信息',
    appNameLabel: '应用名称',
    appNamePlaceholder: '例如 我的应用',
    appAutoSummary: '标识 {slug} · 目录 {dir}',
    adapterLabel: '后端对接方式',
    adapterShort: {
      'mugsun-boot': '对接 Mugsun 后端',
      rest: '通用 REST 接口',
      mock: '离线模拟数据'
    },
    apiUrlLabel: '线上接口地址',
    apiUrlMockHint: '离线演示模式下可暂不填写',
    expandMobileAdvanced: '工程标识、小程序 / 鸿蒙与商店合规配置',
    collapseMobileAdvanced: '收起标识与上架配置',
    expandAddonAdvanced: '展开小程序、鸿蒙与商店合规配置',
    collapseAddonAdvanced: '收起商店合规配置',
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
  panel: {
    filesSize: '{n} 个文件 · 约 {size}',
    calculating: '计算文件清单…',
    downloadBtn: '下载项目压缩包（.zip）',
    exploreBtn: '预览源码',
    shareBtn: '分享配置',
    cliBtn: 'CLI / 指南',
    runTitle: '下载后 {n} 步跑起来',
    copyAll: '复制全部',
    copyStep: '复制命令',
    reqPrefix: '本机需准备：',
    readmeHint: '访问地址与初始账号见项目 README.md，页面不展示密码。',
    keyFilesTitle: '查看关键文件',
    viewAllFiles: '全部 {n} 个文件 →',
    viewFilesFallback: '浏览源码 →',
    summaryWithApp: '+移动端',
    summaryStarters: '{n} 个 Starter'
  },
  warn: {
    regionLabel: '配置提醒',
    trackDb: '{db} 暂不支持直接作埋点库：如果不打算单独配 PG/MySQL，建议先取消「行为埋点」。',
    actionRemoveTrack: '先取消埋点',
    manualInit: '{db} 首次运行前需先在命令行执行一次建表脚本（已写入 README）。',
    actionViewInit: '查看建表命令',
    fallbackInfo: '{db} 不含 PostGIS/pgvector，已选的 {mods} 将自动使用应用层兼容模式，不影响启动。',
    starterH2: '测试期自动使用 H2 内存库，离线 ./mvnw test 可直接通过。',
    starterRedis: '生产需 Redis，测试期已自动切换为内存 Mock。',
    starterCloud: '运行期对接 Nacos，测试期已自动关闭发现与限流确保离线通过。'
  },
  cooldown: {
    downloadIn: '下载 ZIP（{s} 秒）',
    retryIn: '重试（{s} 秒）',
    canRetry: '可以重试',
    ready: '请求过于频繁，现在可以重试'
  },
  preview: {
    title: '工程目录预览',
    files: '{n} 个文件 · 约 {size}',
    empty: '暂无可预览的文件',
    updated: '目录已更新，共 {n} 个文件',
    truncated: '文件较多，部分目录已折叠显示条目数。',
    stale: '预览刷新失败，当前显示上一次结果。',
    invalid: '部分配置有误，修正后自动更新预览。',
    unsupported: '包含暂不支持的选项，请刷新页面后重试。',
    templateUnavailable: '当前所选形态依赖的上游源码快照暂未就绪。',
    error: '预览加载失败，请稍后重试。',
    requestId: '请求编号：{id}',
    binaryTag: '二进制',
    keyTag: '关键'
  },
  explore: {
    title: '预览生成源码',
    searchPlaceholder: '筛选文件路径…',
    treeTab: '目录树',
    codeTab: '文件内容',
    selectPrompt: '请从左侧目录树或上方快捷文件选择一个文本文件查看生成内容。',
    copyCode: '复制代码',
    copied: '代码已复制',
    truncatedBanner: '该文件总大小为 {size}，已超过 256 KiB 单文件预览上限并截断显示；下载 ZIP 可查看完整文件。',
    binaryError: '该文件为二进制资源，不支持文本预览，请下载 ZIP 查看。',
    notFound: '未在当前配置中找到该文件，可能已被裁剪或更名。',
    loadError: '文件内容加载失败，请稍后重试。',
    lines: '{n} 行'
  },
  bar: {
    summaryFullstack: '{type} · {db}{extras}',
    summaryStarter: '{type} · {db} · {starters} 个 Starter',
    summaryMobile: '{type} · {slug}',
    summaryWithApp: ' · +移动端',
    explore: '预览源码',
    share: '分享配置',
    shared: '配置分享链接已复制',
    cliGuide: 'CLI / 指南',
    download: '下载 ZIP',
    generating: '正在准备下载…',
    cachingProgress: '首次加载基础缓存 {loaded} / {total} · {pct}%',
    cachingLoaded: '首次加载基础缓存 {loaded}',
    cachingCompactPct: '加载缓存 {pct}%',
    cachingCompactLoaded: '加载缓存 {loaded}',
    splicing: '正在本地秒拼…',
    downloadingProgress: '已下载 {loaded} / {total}',
    downloadingLoaded: '已下载 {loaded}',
    shortcut: '快捷键：{key} + Enter',
    slow: '正在校验与准备下载，请稍候…',
    guide: '启动指南',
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
    env: '环境前提',
    nextSteps: '下载后 {n} 步跑起来',
    copyAllSteps: '复制全部',
    tabCli: 'CLI 命令',
    tabCurl: 'cURL 下载',
    cliHint: '在终端一键生成并自动解压当前配置：',
    curlHint: '使用 curl 直接拉取当前配置的 ZIP 压缩包：',
    copy: '复制',
    copied: '已复制',
    warningsTitle: '配置注意事项',
    access: '访问地址与账号',
    accessText: '启动后的访问地址与初始账号指引请参阅生成工程内的 README.md，页面不展示密码。',
    docs: '查看 Mugsun 官方文档'
  }
}
