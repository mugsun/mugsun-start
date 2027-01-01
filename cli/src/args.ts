import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectLocale, t } from './i18n.js';
import type { Locale, ParsedCliArgs } from './types.js';
import { trimInput } from './validation.js';

export const DEFAULT_ENDPOINT = 'https://start.mugsun.com';

export class CliArgumentError extends Error {
  readonly exitCode = 2;

  constructor(message: string) {
    super(message);
    this.name = 'CliArgumentError';
  }
}

export function readCliVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgPath = resolve(here, '..', 'package.json');
    const raw = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return raw.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function splitCsvItems(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function parsePort(flag: string, raw: string, locale: Locale): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new CliArgumentError(
      t(locale, `${flag} 必须是 1-65535 的整数端口`, `${flag} must be an integer port between 1 and 65535`),
    );
  }
  const n = Number.parseInt(raw.trim(), 10);
  if (n < 1 || n > 65535) {
    throw new CliArgumentError(
      t(locale, `${flag} 端口范围必须为 1-65535`, `${flag} port must be in range 1-65535`),
    );
  }
  return n;
}

function normalizeEndpoint(raw: string, locale: Locale): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CliArgumentError(
      t(
        locale,
        `无效的服务地址：${trimmed}（必须为 http:// 或 https:// URL）`,
        `Invalid server endpoint: ${trimmed} (must be an http:// or https:// URL)`,
      ),
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliArgumentError(
      t(
        locale,
        `不支持的服务地址协议：${parsed.protocol}（仅支持 http / https）`,
        `Unsupported endpoint protocol: ${parsed.protocol} (only http/https allowed)`,
      ),
    );
  }
  return trimmed.replace(/\/+$/, '');
}

function assignWithConflictCheck(
  current: string | undefined,
  next: string,
  canonicalName: string,
  locale: Locale,
): string {
  if (current !== undefined && current !== next) {
    throw new CliArgumentError(
      t(
        locale,
        `参数冲突：${canonicalName} 传入了多个不同的值（"${current}" 与 "${next}"）`,
        `Conflicting values for ${canonicalName}: "${current}" vs "${next}"`,
      ),
    );
  }
  return next;
}

/**
 * Scan argv quickly for --lang so parsing errors already render in the requested locale.
 */
function preScanLocale(argv: string[], env: NodeJS.ProcessEnv): Locale {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] ?? '';
    if (token === '--lang' && i + 1 < argv.length) {
      return detectLocale(argv[i + 1], env);
    }
    if (token.startsWith('--lang=')) {
      return detectLocale(token.slice('--lang='.length), env);
    }
  }
  return detectLocale(undefined, env);
}

