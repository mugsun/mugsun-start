import { basename, resolve } from 'node:path';
import { pickText, t } from './i18n.js';
import type {
  AppOptions,
  GenerateRequest,
  Locale,
  MetadataInfraService,
  MetadataProjectType,
  MetadataResponse,
  ParsedCliArgs,
  PreviewWarning,
  ValidationIssue,
} from './types.js';

/**
 * Complete Java 25 keyword & literal set matching javax.lang.model.SourceVersion.isKeyword(s, RELEASE_25)
 * plus boolean/null literals.
 */
export const JAVA_25_KEYWORDS = new Set<string>([
  'abstract',
  'assert',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'extends',
  'final',
  'finally',
  'float',
  'for',
  'goto',
  'if',
  'implements',
  'import',
  'instanceof',
  'int',
  'interface',
  'long',
  'native',
  'new',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'short',
  'static',
  'strictfp',
  'super',
  'switch',
  'synchronized',
  'this',
  'throw',
  'throws',
  'transient',
  'try',
  'void',
  'volatile',
  'while',
  '_',
  'true',
  'false',
  'null',
]);

const DEFAULT_PATTERNS = {
  groupId: /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/,
  artifactId: /^[a-z][a-z0-9-]*$/,
  packageName: /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/,
  bizPackage: /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/,
  version: /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/,
  baseDir: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/,
};

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

export function controlFields(req: GenerateRequest): string[] {
  const fields: string[] = [];
  for (const [key, value] of Object.entries(req)) {
    if (typeof value === 'string' && CONTROL_CHARS.test(value)) fields.push(key);
  }
  for (const [key, value] of Object.entries(req.appOptions ?? {})) {
    if (typeof value === 'string' && CONTROL_CHARS.test(value)) fields.push('appOptions.' + key);
  }
  return fields;
}

// Retain controls until validation can report the original field.
export function trimInput(value: string): string {
  return CONTROL_CHARS.test(value) ? value : value.trim();
}

export function isJavaKeyword(segment: string): boolean {
  return JAVA_25_KEYWORDS.has(segment);
}

export function findJavaKeywordInPackage(pkg: string): string | undefined {
  for (const seg of pkg.split('.')) {
    if (isJavaKeyword(seg)) {
      return seg;
    }
  }
  return undefined;
}

export function derivePackageName(groupId: string, artifactId: string): string {
  const normalizedArtifact = artifactId.trim().replace(/-/g, '_').toLowerCase();
  return [groupId.trim(), normalizedArtifact].filter(Boolean).join('.');
}

export function deriveSlugFromTargetDir(targetDir: string | undefined): string | undefined {
  if (!targetDir) return undefined;
  const trimmed = targetDir.trim();
  if (!trimmed || trimmed === '.' || trimmed === './') {
    const cwdName = basename(resolve('.')).toLowerCase().replace(/[^a-z0-9-]/g, '-');
    return /^[a-z][a-z0-9-]*$/.test(cwdName) ? cwdName : undefined;
  }
  const base = basename(trimmed);
  if (/^[a-z][a-z0-9-]*$/.test(base)) {
    return base;
  }
  return undefined;
}

export function findProjectType(
  metadata: MetadataResponse,
  typeId: string,
): MetadataProjectType | undefined {
  return metadata.projectTypes.find((pt) => pt.id === typeId);
}

export function isProjectTypePlanned(pt: MetadataProjectType): boolean {
  return pt.comingSoon === true || pt.status === 'planned';
}

export function supportsAppFields(pt: MetadataProjectType, includeApp: boolean): boolean {
  if (includeApp) return true;
  if (pt.supportsAppOptions === true && !pt.supportsAppAddon) {
    return true;
  }
  return pt.id === 'mobile-app';
}

export function getApplicableInfraServices(
  metadata: MetadataResponse,
  projectTypeId: string,
  starters: string[] = [],
  dockerCompose = true,
): MetadataInfraService[] {
  const pt = findProjectType(metadata, projectTypeId);
  if (!pt || !pt.supportsInfraServices) return [];
  if (pt.supportsDeliveryOptions && !dockerCompose) return [];
  const all = metadata.infraServices ?? [];
  return all.filter((spec) => {
    if (!spec.projectTypes.includes(pt.id)) return false;
    const reqStarters = spec.requiresStarters ?? [];
    return reqStarters.every((s) => starters.includes(s));
  });
}

export function sanitizeInfraServices(
  ids: string[] | undefined,
  metadata: MetadataResponse,
  projectTypeId: string,
  starters: string[] = [],
  dockerCompose = true,
): string[] {
  if (!ids || ids.length === 0) return [];
  const applicableIds = new Set(
    getApplicableInfraServices(metadata, projectTypeId, starters, dockerCompose).map((s) => s.id),
  );
  const selected = new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0));
  return (metadata.infraServices ?? [])
    .map((s) => s.id)
    .filter((id) => applicableIds.has(id) && selected.has(id));
}

