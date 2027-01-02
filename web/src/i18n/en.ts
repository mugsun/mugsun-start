import type zh from './zh'

const en: typeof zh = {
  header: {
    docs: 'Docs',
    lang: 'Language',
    theme: { toDark: 'Switch to dark mode', toLight: 'Switch to light mode' },
    github: 'GitHub',
    menu: 'Menu',
    mockTag: 'Mock',
    presetPrefix: 'Presets',
    nav: {
      guide: 'Guide',
      boot: 'Backend',
      pc: 'Console',
      app: 'Mobile',
      create: 'Create'
    }
  },
  guide: {
    guided: 'Guided setup', novice: 'For beginners', expert: 'Expert setup', sheet: 'Single page', mode: 'Setup mode',
    steps: { goal: 'Goal', scale: 'Team & scale', requirement: 'Compliance', database: 'Database', extras: 'Extensions' },
    questions: {
      goal: 'What are you building?', scale: 'How will your team and workload grow?', requirement: 'Which requirements apply?',
      database: 'Which database do you prefer?', extras: 'Which extensions do you need?', service: 'Choose a service scenario', mobile: 'Review the mobile app'
    },
    goals: {
      admin: 'Full admin console', backend: 'Backend APIs only', webMobile: 'Web and mobile',
      service: 'Standalone service', mobile: 'Mobile app only', evaluate: 'Evaluate microservices'
    },
    scales: { prototype: 'Prototype', small: 'Small or medium business', growth: 'Growing traffic', domains: 'Teams release by domain with separate databases' },
    requirements: { none: 'No requirements', domestic: 'Chinese domestic database', sm4: 'SM4-GCM transport', audit: 'Compliance review guidance' },
    scenes: { api: 'Lightweight API', persistence: 'Persistence', cache: 'Caching and locks', events: 'Messaging and transactions', reporting: 'Reporting', integration: 'Systems integration' },
    custom: 'Your custom starters are preserved. Selecting a scenario replaces this set.',
    noDb: 'The mobile app connects to an existing API and needs no database.', noStorage: 'These starters need no database. Choose a persistence scenario for container support.',
    auto: 'Recommend one', domestic: 'Domestic', addApp: 'Include mobile app', why: 'Why this setup', skills: 'Show Mugsun Skills tips after download',
    prev: 'Back', next: 'Continue', review: 'Review full specification', edit: 'Edit', progress: 'Setup progress', result: 'Current setup',
    impacts: 'View all {count} impacts', collapse: 'Hide {count} impacts'
  },
  impact: {
    title: 'Database impact', switch: 'Switch to PostgreSQL', keep: 'Accept fallback', kept: 'Fallback accepted',
    feature: { gis: 'GIS', ai: 'AI vectors', track: 'Track', docker: 'Local Docker', flyway: 'Flyway' },
    status: { native: 'Native', fallback: 'Fallback', external_required: 'Setup required', unsupported: 'Unsupported' },
    remove: { gis: 'Remove GIS', ai: 'Remove AI', track: 'Remove Track' }
  },
  skills: {
    title: 'Continuing with AI? Install Mugsun Skills (optional)',
    install: 'Install command', first: 'First prompt', skip: 'Skip for now',
    prompt: {
      fullstack: 'Plan an admin page with a matching API using this project structure. Skip secrets and private configuration. Give me a plan only. Do not change files.',
      backend: 'Plan a business API and tests for the backend modules. Skip secrets and private configuration. Give me a plan only. Do not change files.',
      'starter-service': 'Plan a service endpoint and tests using the selected starters. Skip secrets and private configuration. Give me a plan only. Do not change files.',
      'mobile-app': 'Plan a cross-platform list page using the mobile app structure. Skip secrets and private configuration. Give me a plan only. Do not change files.'
    }
  },
  masthead: {
    title: 'Create a Mugsun project',
    stamp: 'v{catalog} · JDK {java} · Spring Boot {boot}',
    stampMobile: 'v{catalog} · mugsun-app {app}'
  },
  offline: 'You are offline. Live preview and generation will resume once reconnected.',
  sourcesNotReady: 'Upstream snapshot(s) ({sources}) are not ready on the server; Standalone Service remains available.',
  presets: {
    'quickstart-pg': {
      title: 'Quickstart'
    },
    'enterprise-mysql': {
      title: 'MySQL Enterprise'
    },
    'xinchuang-dm': {
      title: 'Dameng Stack'
    },
    'lightweight-api': {
      title: 'Standalone Service'
    }
  },
  type: {
    sectionTitle: 'Project Type',
    plannedBadge: 'Microservices · Planned',
    plannedTitle: 'Microservices Suite (mugsun-cloud)',
    plannedNote: 'Scaffolding for mugsun-cloud autonomous domain microservices (6 core + 4 optional services, 8 isolated domain DBs, Transactional Outbox, Cell-based routing, minimal K8s profile, zero src/boot/ copy) is planned once plugin templates are published.',
    plannedCapabilitiesLabel: 'Planned capabilities: ',
    copy: {
      fullstack: {
        title: 'Full-Stack',
        desc: 'mugsun-boot backend & mugsun-pc console with optional modules.'
      },
      backend: {
        title: 'Backend',
        desc: 'Modular mugsun-boot Java backend for custom frontends or API teams.'
      },
      'starter-service': {
        title: 'Service',
        desc: 'Greenfield Spring Boot 4 service on mugsun-bom with cherry-picked starters.'
      },
      'mobile-app': {
        title: 'Mobile',
        desc: 'Pre-configured uni-app x Vapor app for iOS, Android, HarmonyOS, Mini Apps & H5.'
      }
    }
  },
  form: {
    sectionTitle: 'Coordinates',
    projectNameLabel: 'Project Name',
    projectNamePlaceholder: 'e.g. my-erp or shop-admin',
    slugFallbackHint: 'Artifact ID uses {artifact}',
    customizedBadge: 'Custom',
    deliveryIncluded: 'Includes {items}',
    deliveryNone: 'No Docker or CI files selected',
    advancedToggle: 'Advanced & DevOps',
    advancedCollapse: 'Hide advanced options',
    group: 'Group ID',
    artifact: 'Artifact ID',
    baseDir: 'Directory name',
    packageName: 'Base package',
    bizPackage: 'Business package (optional)',
    bizPackagePlaceholder: 'e.g. com.acme.erp (leave blank to use the base package)',
    bizPackageHint: 'Keeps core packages intact and adds an auto-scanned biz extension module.',
    version: 'Version',
    description: 'Description',
    restore: 'Restore auto',
    deliveryTitle: 'Included DevOps files',
    delivery: {
      dockerCompose: {
        name: 'Docker Compose',
        desc: 'Start local database & Redis with one command'
      },
      dockerfile: {
        name: 'Multi-stage Dockerfile',
        desc: 'Production JDK 25 image build definition'
      },
      githubCi: {
        name: 'GitHub Actions CI',
        desc: 'Run automated build and checks on push'
      }
    },
    err: {
      groupRequired: 'Enter a Group ID.',
      group: 'Group ID must contain lowercase letters, digits, underscores and dots, starting with a lowercase letter (max 100 chars).',
      artifactRequired: 'Enter an Artifact ID.',
      artifact: 'Artifact ID must start with a lowercase letter and use only lowercase letters, digits and hyphens (max 50 chars).',
      nameRequired: 'Enter a project name.',
      name: 'Project name can be up to 50 characters.',
      baseDir: 'Directory name may contain letters, digits, dots, underscores and hyphens, cannot start with a dot or contain .. (max 64 chars).',
      packageRequired: 'Enter a base package name.',
      packageName: 'Package must be dot-separated lowercase segments and cannot contain Java 25 keywords or true/false/null.',
      prohibitedRootPackage: 'The JVM prohibits java as the root package. Start with a different segment, such as com.example.',
      bizPackage: 'Business package must be a valid Java package without Java 25 keywords or true/false/null (max 120 chars).',
      version: 'Version must start with an alphanumeric character and use only letters, digits, dots, underscores and hyphens (max 50 chars).',
      description: 'Description can be up to 200 characters.',
      controlChars: 'Control characters or line breaks are not allowed.'
    }
  },
  db: {
    label: 'Database',
    metaSeven: '{n} dialects · 1 baseline',
    metaNeedsStarter: 'Active when DB starter added',
    dimNote: 'Datasource config is omitted until a DB starter (e.g. MyBatis) is enabled.',
    moreToggle: '{n} more dialects',
    moreCollapse: 'Hide extra dialects',
    initHintLabel: 'Initial schema command',
    names: {
      postgresql: 'PostgreSQL 16',
      mysql: 'MySQL 8.4',
      dameng: 'Dameng DM8',
      opengauss: 'openGauss 6',
      kingbase: 'KingbaseES 9',
      oracle: 'Oracle 23c',
      sqlserver: 'SQL Server 2022'
    },
    shortDesc: {
      postgresql: 'Recommended · PostGIS & pgvector',
      mysql: 'Standard RDBMS · 8.0+',
      dameng: 'Xinchuang DB · Flyway ready',
      opengauss: 'Xinchuang · gsql init',
      kingbase: 'Xinchuang · ksql init',
      oracle: '19c–23c · Auto-Flyway',
      sqlserver: '2022 · Auto-Flyway'
    }
  },
  modules: {
    sectionTitle: 'Add-on Modules',
    selectedRatio: '{n} / {total}',
    builtInSummary: '{n} built-in modules (RBAC, Crypto, Workflow, Low-Code)',
    builtInDetail: 'View',
    builtInCollapse: 'Hide',
    docsAria: '{name} documentation (opens in a new window)',
    loadError: 'Failed to load catalog metadata. Check your connection and try again.',
    retry: 'Retry',
    copy: {
      gis: {
        title: 'GIS Spatial',
        desc: '2D/3D layers, spatial queries & MVT tiles'
      },
      track: {
        title: 'Analytics',
        desc: 'Event ingestion, errors & Web Vitals'
      },
      ai: {
        title: 'AI & RAG',
        desc: 'Multi-LLM routing, pgvector & SQL Q&A'
      }
    },
    builtInTags: {
      ready: 'Out of the box',
      external: 'External creds',
      optional: 'Optional containers'
    },
    enabledContainers: 'Enabled local containers: {names}'
  },
  infra: {
    sectionTitle: 'Local Containers',
    metaPgRedis: 'PG + Redis included',
    metaMysqlRedis: 'MySQL + Redis included',
    metaExternalRedis: 'External DB + Redis',
    metaSelected: '+{n} selected',
    metaStarterAuto: 'Auto-wired {deps}',
    metaOptional: 'Optional',
    composeDisabled: 'Docker Compose off · Enable for local containers',
    enableCompose: 'Enable',
    rowCopy: {
      minio: {
        name: 'RustFS Storage',
        desc: 'S3 / MinIO compatible · auto-bucket',
        port: ':9001'
      },
      powerjob: {
        name: 'PowerJob',
        desc: 'Standalone H2 job scheduler UI',
        port: ':7700'
      },
      observability: {
        name: 'Observability',
        desc: 'Prometheus · Tempo · Loki',
        port: 'Grafana'
      },
      mailpit: {
        name: 'Mailpit SMTP',
        desc: 'Local email capture inbox',
        port: ':8025'
      },
      nacos: {
        name: 'Nacos 3',
        desc: 'Standalone registry & config center',
        port: ':8849'
      }
    }
  },
  starters: {
    sectionTitle: 'Starters',
    selectedRatio: '{n} / {total} selected',
    searchPlaceholder: 'Filter by name or artifactId…',
    allCategories: 'All',
    resetDefault: 'Reset',
    clearAll: 'Clear',
    emptyHint: 'With no starters selected, only mugsun-core-tool and spring-boot-starter are included.',
    noMatch: 'No matching starters found.',
    tagDbShort: 'DB',
    tagDbTip: 'Requires a database (H2 in-memory used in tests)',
    tagRedisShort: 'Redis',
    tagRedisTip: 'Requires Redis (mocked in tests)',
    tagNacosShort: 'Nacos',
    tagNacosTip: 'Requires Nacos (offline mode in tests)',
    tagTestShort: 'Test',
    tagTestTip: 'Added with Maven test scope',
    catShort: {
      web: 'Web',
      data: 'Data',
      cloud: 'Cloud',
      test: 'Test'
    },
    titleShort: {
      web: 'Web Kernel',
      i18n: 'i18n Localization',
      xss: 'XSS Guard',
      excel: 'Excel I/O',
      holidays: 'Workday Calendar',
      mybatis: 'MyBatis-Flex DB',
      datasource: 'Read/Write Split',
      cache: 'Multi-Level Cache',
      lock: 'Distributed Lock',
      mq: 'Messaging Facade',
      tx: 'Distributed Tx',
      trace: 'W3C Tracing',
      observability: 'Observability Gate',
      doc: 'OpenAPI Docs',
      http: 'Declarative HTTP',
      cloud: 'Cloud Native',
      test: 'Testcontainers'
    },
    short: {
      web: 'WebMVC, Jackson 3 & Sa-Token auth',
      i18n: 'Accept-Language R.msg translation',
      xss: 'Jsoup form & JSON sanitization',
      excel: 'FastExcel streaming & masking hooks',
      holidays: 'China statutory holidays & workdays',
      mybatis: 'MyBatis-Flex, HikariCP & Snowflake ID',
      datasource: 'Read replica routing & write-sticky',
      cache: 'JetCache + Redis L2 with test mock',
      lock: 'Distributed locks with local fallback',
      mq: 'Local events & Redis Stream groups',
      tx: 'Transactional Outbox & Seata XID',
      trace: 'W3C traceparent & MDC propagation',
      observability: 'Actuator auth gate & log masking',
      doc: 'SpringDoc 3 OpenAPI & Swagger UI',
      http: 'Declarative HttpClient with retries',
      cloud: 'Nacos, OpenFeign & Sentinel 429',
      test: 'Singleton PG/Redis Testcontainers'
    }
  },
  app: {
    sectionTitle: 'App Essentials',
    complianceSectionTitle: 'Identifiers & Store Compliance',
    addonTitle: 'Mobile App',
    addonDesc: 'mugsun-app · uni-app x 5-platform client',
    appNameLabel: 'App Name',
    appNamePlaceholder: 'e.g. My App',
    adapterLabel: 'Backend Adapter',
    adapterShort: {
      'mugsun-boot': 'Mugsun API',
      rest: 'Generic REST',
      mock: 'Offline Mock'
    },
    apiUrlLabel: 'Production API URL',
    apiUrlMockHint: 'Optional while using offline mock data',
    addonAdvancedToggle: 'Mini Program, HarmonyOS & compliance ({n})',
    groupIdentity: 'Identifiers & Directory',
    groupCompliance: 'Platform & Store Compliance (optional)',
    harmonyGuardHint: 'At least 3 reverse-domain segments (e.g. com.acme.shop); com.example.* is forbidden.',
    err: {
      appNameRequired: 'Enter an app display name.',
      appName: 'App display name can be up to 50 characters.',
      appSlugRequired: 'Enter an app slug.',
      appSlug: 'App slug must start with a lowercase letter and use only lowercase letters, digits and hyphens (2–50 chars).',
      adapter: 'Choose a valid backend adapter.',
      apiBaseUrl: 'Use HTTP(S), a valid host and an optional port from 1 to 65535. Omit credentials, query and fragment. Leave blank to keep the upstream config.',
      wxAppId: 'WeChat Mini Program AppID must start with wx followed by 16 alphanumeric characters.',
      harmonyBundleName: 'HarmonyOS bundle name must have at least 3 reverse-domain segments (e.g. com.acme.shop).',
      harmonyForbiddenPrefix: 'HarmonyOS bundle name cannot start with com.example. — use your own domain.',
      dcloudAppId: 'DCloud AppID must start with __UNI__ followed by alphanumeric characters.',
      companyName: 'Company name can be up to 100 characters.',
      icpNumber: 'ICP filing number can be up to 64 characters.',
      contactEmail: 'Enter a valid email address.'
    }
  },
  inspector: {
    ariaLabel: 'Inspect generated source & run steps',
    tabCode: 'Source & Files',
    tabSteps: 'Run Steps',
    tabCli: 'CLI & Share',
    keyFilesTitle: 'Key Files',
    treeTitle: 'Project Tree',
    copyFile: 'Copy file',
    closeEsc: 'ESC Close',
    diffLegendInfra: 'Gold bar marks added local services',
    diffLegendChanged: 'Gold bar marks {n} updated lines',
    tagWired: 'Wired',
    tagEnv: 'Env',
    tagCompliance: 'Store',
    shareTitle: 'Shareable Link',
    shareHint: 'Copy the full URL to restore this exact project specification on any machine:',
    copyShareLink: 'Copy share link',
    cliDocsLink: 'CLI & Self-Host Docs'
  },
  dock: {
    filesCount: '{n} files',
    copyCli: 'Copy CLI',
    inspect: 'Inspect Source & Steps',
    inspectShort: 'Inspect',
    downloadFull: 'Download ZIP',
    downloadShort: 'Download ZIP'
  },
  studio: {
    treeBtn: 'Project Tree',
    copyCmd: 'Copy',
    copied: 'Copied',
    runTitle: 'Run locally in {n} steps',
    copyAllSteps: 'Copy all commands',
    copyStep: 'Copy command',
    reqPrefix: 'Requires: ',
    readmeHint: 'Local URLs and initial login live in README.md (no passwords shown here).',
    searchFilesPlaceholder: 'Filter file paths…',
    selectFilePrompt: 'Select any text file from the sidebar to inspect generated source.',
    lines: '{n} lines',
    truncatedBanner: 'This file is {size}, exceeding the 256 KiB preview cap and truncated. Download the ZIP for the full file.',
    binaryError: 'Binary assets cannot be previewed as text. Download the ZIP to inspect them.',
    notFound: 'This file was not found in the current configuration.',
    loadError: 'Failed to load file contents. Try again.',
    binaryTag: 'Binary',
    endpoints: {
      title: 'Local Service Consoles',
      colService: 'Service',
      colUrl: 'Local URL',
      colNote: 'Notes',
      adminUi: 'Admin Console',
      adminUiNote: 'Frontend dev server (pnpm dev)',
      backendApi: 'Backend API',
      backendApiNote: 'Spring Boot API & OpenAPI docs',
      starterApi: 'Service API',
      starterApiNote: 'Local service port'
    }
  },
  warn: {
    trackDb: '{db} cannot host the analytics store directly. Remove Analytics unless attaching a dedicated PG/MySQL.',
    actionRemoveTrack: 'Remove Analytics',
    manualInit: '{db} requires running ./scripts/init-db.sh before first launch to apply baseline and incremental SQL migrations in order.',
    actionViewInit: 'View init command',
    starterH2: 'Test-scoped H2 is added automatically so offline ./mvnw test passes.',
    starterRedis: 'Redis is required in production; tests automatically use an in-memory mock.',
    starterCloud: 'Connects to Nacos at runtime; test profile disables discovery for offline tests.',
    minioAdmin: 'RustFS (S3 / MinIO-compatible) auto-creates bucket mugsun with dev allowlist; local disk stays default until enabled in Admin Storage Settings.',
    powerjobInit: 'PowerJob lazy connect is enabled for local dev; register the matching app name at :7700 or Admin Job Servers.',
    obsMemory: 'Observability 5-container stack (~1.5 GB RAM): traces/logs work immediately; Prometheus metrics need bearer token per prometheus.yml.'
  },
  cooldown: {
    downloadIn: 'Download ZIP ({s}s)',
    retryIn: 'Retry ({s}s)',
    canRetry: 'You can retry now',
    ready: 'Too many requests. You can retry now.'
  },
  preview: {
    requestId: 'Error ID: {id}'
  },
  bar: {
    shared: 'Shareable link copied',
    download: 'Download ZIP',
    generating: 'Preparing…',
    cachingProgress: 'Caching {loaded} / {total} · {pct}%',
    cachingLoaded: 'Caching {loaded}',
    cachingCompactPct: 'Caching {pct}%',
    cachingCompactLoaded: 'Caching {loaded}',
    splicing: 'Assembling locally…',
    downloadingProgress: 'Downloaded {loaded} / {total}',
    downloadingLoaded: 'Downloaded {loaded}',
    slow: 'Validating and preparing your download, please wait…',
    disabledLoading: 'Waiting for catalog metadata to load',
    disabledMeta: 'Unavailable because metadata failed to load',
    disabledSource: 'Required upstream source snapshot is unavailable',
    invalid: '{n} fields need to be corrected',
    rateLimited: 'Too many requests. Try again in {s} seconds.',
    rateLimitedNoWait: 'Too many requests. Try again later.',
    serverMessage: '{msg} (Error ID: {id})',
    idSep: ' ',
    idPart: '(Error ID: {id})',
    unknownModule: 'Unknown module selected. Refresh and try again. (Error ID: {id})',
    unknownStarter: 'Unknown starter selected. Refresh and try again. (Error ID: {id})',
    unknownInfraService: 'Unknown local container service selected. Refresh and try again. (Error ID: {id})',
    optionNotApplicable: 'Some options do not apply to this project type. (Error ID: {id})',
    invalidOther: 'Invalid request parameters. Check your inputs and try again (Error ID: {id})',
    unsupported: 'An unsupported option was requested. Refresh and try again. (Error ID: {id})',
    templateUnavailable: 'Required upstream source snapshot is unavailable. Try again later. (Error ID: {id})',
    timeout: 'Request timed out. Try again later.',
    failed: 'Generation failed. Try again later. (Error ID: {id})'
  },
  drawer: {
    title: 'Getting Started & CLI',
    downloadedBanner: 'Download started—unzip and follow these {n} steps to launch.',
    downloadedBannerDetail: 'Download started for {file} (~{size})—follow these {n} steps to run.',
    downloadedBannerFile: 'Download started for {file}—follow these {n} steps to run.',
    splicedCachedBannerDetail: 'Local splice complete—saved {file} ({size}). Follow these {n} steps to run.',
    splicedCachedBannerFile: 'Local splice complete—saved {file}. Follow these {n} steps to run.',
    splicedFetchedBannerDetail: 'Saved {file} ({size}). Base bundles are now cached for instant local builds next time—follow these {n} steps to run.',
    splicedFetchedBannerFile: 'Saved {file}. Base bundles are now cached for instant local builds next time—follow these {n} steps to run.',
    tabCli: 'CLI Command',
    tabCurl: 'cURL Download',
    cliHint: 'Scaffold and extract this exact setup from your terminal:',
    curlHint: 'Fetch the ZIP archive directly via curl:',
    copy: 'Copy',
    copied: 'Copied',
    warningsTitle: 'Configuration notes',
    docs: 'Read Mugsun documentation'
  }
}

export default en