export function parseCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): ParsedCliArgs {
  const locale = preScanLocale(argv, env);
  const result: ParsedCliArgs = {
    endpoint: '',
    dryRun: false,
    yes: false,
    force: false,
    help: false,
    version: false,
  };

  let endpointRaw: string | undefined;
  let langRaw: string | undefined;
  let positionalDone = false;

  const takeValue = (flag: string, inlineVal: string | undefined, indexRef: { i: number }): string => {
    if (inlineVal !== undefined) {
      return inlineVal;
    }
    const next = argv[indexRef.i + 1];
    if (next === undefined) {
      throw new CliArgumentError(
        t(locale, `选项 ${flag} 缺少参数值`, `Option ${flag} requires a value`),
      );
    }
    indexRef.i += 1;
    return next;
  };

  const idx = { i: 0 };
  for (; idx.i < argv.length; idx.i++) {
    const rawToken = argv[idx.i]!;

    if (!positionalDone && rawToken === '--') {
      positionalDone = true;
      continue;
    }

    if (positionalDone || !rawToken.startsWith('-') || rawToken === '-') {
      if (result.targetDir !== undefined) {
        throw new CliArgumentError(
          t(
            locale,
            `不支持多个位置参数："${result.targetDir}" 与 "${rawToken}"`,
            `Unexpected extra positional argument: "${rawToken}"`,
          ),
        );
      }
      result.targetDir = rawToken;
      continue;
    }

    let flag = rawToken;
    let inlineVal: string | undefined;
    if (rawToken.startsWith('--')) {
      const eq = rawToken.indexOf('=');
      if (eq !== -1) {
        flag = rawToken.slice(0, eq);
        inlineVal = rawToken.slice(eq + 1);
      }
    }

    const rejectInlineForBoolean = () => {
      if (inlineVal !== undefined) {
        throw new CliArgumentError(
          t(locale, `布尔选项 ${flag} 不接受参数值`, `Boolean option ${flag} does not take a value`),
        );
      }
    };

    switch (flag) {
      case '-h':
      case '--help':
        rejectInlineForBoolean();
        result.help = true;
        break;
      case '-V':
      case '--version':
        rejectInlineForBoolean();
        result.version = true;
        break;
      case '-y':
      case '--yes':
        rejectInlineForBoolean();
        result.yes = true;
        break;
      case '-f':
      case '--force':
        rejectInlineForBoolean();
        result.force = true;
        break;
      case '--dry-run':
        rejectInlineForBoolean();
        result.dryRun = true;
        break;
      case '-t':
      case '--type':
        result.projectType = assignWithConflictCheck(
          result.projectType,
          trimInput(takeValue(flag, inlineVal, idx)),
          '--type',
          locale,
        );
        break;
      case '-g':
      case '--group-id':
      case '--group':
        result.groupId = assignWithConflictCheck(
          result.groupId,
          trimInput(takeValue(flag, inlineVal, idx)),
          '--group-id',
          locale,
        );
        break;
      case '-a':
      case '--artifact-id':
      case '--artifact':
        result.artifactId = assignWithConflictCheck(
          result.artifactId,
          trimInput(takeValue(flag, inlineVal, idx)),
          '--artifact-id',
          locale,
        );
        break;
      case '-n':
      case '--name':
        result.name = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--description':
        result.description = takeValue(flag, inlineVal, idx);
        break;
      case '-p':
      case '--package-name':
      case '--package':
        result.packageName = assignWithConflictCheck(
          result.packageName,
          trimInput(takeValue(flag, inlineVal, idx)),
          '--package-name',
          locale,
        );
        break;
      case '--biz-package':
        result.bizPackage = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--version-str':
        result.versionStr = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--base-dir':
        result.baseDir = takeValue(flag, inlineVal, idx);
        break;
      case '-d':
      case '--database':
      case '--db':
        result.database = assignWithConflictCheck(
          result.database,
          trimInput(takeValue(flag, inlineVal, idx)),
          '--database',
          locale,
        );
        break;
      case '-m':
      case '--modules': {
        const items = splitCsvItems(takeValue(flag, inlineVal, idx));
        result.modules = Array.from(new Set([...(result.modules ?? []), ...items]));
        break;
      }
      case '-s':
      case '--starters': {
        const raw = takeValue(flag, inlineVal, idx);
        const items = splitCsvItems(raw);
        result.startersExplicit = true;
        result.starters = Array.from(new Set([...(result.starters ?? []), ...items]));
        break;
      }
      case '--infra':
      case '--infra-services': {
        const items = splitCsvItems(takeValue(flag, inlineVal, idx));
        result.infraServices = Array.from(new Set([...(result.infraServices ?? []), ...items]));
        break;
      }
      case '--include-app':
      case '--app':
        rejectInlineForBoolean();
        result.includeApp = true;
        break;
      case '--no-include-app':
      case '--no-app':
        rejectInlineForBoolean();
        result.includeApp = false;
        break;
      case '--app-name':
        result.appName = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--app-slug':
        result.appSlug = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--app-adapter':
        result.appAdapter = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--app-api-url':
        result.appApiUrl = takeValue(flag, inlineVal, idx);
        break;
      case '--wx-appid':
        result.wxAppId = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--harmony-bundle':
        result.harmonyBundleName = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--dcloud-appid':
        result.dcloudAppId = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--company':
        result.companyName = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--icp':
        result.icpNumber = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--email':
        result.contactEmail = trimInput(takeValue(flag, inlineVal, idx));
        break;
      case '--clean-demo':
        rejectInlineForBoolean();
        result.cleanDemo = true;
        break;
      case '--backend-port':
        result.backendPort = parsePort(flag, takeValue(flag, inlineVal, idx), locale);
        break;
      case '--frontend-port':
        result.frontendPort = parsePort(flag, takeValue(flag, inlineVal, idx), locale);
        break;
      case '--no-docker-compose':
      case '--no-compose':
        rejectInlineForBoolean();
        result.dockerCompose = false;
        break;
      case '--docker-compose':
        rejectInlineForBoolean();
        result.dockerCompose = true;
        break;
      case '--no-dockerfile':
        rejectInlineForBoolean();
        result.dockerfile = false;
        break;
      case '--dockerfile':
        rejectInlineForBoolean();
        result.dockerfile = true;
        break;
      case '--no-github-ci':
      case '--no-ci':
        rejectInlineForBoolean();
        result.githubCi = false;
        break;
      case '--github-ci':
        rejectInlineForBoolean();
        result.githubCi = true;
        break;
      case '--server':
      case '--endpoint':
        endpointRaw = assignWithConflictCheck(
          endpointRaw,
          takeValue(flag, inlineVal, idx).trim(),
          '--endpoint/--server',
          locale,
        );
        break;
      case '--lang':
        langRaw = takeValue(flag, inlineVal, idx).trim().toLowerCase();
        if (langRaw !== 'zh' && langRaw !== 'en') {
          throw new CliArgumentError(
            t(locale, `--lang 仅支持 zh 或 en，收到：${langRaw}`, `--lang must be "zh" or "en", got: ${langRaw}`),
          );
        }
        result.lang = langRaw;
        break;
      default:
        throw new CliArgumentError(
          t(
            locale,
            `未知选项：${flag}（运行 create-mugsun --help 查看支持的全部参数）`,
            `Unknown option: ${flag} (run create-mugsun --help to list available flags)`,
          ),
        );
    }
  }

  const chosenEndpoint =
    endpointRaw ||
    env.MUGSUN_START_ENDPOINT?.trim() ||
    env.MUGSUN_START_URL?.trim() ||
    DEFAULT_ENDPOINT;

  result.endpoint = normalizeEndpoint(chosenEndpoint, locale);
  return result;
}