export function hasAnyAppFlag(args: ParsedCliArgs): boolean {
  return Boolean(
    args.appName !== undefined ||
      args.appSlug !== undefined ||
      args.appAdapter !== undefined ||
      args.appApiUrl !== undefined ||
      args.wxAppId !== undefined ||
      args.harmonyBundleName !== undefined ||
      args.dcloudAppId !== undefined ||
      args.companyName !== undefined ||
      args.icpNumber !== undefined ||
      args.contactEmail !== undefined ||
      args.cleanDemo !== undefined,
  );
}

// Only explicit flags override the catalog. Never look up arbitrary IDs on args.
export function deliveryChoices(args: ParsedCliArgs, metadata: MetadataResponse) {
  const overrides = new Map([
    ['dockerCompose', args.dockerCompose],
    ['dockerfile', args.dockerfile],
    ['githubCi', args.githubCi],
  ]);
  const defaults = metadata.defaults.deliveryOptions;
  return metadata.deliveryOptions.map(({ id, default: fallback }) => {
    const override = overrides.get(id);
    const initial = Object.hasOwn(defaults, id) ? defaults[id] : fallback;
    return { id, specified: override !== undefined, enabled: override ?? initial ?? false };
  });
}

export function buildGenerateRequest(
  args: ParsedCliArgs,
  metadata: MetadataResponse,
  locale: Locale,
): { request: GenerateRequest; targetDir: string; notices: string[] } {
  const defaults = metadata.defaults;
  const notices: string[] = [];

  const defaultType =
    metadata.projectTypes.find((pt) => pt.default && !isProjectTypePlanned(pt))?.id ||
    defaults.projectType ||
    'fullstack';

  const projectType = args.projectType ?? defaultType;
  const pt = findProjectType(metadata, projectType);
  const isMobileOnly = pt ? Boolean(pt.supportsAppOptions && !pt.supportsAppAddon && !pt.supportsDatabase) : projectType === 'mobile-app';

  const derivedSlug = deriveSlugFromTargetDir(args.targetDir);

  const includeApp = args.includeApp ?? defaults.includeApp ?? false;
  const appActive = pt ? supportsAppFields(pt, includeApp) : isMobileOnly || includeApp;

  const defaultApp = defaults.appOptions;
  const appSlug = appSlugForRequest(args.appSlug ?? (isMobileOnly ? args.artifactId ?? derivedSlug : undefined) ?? defaultApp.appSlug, metadata);
  const appName = args.appName ?? (isMobileOnly ? args.name : undefined) ?? defaultApp.appName;

  const artifactId = isMobileOnly
    ? (args.artifactId ?? appSlug)
    : (args.artifactId ?? derivedSlug ?? defaults.artifactId);

  const groupId = args.groupId ?? defaults.groupId;
  const name = args.name ?? (isMobileOnly ? appName : artifactId);
  const description = args.description ?? pickText(defaults.description, locale);
  const version = trimInput(args.versionStr ?? '') || defaults.version;
  const baseDir = args.baseDir || artifactId;
  const packageName = trimInput(args.packageName ?? '') || derivePackageName(groupId, artifactId);
  const bizPackage = trimInput(args.bizPackage ?? defaults.bizPackage ?? '');

  const request: GenerateRequest = {
    projectType,
    artifactId,
    name,
    description,
    baseDir,
  };

  if (!isMobileOnly) {
    request.groupId = groupId;
    request.version = version;
    request.packageName = packageName;
  }

  if (pt?.supportsBizPackage || args.bizPackage !== undefined) {
    request.bizPackage = bizPackage;
  }

  if (pt?.supportsDatabase || args.database !== undefined) {
    request.database = args.database ?? defaults.database;
  }

  if (pt?.supportsModules || args.modules !== undefined) {
    request.modules = args.modules ?? [...(defaults.modules ?? [])];
  }

  if (pt?.supportsStarters || args.startersExplicit) {
    request.starters = args.startersExplicit
      ? [...(args.starters ?? [])]
      : [...(defaults.starters ?? [])];
  }

  if (pt?.supportsAppAddon || args.includeApp !== undefined) {
    request.includeApp = includeApp;
  }

  if (appActive || hasAnyAppFlag(args)) {
    const appOptions: AppOptions = {
      appName,
      appSlug,
      adapter: args.appAdapter ?? defaultApp.adapter,
      apiBaseUrl: args.appApiUrl ?? defaultApp.apiBaseUrl,
      wxAppId: args.wxAppId ?? defaultApp.wxAppId,
      harmonyBundleName: args.harmonyBundleName ?? defaultApp.harmonyBundleName,
      dcloudAppId: args.dcloudAppId ?? defaultApp.dcloudAppId,
      companyName: args.companyName ?? defaultApp.companyName,
      icpNumber: args.icpNumber ?? defaultApp.icpNumber,
      contactEmail: args.contactEmail ?? defaultApp.contactEmail,
      cleanDemo: args.cleanDemo ?? defaultApp.cleanDemo,
    };
    request.appOptions = appOptions;
  }

  if (
    pt?.supportsDeliveryOptions ||
    args.dockerCompose !== undefined ||
    args.dockerfile !== undefined ||
    args.githubCi !== undefined
  ) {
    request.deliveryOptions = Object.fromEntries(
      deliveryChoices(args, metadata).map(({ id, enabled }) => [id, enabled]),
    );
  }

  // Infra services: preserve explicit --infra values so validation catches unknown/inapplicable IDs;
  // otherwise sanitize metadata defaults against active projectType, starters, and dockerCompose.
  if (args.infraServices !== undefined) {
    if (args.infraServices.length > 0) {
      request.infraServices = [...args.infraServices];
    }
  } else {
    const dockerComposeEnabled =
      request.deliveryOptions?.dockerCompose ?? defaults.deliveryOptions.dockerCompose;
    const defaultInfra = sanitizeInfraServices(
      defaults.infraServices,
      metadata,
      projectType,
      request.starters ?? [],
      dockerComposeEnabled,
    );
    if (defaultInfra.length > 0) {
      request.infraServices = defaultInfra;
    }
  }

  // Forward optional port overrides only when server metadata advertises them.
  const supportsBackendPort = Boolean(
    (metadata.fields && 'backendPort' in metadata.fields) ||
      defaults.backendPort !== undefined,
  );
  const supportsFrontendPort = Boolean(
    (metadata.fields && 'frontendPort' in metadata.fields) ||
      defaults.frontendPort !== undefined,
  );

  if (args.backendPort !== undefined) {
    if (supportsBackendPort) {
      request.backendPort = args.backendPort;
    } else {
      notices.push(
        t(
          locale,
          `当前服务端元数据未开放 --backend-port 覆盖（已忽略 ${args.backendPort}，生成后可在配置文件调整）。`,
          `Server metadata does not expose --backend-port override (ignored ${args.backendPort}; adjust in generated config).`,
        ),
      );
    }
  }
  if (args.frontendPort !== undefined) {
    if (supportsFrontendPort) {
      request.frontendPort = args.frontendPort;
    } else {
      notices.push(
        t(
          locale,
          `当前服务端元数据未开放 --frontend-port 覆盖（已忽略 ${args.frontendPort}，生成后可在 .env 调整）。`,
          `Server metadata does not expose --frontend-port override (ignored ${args.frontendPort}; adjust in generated .env).`,
        ),
      );
    }
  }

  const targetDir = args.targetDir ?? baseDir;
  return { request, targetDir, notices };
}

