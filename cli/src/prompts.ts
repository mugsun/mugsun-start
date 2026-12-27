import * as clack from '@clack/prompts';
import pc from 'picocolors';
import { pickText, t } from './i18n.js';
import type {
  AppOptions,
  DeliveryOptions,
  GenerateRequest,
  Locale,
  MetadataProjectType,
  MetadataResponse,
  ParsedCliArgs,
} from './types.js';
import {
  computeWarnings,
  derivePackageName,
  deriveSlugFromTargetDir,
  findJavaKeywordInPackage,
  findProjectType,
  getApplicableInfraServices,
  isProjectTypePlanned,
  sanitizeInfraServices,
  supportsAppFields,
} from './validation.js';
import { formatWarnings } from './render.js';

export class UserCancelledError extends Error {
  readonly exitCode = 130;

  constructor(message: string) {
    super(message);
    this.name = 'UserCancelledError';
  }
}

export interface InteractiveResult {
  request: GenerateRequest;
  targetDir: string;
}

export type PromptWizardFn = (
  args: ParsedCliArgs,
  metadata: MetadataResponse,
  locale: Locale,
) => Promise<InteractiveResult>;

function unwrapPrompt<T>(value: T | symbol, locale: Locale): T {
  if (clack.isCancel(value)) {
    clack.cancel(t(locale, '已取消操作。', 'Operation cancelled.'));
    throw new UserCancelledError(t(locale, '用户取消了交互操作', 'Cancelled by user'));
  }
  return value;
}

function isSourceReadyForType(
  pt: MetadataProjectType,
  sourcesReady: Record<string, boolean> | undefined,
): boolean {
  if (!sourcesReady || !pt.sourcesRequired || pt.sourcesRequired.length === 0) {
    return true;
  }
  return pt.sourcesRequired.every((src) => sourcesReady[src] !== false);
}