export function formatHelp(locale: Locale): string {
  if (locale === 'en') {
    return `create-mugsun v${readCliVersion()} — Official Mugsun project generator CLI

Usage:
  create-mugsun [target-dir] [options]

Examples:
  create-mugsun
  create-mugsun acme-erp --type fullstack --group-id com.acme --database postgresql --modules gis,ai --infra minio,powerjob --yes
  create-mugsun order-svc --type starter-service --starters web,i18n,mybatis,doc --dry-run

Project Options:
  -t, --type <id>            Project type (fullstack | backend | starter-service | mobile-app)
  -g, --group-id, --group    Maven groupId (default from server metadata)
  -a, --artifact-id, --artifact  Maven artifactId
  -n, --name <name>          Project display name
      --description <text>   Project description
  -p, --package-name, --package  Java base package (also the default business package)
      --biz-package <pkg>    Custom business extension package (fullstack/backend)
      --version-str <ver>    Initial project version (default: 1.0.0-SNAPSHOT)
      --base-dir <dir>       Top-level ZIP directory name
  -d, --database, --db <id>  Database dialect (postgresql|mysql|dameng|opengauss|kingbase|oracle|sqlserver)
  -m, --modules <list>       Comma-separated platform modules (e.g. gis,ai); repeatable
  -s, --starters <list>      Comma-separated mugsun-core starters; repeatable
      --infra <list>         Comma-separated optional local container services (e.g. minio,powerjob); repeatable
      --backend-port <port>  Backend port override (if supported by server metadata)
      --frontend-port <port> Frontend port override (if supported by server metadata)

Mobile App (mugsun-app) Options:
      --include-app, --app   Bundle mugsun-app mobile client (fullstack/backend)
      --app-name <name>      App display name
      --app-slug <slug>      App package slug
      --app-adapter <name>   Backend adapter (mugsun-boot | rest | mock)
      --app-api-url <url>    Production API base URL ('' keeps upstream config)
      --wx-appid <id>        WeChat Mini Program AppID
      --harmony-bundle <id>  HarmonyOS bundleName (com.example.* forbidden)
      --dcloud-appid <id>    DCloud AppID
      --company <name>       Operating company name
      --icp <number>         ICP filing number
      --email <email>        Support & privacy email
      --clean-demo           Strip demo webview hosts

Delivery Options:
      --no-docker-compose, --no-compose   Disable docker-compose.yml generation
      --no-dockerfile                     Disable Dockerfile generation
      --no-github-ci, --no-ci             Disable GitHub Actions CI generation

CLI Options:
      --endpoint, --server <url>  Generator server URL (env: MUGSUN_START_ENDPOINT / MUGSUN_START_URL)
      --lang <zh|en>              CLI & server response language
      --dry-run                   Preview directory tree & warnings without writing files
  -y, --yes                       Non-interactive mode (use metadata defaults)
  -f, --force                     Allow extracting into a non-empty target directory
  -h, --help                      Show this help message
  -V, --version                   Show CLI version
`;
  }

  return `create-mugsun v${readCliVersion()} — Mugsun 官方项目脚手架命令行客户端

用法：
  create-mugsun [target-dir] [选项]

示例：
  create-mugsun
  create-mugsun acme-erp --type fullstack --group-id com.acme --database postgresql --modules gis,ai --infra minio,powerjob --yes
  create-mugsun order-svc --type starter-service --starters web,i18n,mybatis,doc --dry-run

工程选项：
  -t, --type <id>            工程形态（fullstack | backend | starter-service | mobile-app）
  -g, --group-id, --group    Maven groupId
  -a, --artifact-id, --artifact  Maven artifactId
  -n, --name <name>          项目展示名
      --description <text>   项目简介
  -p, --package-name, --package  Java 基础包名（starter-service 生效）
      --biz-package <pkg>    业务扩展包名（fullstack / backend 可选）
      --version-str <ver>    初始版本号（默认 1.0.0-SNAPSHOT）
      --base-dir <dir>       ZIP 顶层目录名
  -d, --database, --db <id>  数据库方言（postgresql|mysql|dameng|opengauss|kingbase|oracle|sqlserver）
  -m, --modules <list>       可选平台模块，逗号分隔（如 gis,ai），支持多次传入
  -s, --starters <list>      mugsun-core Starter，逗号分隔，支持多次传入
      --infra <list>         可选本地容器服务，逗号分隔（如 minio,powerjob），支持多次传入
      --backend-port <port>  后端端口（当服务端元数据支持时生效）
      --frontend-port <port> 前端端口（当服务端元数据支持时生效）

移动端（mugsun-app）选项：
      --include-app, --app   附带 mugsun-app 移动端（fullstack / backend 可用）
      --app-name <name>      应用展示名
      --app-slug <slug>      移动端工程 slug
      --app-adapter <name>   后端适配器（mugsun-boot | rest | mock）
      --app-api-url <url>    生产接口地址（传 '' 保留上游配置）
      --wx-appid <id>        微信小程序 AppID
      --harmony-bundle <id>  鸿蒙 bundleName（禁止 com.example.*）
      --dcloud-appid <id>    DCloud AppID
      --company <name>       合规运营主体名称
      --icp <number>         ICP 备案号
      --email <email>        合规联系邮箱
      --clean-demo           清理示例白名单域名

交付选项：
      --no-docker-compose, --no-compose   不生成 Docker Compose 文件
      --no-dockerfile                     不生成 Dockerfile
      --no-github-ci, --no-ci             不生成 GitHub Actions CI 工作流

运行选项：
      --endpoint, --server <url>  生成服务地址（环境变量 MUGSUN_START_ENDPOINT / MUGSUN_START_URL）
      --lang <zh|en>              CLI 界面与服务端响应语言
      --dry-run                   仅调用 /api/v1/preview 预览目录树与警告，不落盘
  -y, --yes                       非交互模式（未传参数使用元数据默认值）
  -f, --force                     允许解压到非空目标目录
  -h, --help                      显示帮助信息
  -V, --version                   显示 CLI 版本号
`;
}