function compilePattern(pattern: string | null | undefined, fallback: RegExp): RegExp {
  if (!pattern) return fallback;
  try {
    return new RegExp(pattern);
  } catch {
    return fallback;
  }
}

// Check the raw authority before URL can canonicalize empty ports, userinfo or IPv4 shorthand.
export function parseAppApiUrl(value: string) {
  const match = /^(https?:\/\/([a-zA-Z0-9.-]+)(?::([0-9]+))?)(\/[^?#]*)?$/.exec(value);
  if (!match || /[\s\\[\]]|%(?![0-9a-fA-F]{2})/.test(value) || CONTROL_CHARS.test(value)) return null;
  const [, authority, host, port] = match;
  if (!host || (port !== undefined && (Number(port) < 1 || Number(port) > 65535))) return null;
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split('.');
    if (octets.length !== 4 || octets.some((s) => !/^(0|[1-9]\d{0,2})$/.test(s) || Number(s) > 255)) return null;
  } else {
    const labels = host.replace(/\.$/, '').split('.');
    if (labels.some((s) => !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(s))) return null;
    if (labels.length > 1 && !/^[a-zA-Z]/.test(labels.at(-1)!)) return null;
  }
  try {
    // URI.resolve collapses literal dot segments and repeated separators, but never encoded dots.
    const base = value.replace(/\/+$/, '');
    const path = (match[4] ?? '').replace(/\/+$/, '');
    const parts: string[] = [];
    let parents = 0;
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (parts.length) parts.pop();
        else parents++;
      } else {
        parts.push(part.replaceAll('%', '%25'));
      }
    }
    const directory = new URL(authority + '/' + (parts.length ? parts.join('/') + '/' : ''));
    const join = (segment: string) => authority + '/..'.repeat(parents)
      + new URL(segment, directory).pathname.replaceAll('%25', '%');
    return {
      host,
      base,
      restBaseUrl: path.endsWith('/api') ? base : join('api'),
      shareBaseUrl: join('share'),
    };
  } catch {
    return null;
  }
}

export function normalizeAppSlug(slug: string): string {
  return slug.trim().replace(/-+/g, '-').replace(/-$/, '');
}