export async function runInteractiveWizard(
  args: ParsedCliArgs,
  metadata: MetadataResponse,
  locale: Locale,
): Promise<InteractiveResult> {
  const defaults = metadata.defaults;

  clack.intro(
    pc.bgYellow(
      pc.black(
        ` create-mugsun · catalog v${metadata.catalogVersion} (Spring Boot ${metadata.platform.springBootVersion}) `,
      ),
    ),
  );

  // 1. Project Type (dynamically populated from metadata.projectTypes)
  const activeTypes = metadata.projectTypes.filter((pt) => !isProjectTypePlanned(pt));
  const plannedTypes = metadata.projectTypes.filter((pt) => isProjectTypePlanned(pt));

  if (plannedTypes.length > 0) {
    const plannedNames = plannedTypes
      .map((pt) => `${pt.id} (${pickText(pt.name, locale)})`)
      .join(', ');
    clack.log.info(
      pc.dim(
        t(
          locale,
          `规划中扩展位：${plannedNames}`,
          `Planned extensions: ${plannedNames}`,
        ),
      ),
    );
  }

  let projectTypeId = args.projectType;
  if (!projectTypeId) {
    const defaultType =
      activeTypes.find((pt) => pt.default)?.id ?? activeTypes[0]?.id ?? defaults.projectType;
    projectTypeId = unwrapPrompt(
      await clack.select({
        message: t(locale, '选择工程形态', 'Select project type'),
        initialValue: defaultType,
        options: activeTypes.map((pt) => {
          const ready = isSourceReadyForType(pt, metadata.sourcesReady);
          const hint = ready
            ? pickText(pt.description, locale)
            : t(
                locale,
                `[服务端源码未就绪] ${pickText(pt.description, locale)}`,
                `[server sources not ready] ${pickText(pt.description, locale)}`,
              );
          return {
            value: pt.id,
            label: pickText(pt.name, locale),
            hint,
          };
        }),
      }),
      locale,
    );
  }

  const pt = findProjectType(metadata, projectTypeId);
  if (!pt) {
    throw new Error(`Unknown projectType: ${projectTypeId}`);
  }

  const isMobileOnly = Boolean(
    pt.supportsAppOptions && !pt.supportsAppAddon && !pt.supportsDatabase,
  );
  const derivedSlug = deriveSlugFromTargetDir(args.targetDir);

  let groupId: string | undefined;
  let artifactId: string;
  let name: string;
  let packageName: string | undefined;
  let bizPackage = args.bizPackage ?? defaults.bizPackage ?? '';

  // 2. Identity & coordinates
  if (!isMobileOnly) {
    artifactId =
      args.artifactId ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '项目标识（artifactId / 目录名）', 'Project artifactId / directory'),
          initialValue: derivedSlug ?? defaults.artifactId,
          placeholder: defaults.artifactId,
          validate: (val) => {
            if (!val?.trim()) return t(locale, '不能为空', 'Required');
            if (!/^[a-z][a-z0-9-]*$/.test(val.trim())) {
              return t(locale, '仅支持小写字母、数字和连字符，且以字母开头', 'Lowercase letters, digits and hyphens, starting with a letter');
            }
            if (val.trim().length > 50) return t(locale, '最多 50 字符', 'Max 50 characters');
            return undefined;
          },
        }),
        locale,
      ).trim();

    groupId =
      args.groupId ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, 'Maven Group ID', 'Maven Group ID'),
          initialValue: defaults.groupId,
          placeholder: defaults.groupId,
          validate: (val) => {
            if (!val?.trim()) return t(locale, '不能为空', 'Required');
            if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(val.trim())) {
              return t(locale, '格式如 com.acme', 'Must look like com.acme');
            }
            return undefined;
          },
        }),
        locale,
      ).trim();

    name =
      args.name ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '项目展示名', 'Project display name'),
          initialValue: artifactId,
          validate: (val) => (!val?.trim() ? t(locale, '不能为空', 'Required') : undefined),
        }),
        locale,
      ).trim();

    if (pt.supportsStarters) {
      const derivedPkg = derivePackageName(groupId, artifactId);
      packageName =
        args.packageName ??
        unwrapPrompt(
          await clack.text({
            message: t(locale, 'Java 基础包名（packageName）', 'Java base package'),
            initialValue: derivedPkg,
            validate: (val) => {
              const v = val?.trim() ?? '';
              if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/.test(v)) {
                return t(locale, '非法 Java 包名格式', 'Invalid Java package format');
              }
              const kw = findJavaKeywordInPackage(v);
              if (kw) {
                return t(locale, `包名不能包含 Java 关键字：${kw}`, `Package must not contain Java keyword: ${kw}`);
              }
              return undefined;
            },
          }),
          locale,
        ).trim();
    } else {
      packageName = args.packageName ?? derivePackageName(groupId, artifactId);
    }

    if (pt.supportsBizPackage && args.bizPackage === undefined) {
      bizPackage = unwrapPrompt(
        await clack.text({
          message: t(
            locale,
            '独立业务扩展包名（可选，留空跳过，如 com.acme.erp）',
            'Custom business package (optional, leave blank to skip, e.g. com.acme.erp)',
          ),
          initialValue: '',
          placeholder: 'com.acme.erp',
          validate: (val) => {
            const v = val?.trim() ?? '';
            if (!v) return undefined;
            if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/.test(v)) {
              return t(locale, '非法 Java 包名格式', 'Invalid Java package format');
            }
            const kw = findJavaKeywordInPackage(v);
            if (kw) {
              return t(locale, `包名不能包含 Java 关键字：${kw}`, `Package must not contain Java keyword: ${kw}`);
            }
            return undefined;
          },
        }),
        locale,
      ).trim();
    }
  } else {
    artifactId = args.artifactId ?? args.appSlug ?? derivedSlug ?? defaults.appOptions.appSlug;
    name = args.name ?? args.appName ?? defaults.appOptions.appName;
  }

  // 3. Database dialect
  let database: string | undefined;
  if (pt.supportsDatabase) {
    database =
      args.database ??
      unwrapPrompt(
        await clack.select({
          message: t(locale, '选择数据库方言', 'Select database dialect'),
          initialValue: defaults.database,
          options: metadata.databases.map((db) => ({
            value: db.id,
            label: pickText(db.name, locale),
            hint: db.initScriptRequired
              ? t(locale, '需手工导入基线 SQL', 'Manual baseline SQL init required')
              : db.default
                ? t(locale, '默认推荐', 'Recommended')
                : undefined,
          })),
        }),
        locale,
      );

    const dbMeta = metadata.databases.find((d) => d.id === database);
    if (dbMeta?.warnings) {
      clack.log.warn(pickText(dbMeta.warnings, locale));
    }
  }

  // 4. Optional platform modules
  let modules: string[] | undefined;
  if (pt.supportsModules) {
    modules =
      args.modules ??
      unwrapPrompt(
        await clack.multiselect({
          message: t(
            locale,
            '选择可选业务模块（空格勾选，回车确认）',
            'Select optional platform modules (Space to toggle, Enter to confirm)',
          ),
          required: false,
          options: metadata.modules.map((m) => ({
            value: m.id,
            label: `${m.id} — ${pickText(m.name, locale)}`,
            hint: pickText(m.description, locale),
          })),
        }),
        locale,
      );
  }

  // 5. Starters (starter-service)
  let starters: string[] | undefined;
  if (pt.supportsStarters) {
    if (args.startersExplicit) {
      starters = args.starters ?? [];
    } else {
      const catNames = new Map(
        (metadata.starterCategories ?? []).map((c) => [c.id, pickText(c.name, locale)]),
      );
      starters = unwrapPrompt(
        await clack.multiselect({
          message: t(
            locale,
            '选择 mugsun-core Starters（空格勾选，回车确认）',
            'Select mugsun-core starters (Space to toggle, Enter to confirm)',
          ),
          required: false,
          initialValues: defaults.starters,
          options: metadata.starters.map((s) => {
            const tags: string[] = [];
            const cat = catNames.get(s.category);
            if (cat) tags.push(cat);
            if (s.requiresDatabase) tags.push('DB');
            if (s.requiresRedis) tags.push('Redis');
            if (s.requiresNacos) tags.push('Nacos');
            return {
              value: s.id,
              label: `${s.id} — ${pickText(s.name, locale)}`,
              hint: tags.join(' · '),
            };
          }),
        }),
        locale,
      );
    }
  }

  // Real-time conflict / guidance warnings after choosing database + modules/starters
  const interimRequest: GenerateRequest = {
    projectType: pt.id,
    database,
    modules,
    starters,
  };
  const liveWarnings = computeWarnings(interimRequest, metadata);
  if (liveWarnings.length > 0) {
    clack.log.warn(formatWarnings(liveWarnings, locale).join('\n'));
  }

  // 6. Optional mugsun-app mobile client
  let includeApp = args.includeApp ?? false;
  if (pt.supportsAppAddon && args.includeApp === undefined) {
    includeApp = unwrapPrompt(
      await clack.confirm({
        message: t(
          locale,
          '是否附带 mugsun-app 跨端移动应用（uni-app x）？',
          'Bundle mugsun-app cross-platform mobile client (uni-app x)?',
        ),
        initialValue: false,
      }),
      locale,
    );
  }

  let appOptions: AppOptions | undefined;
  if (supportsAppFields(pt, includeApp)) {
    const appDef = defaults.appOptions;
    const appFields = metadata.appOptions?.fields ?? [];
    const adapterField = appFields.find((f) => f.id === 'adapter');

    const appName =
      args.appName ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '移动端应用名称（appName）', 'Mobile app display name'),
          initialValue: isMobileOnly ? name : appDef.appName,
          validate: (val) => (!val?.trim() ? t(locale, '不能为空', 'Required') : undefined),
        }),
        locale,
      ).trim();

    const appSlug =
      args.appSlug ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '移动端工程标识（appSlug）', 'Mobile app package slug'),
          initialValue: isMobileOnly ? artifactId : `${artifactId}-app`,
          validate: (val) => {
            const v = val?.trim() ?? '';
            if (!/^[a-z][a-z0-9-]{1,49}$/.test(v)) {
              return t(locale, '仅支持小写字母、数字和连字符（2-50 字符）', 'Lowercase letters, digits, hyphens (2-50 chars)');
            }
            return undefined;
          },
        }),
        locale,
      ).trim();

    const adapterValues = adapterField?.values ?? [
      { id: 'mugsun-boot', name: { zh: 'mugsun-boot', en: 'mugsun-boot' } },
      { id: 'rest', name: { zh: 'rest', en: 'rest' } },
      { id: 'mock', name: { zh: 'mock', en: 'mock' } },
    ];
    const adapter =
      args.appAdapter ??
      unwrapPrompt(
        await clack.select({
          message: t(locale, '选择移动端后端适配器', 'Select mobile backend adapter'),
          initialValue: appDef.adapter,
          options: adapterValues.map((v) => ({
            value: v.id,
            label: pickText(v.name, locale),
          })),
        }),
        locale,
      );

    const apiBaseUrl =
      args.appApiUrl ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '移动端生产接口地址（apiBaseUrl）', 'Mobile production API base URL'),
          initialValue: appDef.apiBaseUrl,
          validate: (val) => {
            const v = val?.trim() ?? '';
            if (!v) return undefined;
            try {
              const u = new URL(v);
              if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) {
                return t(locale, '请输入合法 http(s):// 地址（不含用户名密码）', 'Enter a valid http(s):// URL without credentials');
              }
            } catch {
              return t(locale, 'URL 格式不正确', 'Invalid URL');
            }
            return undefined;
          },
        }),
        locale,
      ).trim();

    const wxAppId =
      args.wxAppId ??
      unwrapPrompt(
        await clack.text({
          message: t(locale, '微信小程序 AppID（可选，留空跳过）', 'WeChat Mini Program AppID (optional)'),
          initialValue: '',
          placeholder: 'wx1234567890abcdef',
          validate: (val) => {
            const v = val?.trim() ?? '';
            if (!v) return undefined;
            if (!/^wx[a-zA-Z0-9]{16}$/.test(v)) {
              return t(locale, '需满足 ^wx[a-zA-Z0-9]{16}$', 'Must match ^wx[a-zA-Z0-9]{16}$');
            }
            return undefined;
          },
        }),
        locale,
      ).trim();

    const harmonyBundleName =
      args.harmonyBundleName ??
      unwrapPrompt(
        await clack.text({
          message: t(
            locale,
            '鸿蒙 bundleName（可选，至少三段且禁止 com.example.*）',
            'HarmonyOS bundleName (optional, 3+ segments, com.example.* forbidden)',
          ),
          initialValue: '',
          placeholder: 'com.acme.app',
          validate: (val) => {
            const v = val?.trim() ?? '';
            if (!v) return undefined;
            if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){2,}$/.test(v)) {
              return t(locale, '至少三段反向域名，如 com.acme.app', 'At least 3 reverse-domain segments, e.g. com.acme.app');
            }
            if (v.toLowerCase().startsWith('com.example.')) {
              return t(locale, '禁止使用 com.example.* 前缀', 'com.example.* prefix is forbidden');
            }
            return undefined;
          },
        }),
        locale,
      ).trim();

    if (isMobileOnly) {
      artifactId = args.artifactId ?? appSlug;
      name = args.name ?? appName;
    }

    appOptions = {
      appName,
      appSlug,
      adapter,
      apiBaseUrl,
      wxAppId,
      harmonyBundleName,
      dcloudAppId: args.dcloudAppId ?? appDef.dcloudAppId,
      companyName: args.companyName ?? appDef.companyName,
      icpNumber: args.icpNumber ?? appDef.icpNumber,
      contactEmail: args.contactEmail ?? appDef.contactEmail,
      cleanDemo: args.cleanDemo ?? appDef.cleanDemo,
    };
  }

  // 7. Delivery options
  let deliveryOptions: DeliveryOptions | undefined;
  if (pt.supportsDeliveryOptions && metadata.deliveryOptions.length > 0) {
    const allSpecified =
      args.dockerCompose !== undefined &&
      args.dockerfile !== undefined &&
      args.githubCi !== undefined;

    if (allSpecified) {
      deliveryOptions = {
        dockerCompose: args.dockerCompose!,
        dockerfile: args.dockerfile!,
        githubCi: args.githubCi!,
      };
    } else {
      const initialDelivery: string[] = [];
      for (const opt of metadata.deliveryOptions) {
        const override =
          opt.id === 'dockerCompose'
            ? args.dockerCompose
            : opt.id === 'dockerfile'
              ? args.dockerfile
              : opt.id === 'githubCi'
                ? args.githubCi
                : undefined;
        if (override ?? opt.default) {
          initialDelivery.push(opt.id);
        }
      }

      const selectedDelivery = unwrapPrompt(
        await clack.multiselect({
          message: t(locale, '选择交付与部署文件', 'Select delivery & CI options'),
          required: false,
          initialValues: initialDelivery,
          options: metadata.deliveryOptions.map((opt) => ({
            value: opt.id,
            label: pickText(opt.name, locale),
            hint: pickText(opt.description, locale),
          })),
        }),
        locale,
      );
      const selectedSet = new Set(selectedDelivery);
      deliveryOptions = {
        dockerCompose: selectedSet.has('dockerCompose'),
        dockerfile: selectedSet.has('dockerfile'),
        githubCi: selectedSet.has('githubCi'),
      };
    }
  }

  // 8. Optional local container services (dynamically filtered by projectType, starters, and dockerCompose)
  let infraServices: string[] | undefined;
  const dockerComposeEnabled =
    deliveryOptions?.dockerCompose ?? defaults.deliveryOptions.dockerCompose;
  const applicableInfra = getApplicableInfraServices(
    metadata,
    pt.id,
    starters ?? [],
    dockerComposeEnabled,
  );

  if (args.infraServices !== undefined) {
    infraServices = args.infraServices;
  } else if (applicableInfra.length > 0) {
    const initialInfra = sanitizeInfraServices(
      defaults.infraServices,
      metadata,
      pt.id,
      starters ?? [],
      dockerComposeEnabled,
    );
    infraServices = unwrapPrompt(
      await clack.multiselect({
        message: t(
          locale,
          '选择可选本地容器服务（空格勾选，回车确认或跳过）',
          'Select optional local container services (Space to toggle, Enter to confirm/skip)',
        ),
        required: false,
        initialValues: initialInfra,
        options: applicableInfra.map((svc) => {
          const metaParts: string[] = [];
          if (svc.ramHint) metaParts.push(svc.ramHint);
          if (svc.consoleUrl) metaParts.push(svc.consoleUrl);
          const desc = pickText(svc.description, locale);
          const hint = metaParts.length > 0 ? `${metaParts.join(' · ')} — ${desc}` : desc;
          return {
            value: svc.id,
            label: `${svc.id} — ${pickText(svc.name, locale)}`,
            hint,
          };
        }),
      }),
      locale,
    );
  }

  if (infraServices && infraServices.length > 0) {
    const infraWarnings = computeWarnings(
      {
        projectType: pt.id,
        artifactId,
        database,
        modules,
        starters,
        infraServices,
        deliveryOptions,
      },
      metadata,
    ).filter((w) => w.field === 'infraServices');
    if (infraWarnings.length > 0) {
      clack.log.info(formatWarnings(infraWarnings, locale).join('\n'));
    }
  }

  const baseDir = args.baseDir ?? artifactId;
  const targetDir =
    args.targetDir ??
    unwrapPrompt(
      await clack.text({
        message: t(locale, '输出目录', 'Target output directory'),
        initialValue: baseDir,
        validate: (val) => (!val?.trim() ? t(locale, '不能为空', 'Required') : undefined),
      }),
      locale,
    ).trim();

  const request: GenerateRequest = {
    projectType: pt.id,
    artifactId,
    name,
    description: args.description ?? pickText(defaults.description, locale),
    baseDir,
  };

  if (!isMobileOnly) {
    request.groupId = groupId;
    request.version = args.versionStr ?? defaults.version;
    request.packageName = packageName;
  }
  if (pt.supportsBizPackage) {
    request.bizPackage = bizPackage;
  }
  if (pt.supportsDatabase && database) {
    request.database = database;
  }
  if (pt.supportsModules && modules) {
    request.modules = modules;
  }
  if (pt.supportsStarters && starters) {
    request.starters = starters;
  }
  if (infraServices && infraServices.length > 0) {
    request.infraServices = infraServices;
  }
  if (pt.supportsAppAddon) {
    request.includeApp = includeApp;
  }
  if (appOptions) {
    request.appOptions = appOptions;
  }
  if (deliveryOptions) {
    request.deliveryOptions = deliveryOptions;
  }

  return { request, targetDir };
}
