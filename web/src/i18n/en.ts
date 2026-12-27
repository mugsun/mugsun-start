import type zh from './zh'

const en: typeof zh = {
  header: {
    docs: 'Docs',
    lang: 'Language',
    theme: { toDark: 'Switch to dark mode', toLight: 'Switch to light mode' },
    github: 'GitHub repository',
    menu: 'Menu',
    darkLabel: 'Dark mode',
    mockTag: 'Mock'
  },
  title: 'Create your Mugsun project',
  subtitle: 'Pick a template, download, and run locally in a few commands.',
  offline: 'You are offline. Preview and generation will resume once the connection is restored.',
  sourcesNotReady: 'Upstream source snapshot(s) ({sources}) are not ready on the server; Lightweight Service remains available.',
  footerBaseline: 'Mugsun {core} · Spring Boot {boot} · JDK {java}',
  presets: {
    label: 'Quick start',
    recommended: 'Recommended',
    'quickstart-pg': {
      title: 'Local Quickstart',
      desc: 'Full-stack · PostgreSQL'
    },
    'enterprise-mysql': {
      title: 'MySQL Enterprise',
      desc: 'Full-stack · MySQL 8'
    },
    'xinchuang-dm': {
      title: 'Dameng Full-Stack',
      desc: 'Full-stack · Dameng DM8'
    },
    'lightweight-api': {
      title: 'Lightweight API',
      desc: 'API only · Core Starters'
    }
  },
  step: {
    s1: 'What are you building?',
    s2: 'Name your project & pick a database',
    s2Mobile: 'Basic app settings',
    s3: 'Optional add-ons',
    s3Hint: 'All optional—works great without any',
    s3Starters: 'Choose Starters',
    s3Mobile: 'Identifiers & store compliance'
  },
  type: {
    title: 'What are you building?',
    plannedStrip: 'Microservices (mugsun-cloud) coming soon',
    plannedToggle: 'Details',
    plannedCollapse: 'Hide details',
    plannedCapabilities: 'Planned capabilities',
    copy: {
      fullstack: {
        title: 'Full-Stack Admin',
        desc: 'Admin UI + Java backend, ready to run out of the box'
      },
      backend: {
        title: 'Backend Only',
        desc: 'Full Java backend without the admin UI, for custom frontends'
      },
      'starter-service': {
        title: 'Lightweight Service',
        desc: 'Minimal Spring Boot 4 service with only the starters you pick'
      },
      'mobile-app': {
        title: 'Cross-Platform App',
        desc: 'One uni-app x codebase for iOS, Android, HarmonyOS, Mini Apps & H5'
      }
    }
  },
  info: {
    title: 'Project configuration',
    meta: 'Project identity & coordinates',
    database: 'Database',
    delivery: 'Included DevOps files',
    mobileDir: 'Project folder & notes'
  },
  form: {
    projectNameLabel: 'Project name',
    projectNamePlaceholder: 'e.g. my-erp or shop-admin',
    autoSummary: 'Folder {dir} · {group}:{artifact}',
    autoSummaryStarter: 'Folder {dir} · Package {pkg}',
    autoSummaryDeliveryAll: 'Docker & CI included',
    autoSummaryDeliveryNone: 'No Docker/CI',
    slugFallbackHint: 'Using {artifact} for folder & artifact ID',
    customizedBadge: 'Customized',
    expandAdvanced: 'Customize coordinates & advanced',
    collapseAdvanced: 'Hide advanced',
    group: 'Group ID',
    artifact: 'Artifact ID',
    name: 'Project name',
    baseDir: 'Directory name',
    packageName: 'Base package',
    bizPackage: 'Business package (optional)',
    bizPackagePlaceholder: 'e.g. com.acme.erp (leave blank to skip)',
    bizPackageHint: 'Keeps core packages intact and adds an auto-scanned biz extension module.',
    version: 'Version',
    description: 'Description',
    restore: 'Restore auto',
    delivery: {
      dockerCompose: {
        name: 'Docker Compose',
        desc: 'Start local database & Redis with one command'
      },
      dockerfile: {
        name: 'Multi-stage Dockerfile',
        desc: 'Production JDK 21 image build definition'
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
      packageName: 'Package must be dot-separated lowercase segments and cannot contain Java 21 keywords or true/false/null.',
      bizPackage: 'Business package must be a valid Java package without Java 21 keywords or true/false/null (max 120 chars).',
      version: 'Version must start with an alphanumeric character and use only letters, digits, dots, underscores and hyphens (max 50 chars).',
      description: 'Description can be up to 200 characters.',
      controlChars: 'Control characters or line breaks are not allowed.'
    }
  },
  db: {
    label: 'Database',
    recommended: 'Recommended',
    moreToggle: 'More databases ({n})',
    moreCollapse: 'Show fewer databases',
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
    desc: {
      postgresql: 'Ready out of the box; native GIS & AI vector support',
      mysql: 'Popular relational DB with one-command Docker setup',
      dameng: 'Domestic Xinchuang DB with auto-migration',
      opengauss: 'Domestic DB; requires one-time CLI schema import',
      kingbase: 'Domestic DB (PG mode); requires CLI schema import',
      oracle: 'Oracle 19c–23c with auto-migration',
      sqlserver: 'SQL Server 2022 with auto-migration'
    }
  },
  modules: {
    title: 'Optional add-ons',
    alwaysOnPrefix: 'Included by default: ',
    alwaysOnDetails: 'Details',
    alwaysOnCollapse: 'Hide details',
    docs: 'Docs',
    docsAria: '{name} documentation (opens in a new window)',
    loadError: 'Failed to load catalog metadata. Check your connection and try again.',
    retry: 'Retry',
    copy: {
      gis: {
        title: 'GIS Maps',
        desc: '2D/3D map layers, spatial queries, and vector tiles'
      },
      track: {
        title: 'Analytics & Replay',
        desc: 'Page analytics, error tracking, and session replay'
      },
      ai: {
        title: 'AI Assistant',
        desc: 'Multi-LLM gateway, RAG knowledge base, and SQL Q&A'
      }
    },
    alwaysOnShort: {
      'core-rbac': 'Auth & Multi-Tenant',
      'core-security': 'Security',
      'core-workflow': 'Workflow',
      'core-lowcode': 'Codegen',
      'core-open': 'Open API',
      'core-ops': 'Storage'
    }
  },
  starters: {
    title: 'Choose Starters',
    subtitle: 'Backed by mugsun-bom {version}',
    selectedCount: '{n} selected',
    resetDefault: 'Reset',
    clearAll: 'Clear',
    tagDbShort: 'Needs DB',
    tagDbTip: 'Requires a database (H2 in-memory used in tests)',
    tagRedisShort: 'Needs Redis',
    tagRedisTip: 'Requires Redis (mocked in tests)',
    tagNacosShort: 'Needs Nacos',
    tagNacosTip: 'Requires Nacos (offline mode in tests)',
    tagTestShort: 'Test only',
    tagTestTip: 'Added with Maven test scope',
    emptyHint: 'With no starters selected, only mugsun-core-tool and spring-boot-starter are included.'
  },
  app: {
    addonTitle: 'Include Mobile App (mugsun-app)',
    addonDesc: 'Generates a ready-to-connect uni-app x client in mobile/ for App, HarmonyOS, Mini Apps & H5',
    sectionMain: 'Basic app settings',
    appNameLabel: 'App name',
    appNamePlaceholder: 'e.g. My App',
    appAutoSummary: 'Slug {slug} · Folder {dir}',
    adapterLabel: 'Backend connection',
    adapterShort: {
      'mugsun-boot': 'Mugsun Backend',
      rest: 'Generic REST API',
      mock: 'Offline Mock Data'
    },
    apiUrlLabel: 'Production API URL',
    apiUrlMockHint: 'Optional while using offline mock data',
    expandMobileAdvanced: 'App slug, Mini Program, HarmonyOS & compliance',
    collapseMobileAdvanced: 'Hide identifiers & compliance',
    expandAddonAdvanced: 'Mini Program, HarmonyOS & store compliance',
    collapseAddonAdvanced: 'Hide store compliance',
    groupIdentity: 'Identifiers & Folder',
    groupCompliance: 'Platform & Store Compliance (optional)',
    harmonyGuardHint: 'At least 3 reverse-domain segments (e.g. com.acme.shop); com.example.* is forbidden.',
    err: {
      appNameRequired: 'Enter an app display name.',
      appName: 'App display name can be up to 50 characters.',
      appSlugRequired: 'Enter an app slug.',
      appSlug: 'App slug must start with a lowercase letter and use only lowercase letters, digits and hyphens (2–50 chars).',
      adapter: 'Choose a valid backend adapter.',
      apiBaseUrl: 'Enter a valid http:// or https:// URL without spaces or embedded credentials.',
      wxAppId: 'WeChat Mini Program AppID must start with wx followed by 16 alphanumeric characters.',
      harmonyBundleName: 'HarmonyOS bundle name must have at least 3 reverse-domain segments (e.g. com.acme.shop).',
      harmonyForbiddenPrefix: 'HarmonyOS bundle name cannot start with com.example. — use your own domain.',
      dcloudAppId: 'DCloud AppID must start with __UNI__ followed by alphanumeric characters.',
      companyName: 'Company name can be up to 100 characters.',
      icpNumber: 'ICP filing number can be up to 64 characters.',
      contactEmail: 'Enter a valid email address.'
    }
  },
  panel: {
    filesSize: '{n} files · ~{size}',
    calculating: 'Calculating…',
    downloadBtn: 'Download Project (.zip)',
    exploreBtn: 'Explore Code',
    shareBtn: 'Share',
    cliBtn: 'CLI / Guide',
    runTitle: 'Run locally in {n} steps',
    copyAll: 'Copy all',
    copyStep: 'Copy command',
    reqPrefix: 'Requires: ',
    readmeHint: 'Local URLs and initial login live in README.md (no passwords shown here).',
    keyFilesTitle: 'Inspect key files',
    viewAllFiles: 'All {n} files →',
    viewFilesFallback: 'Explore files →',
    summaryWithApp: '+Mobile',
    summaryStarters: '{n} starters'
  },
  warn: {
    regionLabel: 'Configuration notices',
    trackDb: '{db} cannot host the analytics store directly. Uncheck Analytics unless you plan to attach a separate PG/MySQL instance.',
    actionRemoveTrack: 'Remove Analytics',
    manualInit: '{db} requires a one-time CLI schema import before first run (included in README).',
    actionViewInit: 'View init command',
    fallbackInfo: '{db} lacks PostGIS/pgvector; {mods} will run in app-level fallback mode automatically.',
    starterH2: 'Test-scoped H2 is added automatically so offline ./mvnw test passes.',
    starterRedis: 'Redis is required in production; tests automatically use an in-memory mock.',
    starterCloud: 'Connects to Nacos at runtime; test profile disables discovery for offline tests.'
  },
  cooldown: {
    downloadIn: 'Download ZIP ({s}s)',
    retryIn: 'Retry ({s}s)',
    canRetry: 'You can retry now',
    ready: 'Too many requests. You can retry now.'
  },
  preview: {
    title: 'Project structure preview',
    files: '{n} files · ~{size}',
    empty: 'No files to preview',
    updated: 'Project structure updated, {n} files',
    truncated: 'Some directories only display item counts due to size.',
    stale: 'Preview refresh failed; showing previous result.',
    invalid: 'Fix the highlighted fields to refresh the preview.',
    unsupported: 'The request contains an unsupported option. Refresh and try again.',
    templateUnavailable: 'Upstream source snapshots required for this project type are not ready.',
    error: 'Could not load project preview. Try again later.',
    requestId: 'Error ID: {id}',
    binaryTag: 'Binary',
    keyTag: 'Key'
  },
  explore: {
    title: 'Explore Generated Code',
    searchPlaceholder: 'Filter file paths…',
    treeTab: 'Files',
    codeTab: 'Code',
    selectPrompt: 'Select any text file from the tree or quick files bar to inspect generated code.',
    copyCode: 'Copy code',
    copied: 'Code copied',
    truncatedBanner: 'This file is {size}, exceeding the 256 KiB single-file preview cap. Download the ZIP to view the full file.',
    binaryError: 'Binary assets cannot be previewed as text. Download the ZIP to inspect them.',
    notFound: 'This file was not found in the current configuration.',
    loadError: 'Failed to load file contents. Try again.',
    lines: '{n} lines'
  },
  bar: {
    summaryFullstack: '{type} · {db}{extras}',
    summaryStarter: '{type} · {db} · {starters} starters',
    summaryMobile: '{type} · {slug}',
    summaryWithApp: ' · +Mobile',
    explore: 'Explore',
    share: 'Share',
    shared: 'Shareable link copied',
    cliGuide: 'CLI / Guide',
    download: 'Download ZIP',
    generating: 'Preparing…',
    cachingProgress: 'Caching base bundles {loaded} / {total} · {pct}%',
    cachingLoaded: 'Caching base bundles {loaded}',
    cachingCompactPct: 'Caching {pct}%',
    cachingCompactLoaded: 'Caching {loaded}',
    splicing: 'Assembling locally…',
    downloadingProgress: 'Downloaded {loaded} / {total}',
    downloadingLoaded: 'Downloaded {loaded}',
    shortcut: 'Shortcut: {key} + Enter',
    slow: 'Validating and preparing your download, please wait…',
    guide: 'Guide',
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
    env: 'Requirements',
    nextSteps: 'Run locally in {n} steps',
    copyAllSteps: 'Copy all',
    tabCli: 'CLI Command',
    tabCurl: 'cURL Download',
    cliHint: 'Scaffold and extract this exact setup from your terminal:',
    curlHint: 'Fetch the ZIP archive directly via curl:',
    copy: 'Copy',
    copied: 'Copied',
    warningsTitle: 'Configuration notes',
    access: 'URLs & login',
    accessText: 'See README.md in the generated project for local URLs and initial login setup. Passwords are never shown here.',
    docs: 'Read Mugsun documentation'
  }
}

export default en