// Null or omission selects catalog defaults. Empty apiBaseUrl deliberately keeps upstream config.
export function resolveRequestFields(req: GenerateRequest, meta: MetadataResponse) {
  const d = meta.defaults;
  const mobile = req.projectType === 'mobile-app';
  const app = req.appOptions;
  const appOptions = { ...d.appOptions };
  for (const key of Object.keys(appOptions) as (keyof AppOptions)[]) {
    const raw = app?.[key];
    if (typeof raw === 'string' && key !== 'cleanDemo') {
      appOptions[key] = key === 'apiBaseUrl' ? raw : raw.trim();
    }
  }
  appOptions.cleanDemo = app?.cleanDemo ?? d.appOptions.cleanDemo;
  appOptions.adapter ||= d.appOptions.adapter;
  appOptions.appSlug = normalizeAppSlug(appOptions.appSlug);
  const groupId = mobile ? '' : req.groupId?.trim() ?? d.groupId;
  const artifactId = req.artifactId?.trim() ?? (mobile ? appOptions.appSlug : d.artifactId);
  const packageName = req.packageName?.trim() || (mobile ? '' : derivePackageName(groupId, artifactId));
  return {
    groupId,
    artifactId,
    name: req.name?.trim() ?? (mobile ? appOptions.appName : artifactId || d.name),
    version: req.version?.trim() || d.version,
    baseDir: req.baseDir || artifactId,
    packageName,
    bizPackage: req.bizPackage?.trim() ?? d.bizPackage ?? '',
    appOptions,
  };
}

// Preserve invalid input so normalization cannot hide a length or syntax error.
export function appSlugForRequest(raw: string, metadata: MetadataResponse): string {
  const rule = metadata.appOptions?.fields.find((f) => f.id === 'appSlug');
  const slug = trimInput(raw);
  if (CONTROL_CHARS.test(slug) || (rule?.maxLength && slug.length > rule.maxLength)
    || (rule?.pattern && !compilePattern(rule.pattern, /.*/).test(slug))) return raw;
  return normalizeAppSlug(slug);
}

export function validateJavaPackage(
  field: 'packageName' | 'bizPackage',
  value: string,
  metadata: MetadataResponse,
  locale: Locale,
): ValidationIssue | undefined {
  const rule = metadata.fields?.[field];
  const max = rule?.maxLength ?? 120;
  if (value.length > max) {
    return {
      field,
      reason: 'maxLength',
      message: t(locale, `${field} 长度不能超过 ${max}`, `${field} must be at most ${max} characters`),
    };
  }
  if (!compilePattern(rule?.pattern, DEFAULT_PATTERNS[field]).test(value)) {
    return {
      field,
      reason: 'pattern',
      message: t(locale, `${field} 格式不正确：${value}`, `Invalid ${field}: ${value}`),
    };
  }
  const root = value.split('.')[0]!;
  if ((rule?.prohibitedRootPackages ?? ['java']).includes(root)) {
    return {
      field,
      reason: 'prohibitedRootPackage',
      message: t(locale, `${field} 不能使用 JVM 禁止的根包 "${root}" 或其子包`,
        `${field} must not use the JVM-prohibited root package "${root}" or its subpackages.`),
    };
  }
  const keyword = findJavaKeywordInPackage(value);
  if (keyword) {
    return {
      field,
      reason: 'keyword',
      message: t(locale, `${field} 不能包含 Java 关键字：${keyword}`, `${field} must not contain Java keyword: ${keyword}`),
    };
  }
}

export function validateGenerateRequest(
  request: GenerateRequest,
  metadata: MetadataResponse,
  locale: Locale,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const fields = metadata.fields ?? {};
  const controls = controlFields(request);
  if (controls.length) return controls.map((field) => ({
    field,
    reason: 'pattern',
    message: t(locale, `${field} 不能包含控制字符`, `${field} must not contain control characters`),
  }));
  const resolved = resolveRequestFields(request, metadata);

  const pt = findProjectType(metadata, request.projectType);
  if (!pt) {
    issues.push({
      field: 'projectType',
      reason: 'unsupported',
      message: t(
        locale,
        `不支持的工程形态：${request.projectType}`,
        `Unsupported projectType: ${request.projectType}`,
      ),
    });
    return issues;
  }
  if (isProjectTypePlanned(pt)) {
    issues.push({
      field: 'projectType',
      reason: 'comingSoon',
      message: t(
        locale,
        `工程形态 "${request.projectType}" 尚在规划中（comingSoon），暂不可生成`,
        `Project type "${request.projectType}" is planned (comingSoon) and not yet available`,
      ),
    });
    return issues;
  }

  const isMobileOnly = Boolean(pt.supportsAppOptions && !pt.supportsAppAddon && !pt.supportsDatabase);

  // groupId
  if (!isMobileOnly) {
    const gRule = fields.groupId;
    const groupId = resolved.groupId;
    const gPattern = compilePattern(gRule?.pattern, DEFAULT_PATTERNS.groupId);
    const gMax = gRule?.maxLength ?? 100;
    if (!groupId) {
      issues.push({
        field: 'groupId',
        reason: 'required',
        message: t(locale, 'groupId 不能为空', 'groupId is required'),
      });
    } else if (groupId.length > gMax) {
      issues.push({
        field: 'groupId',
        reason: 'maxLength',
        message: t(locale, `groupId 长度不能超过 ${gMax}`, `groupId must be at most ${gMax} characters`),
      });
    } else if (!gPattern.test(groupId)) {
      issues.push({
        field: 'groupId',
        reason: 'pattern',
        message: t(locale, `groupId 格式不正确：${groupId}`, `Invalid groupId format: ${groupId}`),
      });
    }
  }

  // artifactId
  {
    const aRule = fields.artifactId;
    const artifactId = resolved.artifactId;
    const aPattern = compilePattern(aRule?.pattern, DEFAULT_PATTERNS.artifactId);
    const aMax = aRule?.maxLength ?? 50;
    if (!artifactId) {
      issues.push({
        field: 'artifactId',
        reason: 'required',
        message: t(locale, 'artifactId 不能为空', 'artifactId is required'),
      });
    } else if (artifactId.length > aMax) {
      issues.push({
        field: 'artifactId',
        reason: 'maxLength',
        message: t(locale, `artifactId 长度不能超过 ${aMax}`, `artifactId must be at most ${aMax} characters`),
      });
    } else if (!aPattern.test(artifactId)) {
      issues.push({
        field: 'artifactId',
        reason: 'pattern',
        message: t(locale, `artifactId 格式不正确：${artifactId}`, `Invalid artifactId format: ${artifactId}`),
      });
    }
  }

  // name
  const name = resolved.name;
  const nameMax = fields.name?.maxLength ?? 50;
  if (!name.trim()) {
    issues.push({
      field: 'name',
      reason: 'required',
      message: t(locale, '项目名称不能为空', 'name is required'),
    });
  } else if (name.length > nameMax) {
    issues.push({
      field: 'name',
      reason: 'maxLength',
      message: t(locale, `项目名称长度不能超过 ${nameMax}`, `name must be at most ${nameMax} characters`),
    });
  }

  // description
  if (request.description) {
    const descMax = fields.description?.maxLength ?? 200;
    if (request.description.trim().length > descMax) {
      issues.push({
        field: 'description',
        reason: 'maxLength',
        message: t(locale, `项目简介长度不能超过 ${descMax}`, `description must be at most ${descMax} characters`),
      });
    }
  }

  // version
  const version = resolved.version;
  if (!isMobileOnly) {
    const vPattern = compilePattern(fields.version?.pattern, DEFAULT_PATTERNS.version);
    if (!vPattern.test(version)) {
      issues.push({
        field: 'version',
        reason: 'pattern',
        message: t(locale, `版本号格式不正确：${version}`, `Invalid version format: ${version}`),
      });
    }
  }

  const { baseDir } = resolved;
  const invalidPath = baseDir.includes('..') || baseDir.includes('/') || baseDir.includes('\\') || baseDir.startsWith('.');
  const maxLength = fields.baseDir?.maxLength ?? 64;
  const reason = !baseDir ? 'required' : invalidPath ? 'invalidPath' : baseDir.length > maxLength ? 'maxLength'
    : !compilePattern(fields.baseDir?.pattern, DEFAULT_PATTERNS.baseDir).test(baseDir) ? 'pattern' : null;
  if (reason) {
    issues.push({
      field: 'baseDir',
      reason,
      message: t(locale, `baseDir 必须是合法的单层目录名（最多 ${maxLength} 个字符）`,
        `baseDir must be a valid single directory name (max ${maxLength} characters)`),
    });
  }

  if (!isMobileOnly) {
    const issue = validateJavaPackage('packageName', resolved.packageName, metadata, locale);
    if (issue) issues.push(issue);
  }

  const { bizPackage } = resolved;
  if (!isMobileOnly && bizPackage) {
    const issue = validateJavaPackage('bizPackage', bizPackage, metadata, locale);
    if (issue) issues.push(issue);
  }

  // database
  if (pt.supportsDatabase) {
    const db = request.database?.trim() ?? metadata.defaults.database;
    const validDbs = new Set(metadata.databases.map((d) => d.id));
    if (!db || !validDbs.has(db)) {
      issues.push({
        field: 'database',
        reason: 'unsupported',
        message: t(
          locale,
          `不支持的数据库方言：${db ?? '(空)'}，可选值：${[...validDbs].join(', ')}`,
          `Unsupported database dialect: ${db ?? '(empty)'}. Valid options: ${[...validDbs].join(', ')}`,
        ),
      });
    }
  }

  // modules
  if (request.modules && request.modules.length > 0) {
    if (!pt.supportsModules) {
      issues.push({
        field: 'modules',
        reason: 'notApplicable',
        message: t(
          locale,
          `工程形态 "${pt.id}" 不支持 --modules 选项`,
          `Project type "${pt.id}" does not support --modules`,
        ),
      });
    } else {
      const validModules = new Set(metadata.modules.map((m) => m.id));
      for (const m of request.modules) {
        if (!validModules.has(m)) {
          issues.push({
            field: 'modules',
            reason: 'unknown',
            message: t(
              locale,
              `未知模块：${m}，可选值：${[...validModules].join(', ')}`,
              `Unknown module: ${m}. Valid options: ${[...validModules].join(', ')}`,
            ),
          });
        }
      }
    }
  }

  // starters
  if (request.starters && request.starters.length > 0) {
    if (!pt.supportsStarters) {
      issues.push({
        field: 'starters',
        reason: 'notApplicable',
        message: t(
          locale,
          `工程形态 "${pt.id}" 不支持 --starters 选项`,
          `Project type "${pt.id}" does not support --starters`,
        ),
      });
    } else {
      const validStarters = new Set(metadata.starters.map((s) => s.id));
      for (const s of request.starters) {
        if (!validStarters.has(s)) {
          issues.push({
            field: 'starters',
            reason: 'unknown',
            message: t(
              locale,
              `未知 Starter：${s}，可选值：${[...validStarters].join(', ')}`,
              `Unknown starter: ${s}. Valid options: ${[...validStarters].join(', ')}`,
            ),
          });
        }
      }
    }
  }

  // infraServices
  if (request.infraServices && request.infraServices.length > 0) {
    const catalogInfra = metadata.infraServices ?? [];
    const infraById = new Map(catalogInfra.map((item) => [item.id, item]));
    if (!pt.supportsInfraServices) {
      issues.push({
        field: 'infraServices',
        reason: 'notApplicable',
        message: t(
          locale,
          `工程形态 "${pt.id}" 不支持 --infra 选项`,
          `Project type "${pt.id}" does not support --infra`,
        ),
      });
    } else {
      let hasUnknown = false;
      for (const id of request.infraServices) {
        if (!infraById.has(id)) {
          hasUnknown = true;
          issues.push({
            field: 'infraServices',
            reason: 'unknown',
            message: t(
              locale,
              `未知本地容器服务：${id}，可选值：${catalogInfra.map((s) => s.id).join(', ')}`,
              `Unknown infra service: ${id}. Valid options: ${catalogInfra.map((s) => s.id).join(', ')}`,
            ),
          });
        }
      }
      if (!hasUnknown) {
        const dockerComposeEnabled =
          request.deliveryOptions?.dockerCompose ?? metadata.defaults.deliveryOptions.dockerCompose;
        if (pt.supportsDeliveryOptions && !dockerComposeEnabled) {
          issues.push({
            field: 'infraServices',
            reason: 'notApplicable',
            message: t(
              locale,
              '已关闭 Docker Compose（--no-docker-compose），无法启用 --infra 本地容器服务',
              '--infra local container services require Docker Compose (remove --no-docker-compose)',
            ),
          });
        } else {
          const selectedStarters = request.starters ?? [];
          for (const id of request.infraServices) {
            const spec = infraById.get(id)!;
            const typeAllowed = spec.projectTypes.includes(pt.id);
            const missingStarters = (spec.requiresStarters ?? []).filter(
              (reqStarter) => !selectedStarters.includes(reqStarter),
            );
            if (!typeAllowed) {
              issues.push({
                field: 'infraServices',
                reason: 'notApplicable',
                message: t(
                  locale,
                  `本地容器服务 "${id}" 不适用于工程形态 "${pt.id}"（仅支持：${spec.projectTypes.join(', ')}）`,
                  `Infra service "${id}" is not applicable to projectType "${pt.id}" (supported: ${spec.projectTypes.join(', ')})`,
                ),
              });
            } else if (missingStarters.length > 0) {
              issues.push({
                field: 'infraServices',
                reason: 'notApplicable',
                message: t(
                  locale,
                  `本地容器服务 "${id}" 需要同时启用 Starter：${missingStarters.join(', ')}`,
                  `Infra service "${id}" requires starter(s): ${missingStarters.join(', ')}`,
                ),
              });
            }
          }
        }
      }
    }
  }

  // includeApp
  if (request.includeApp && !pt.supportsAppAddon) {
    issues.push({
      field: 'includeApp',
      reason: 'notApplicable',
      message: t(
        locale,
        `工程形态 "${pt.id}" 不支持附带 mugsun-app（--include-app）`,
        `Project type "${pt.id}" does not support --include-app`,
      ),
    });
  }

  // appOptions
  if (supportsAppFields(pt, Boolean(request.includeApp))) {
    const appOpts = resolved.appOptions;
    const appFields = metadata.appOptions?.fields ?? [];
    for (const f of appFields) {
      if (f.type === 'boolean') continue;
      const rawVal = appOpts[f.id as keyof AppOptions];
      const val = f.id === 'appSlug' && request.appOptions?.appSlug != null
        ? request.appOptions.appSlug.trim() : typeof rawVal === 'string' ? rawVal : '';
      const fieldPath = `appOptions.${f.id}`;

      if (f.required && !val.trim()) {
        issues.push({
          field: fieldPath,
          reason: 'required',
          message: t(
            locale,
            `${pickText(f.name, locale)} 不能为空`,
            `${pickText(f.name, locale)} is required`,
          ),
        });
        continue;
      }

      if (!val) continue;

      if (f.maxLength && val.length > f.maxLength) {
        issues.push({
          field: fieldPath,
          reason: 'maxLength',
          message: t(
            locale,
            `${fieldPath} 长度不能超过 ${f.maxLength}`,
            `${fieldPath} must be at most ${f.maxLength} characters`,
          ),
        });
        continue;
      }

      if (f.type === 'enum' && f.values && f.values.length > 0) {
        const allowed = new Set(f.values.map((v) => v.id));
        if (!allowed.has(val)) {
          issues.push({
            field: fieldPath,
            reason: 'unsupported',
            message: t(
              locale,
              `不支持的 ${fieldPath}：${val}（可选：${[...allowed].join(', ')}）`,
              `Unsupported ${fieldPath}: ${val} (allowed: ${[...allowed].join(', ')})`,
            ),
          });
        }
        continue;
      }

      if (f.id === 'apiBaseUrl') {
        if ((f.pattern && !compilePattern(f.pattern, /.*/).test(val)) || !parseAppApiUrl(val)) {
          issues.push({
            field: fieldPath,
            reason: 'pattern',
            message: t(
              locale,
              '生产接口地址须使用 HTTP(S)、合法主机和 1–65535 端口，不能含凭据、查询串或片段。',
              'Use HTTP(S), a valid host and an optional port from 1 to 65535. Omit credentials, query and fragment.',
            ),
          });
        }
        continue;
      }

      if (f.pattern) {
        const re = compilePattern(f.pattern, /.*/);
        if (!re.test(val) || (f.id === 'appSlug' && !re.test(appOpts.appSlug))) {
          issues.push({
            field: fieldPath,
            reason: 'pattern',
            message: t(
              locale,
              `${fieldPath} 格式不正确：${val}`,
              `Invalid format for ${fieldPath}: ${val}`,
            ),
          });
          continue;
        }
      }

      if (f.forbiddenPrefix && val.toLowerCase().startsWith(f.forbiddenPrefix.toLowerCase())) {
        issues.push({
          field: fieldPath,
          reason: 'forbiddenPrefix',
          message: t(
            locale,
            `${fieldPath} 禁止以 "${f.forbiddenPrefix}" 开头`,
            `${fieldPath} must not start with "${f.forbiddenPrefix}"`,
          ),
        });
      }
    }
  }

  return issues;
}

/**
 * Compute non-blocking conflict and guidance warnings purely from server metadata.
 */
export function computeWarnings(
  request: GenerateRequest,
  metadata: MetadataResponse,
): PreviewWarning[] {
  const warnings: PreviewWarning[] = [];
  const pt = findProjectType(metadata, request.projectType);
  if (!pt) return warnings;

  const db = metadata.databases.find((d) => d.id === request.database);
  const modules = request.modules ?? [];
  const starters = request.starters ?? [];
  const infraServices = request.infraServices ?? [];
  const artifactId = request.artifactId || metadata.defaults.artifactId;

  // 1. TRACK_UNSUPPORTED_DATABASE
  if (pt.supportsModules && modules.includes('track') && db && db.trackSupported === false) {
    warnings.push({
      code: 'TRACK_UNSUPPORTED_DATABASE',
      severity: 'warning',
      field: 'modules',
      message: {
        zh: `所选数据库方言（${db.name.zh}）不原生支持埋点库：生成器将保留 mugsun-boot-track 并默认置 MUGSUN_TRACK_ENABLED=false，可后续通过 TRACK_JDBC_URL 指向独立 PostgreSQL/MySQL。`,
        en: `Selected database (${db.name.en}) does not natively support Track DB: mugsun-boot-track is kept with MUGSUN_TRACK_ENABLED=false by default; point TRACK_JDBC_URL to a dedicated PostgreSQL/MySQL instance if needed.`,
      },
    });
  }

  // 2. FLYWAY_MANUAL_INIT_REQUIRED
  if (pt.supportsModules && db && db.initScriptRequired) {
    const hintZh = db.initCommandHint?.zh ? ` ${db.initCommandHint.zh}` : '';
    const hintEn = db.initCommandHint?.en ? ` ${db.initCommandHint.en}` : '';
    warnings.push({
      code: 'FLYWAY_MANUAL_INIT_REQUIRED',
      severity: 'warning',
      field: 'database',
      message: {
        zh: `${db.name.zh} 已自动设置 spring.flyway.enabled=false，首次启动前须手工导入基线 SQL。${hintZh}`,
        en: `${db.name.en} sets spring.flyway.enabled=false by default; initialize the baseline SQL manually before first start.${hintEn}`,
      },
    });
  }

  // Older servers do not include the feature matrix.
  if (pt.supportsModules && db) {
    const support = db.featureSupport;
    const gis = modules.includes('gis') && (support ? support.gis === 'fallback' : db.id !== 'postgresql');
    const ai = modules.includes('ai') && (support ? support.aiVector === 'fallback' : db.id !== 'postgresql');
    if (gis || ai) {
      warnings.push({
        code: 'DIALECT_EXTENSION_FALLBACK',
        severity: 'info',
        field: 'database',
        message: {
          zh: [
            gis && 'GIS 空间查询回落到 Java 计算，不提供 PostGIS MVT 矢量瓦片。',
            ai && 'AI 知识库缺少 pgvector，向量检索回落到关键词检索或外置向量库。',
          ].filter(Boolean).join(''),
          en: [
            gis && 'GIS spatial queries use Java calculations without PostGIS MVT tiles.',
            ai && 'AI vector search falls back to keywords or an external vector store without pgvector.',
          ].filter(Boolean).join(' '),
        },
      });
    }
  }

  // 4-6. Starter service guidance warnings (metadata-driven via requiresDatabase/Redis/Nacos)
  if (pt.supportsStarters && starters.length > 0) {
    const selectedStarterMeta = starters
      .map((id) => metadata.starters.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    if (selectedStarterMeta.some((s) => s.requiresDatabase)) {
      warnings.push({
        code: 'STARTER_DATABASE_TEST_H2',
        severity: 'info',
        field: 'starters',
        message: {
          zh: '已选 Starter 依赖数据源：生成器会自动引入测试期 H2 内存库与 application-test.yml，确保离线 mvn test 绿灯。',
          en: 'Selected starters require a DataSource: generator adds test-scoped H2 and application-test.yml so offline mvn test passes.',
        },
      });
    }

    if (selectedStarterMeta.some((s) => s.requiresRedis)) {
      warnings.push({
        code: 'STARTER_REDIS_DEV_FALLBACK',
        severity: 'info',
        field: 'starters',
        message: {
          zh: '已选缓存 Starter（cache）：测试配置已自动开启 dev-fallback-mode=mock 与 @ActiveProfiles("test")，无 Redis 也可通过测试。',
          en: 'Cache starter selected: test profile sets dev-fallback-mode=mock with @ActiveProfiles("test") so tests pass without Redis.',
        },
      });
    }

    if (selectedStarterMeta.some((s) => s.requiresNacos)) {
      warnings.push({
        code: 'STARTER_CLOUD_OFFLINE_TEST',
        severity: 'info',
        field: 'starters',
        message: {
          zh: '已选云原生 Starter（cloud）：测试配置已自动关闭 Nacos 服务发现与 Sentinel，确保离线 mvn test 通过。',
          en: 'Cloud starter selected: test profile disables Nacos discovery and Sentinel for offline mvn test.',
        },
      });
    }
  }

  // 7-9. Optional local container service guidance notices
  if (infraServices.includes('powerjob')) {
    warnings.push({
      code: 'POWERJOB_APP_INIT_REQUIRED',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: `已编排 PowerJob 5（:7700）并仅在本地开发段开启 Worker 与延迟建连（不会阻塞启动）；请首次访问 http://127.0.0.1:7700 或在管理台「任务服务」登记应用名 ${artifactId}。`,
        en: `PowerJob 5 (:7700) is included with local-dev Worker lazy connect enabled so startup never blocks; register app ${artifactId} at http://127.0.0.1:7700 or via Admin Job Servers.`,
      },
    });
  }
  if (infraServices.includes('minio')) {
    warnings.push({
      code: 'MINIO_ADMIN_ENABLE_REQUIRED',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: '已编排 RustFS 对象存储（S3 / MinIO 兼容，API :9000 / 控制台 :9001/rustfs/console/index.html）、自动建桶 mugsun 并预放行本地开发探测白名单；默认存储仍保留本地磁盘，请在管理台「存储配置」新增并启用切换上传。',
        en: 'RustFS (S3 / MinIO-compatible on :9000, console :9001/rustfs/console/index.html) auto-creates bucket mugsun and whitelists local dev probe hosts; default storage stays local disk until enabled in Admin Storage Settings.',
      },
    });
  }
  if (infraServices.includes('observability')) {
    warnings.push({
      code: 'OBSERVABILITY_MEMORY_NOTICE',
      severity: 'info',
      field: 'infraServices',
      message: {
        zh: '已引入 5 容器可观测套件（Grafana :3000 / Prometheus / Tempo / Loki / Alloy，约占 1.5 GB 内存），scripts/init-env.sh 会自动生成 Grafana 口令；Prometheus 抓取应用指标需按 prometheus.yml 配置监控令牌。',
        en: 'Includes the 5-container observability stack (~1.5 GB RAM; Grafana :3000 password generated by scripts/init-env.sh). Traces and logs work immediately; Prometheus app scraping requires a bearer token per prometheus.yml.',
      },
    });
  }

  return warnings;
}
