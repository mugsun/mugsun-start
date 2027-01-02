import { relative } from 'node:path';
import pc from 'picocolors';
import { pickText, t } from './i18n.js';
import type {
  GenerateRequest,
  Locale,
  MetadataResponse,
  PreviewResponse,
  PreviewTreeNode,
  PreviewWarning,
} from './types.js';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KiB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MiB`;
}
// StarterAppGenerator.hasLocalInfraContainers and its separate app-only Compose target.
export function starterCapabilities(req: GenerateRequest, meta?: MetadataResponse | null) {
  const starters = new Set(req.starters ?? meta?.defaults.starters);
  const db = req.database ?? meta?.defaults.database;
  const compose = req.deliveryOptions?.dockerCompose ?? meta?.defaults.deliveryOptions.dockerCompose ?? true;
  const dockerfile = req.deliveryOptions?.dockerfile ?? meta?.defaults.deliveryOptions.dockerfile ?? true;
  const mybatis = starters.has('mybatis');
  const localDocker = meta?.databases.find(({ id }) => id === db)?.localDocker;
  const dbContainer = mybatis && (localDocker ?? (db === 'postgresql' || db === 'mysql'));
  const redis = starters.has('cache') || starters.has('lock') || starters.has('mq');
  const nacos = (req.infraServices ?? meta?.defaults.infraServices ?? []).includes('nacos');
  const startInfra = compose && (dbContainer || redis || nacos);
  return { mybatis, dbContainer, redis, nacos, startInfra, hasCompose: startInfra || (compose && dockerfile) };
}


export function renderTreeLines(
  rootName: string,
  nodes: PreviewTreeNode[],
  maxLines = 120,
): string[] {
  const lines: string[] = [pc.bold(pc.cyan(`${rootName}/`))];
  let omitted = 0;

  const walk = (list: PreviewTreeNode[], prefix: string) => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i]!;
      const isLast = i === list.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');

      if (lines.length >= maxLines) {
        omitted += 1;
        continue;
      }

      if (node.type === 'dir') {
        const suffix =
          node.children === undefined && node.childCount !== undefined
            ? pc.dim(` (${node.childCount} items)`)
            : '';
        lines.push(`${prefix}${branch}${pc.blue(node.name + '/')}${suffix}`);
        if (node.children && node.children.length > 0) {
          walk(node.children, nextPrefix);
        }
      } else {
        const label = node.keyFile ? pc.yellow(node.name) : node.name;
        const sizeNote = node.size !== undefined ? pc.dim(` (${formatBytes(node.size)})`) : '';
        lines.push(`${prefix}${branch}${label}${sizeNote}`);
      }
    }
  };

  walk(nodes, '');
  if (omitted > 0) {
    lines.push(pc.dim(`... (+${omitted} more entries)`));
  }
  return lines;
}

export function formatWarnings(warnings: PreviewWarning[], locale: Locale): string[] {
  const lines: string[] = [];
  for (const w of warnings) {
    const tag =
      w.severity === 'warning'
        ? pc.yellow(`[WARN ${w.code}]`)
        : w.severity === 'error'
          ? pc.red(`[ERR ${w.code}]`)
          : pc.cyan(`[INFO ${w.code}]`);
    lines.push(`${tag} ${pickText(w.message, locale)}`);
  }
  return lines;
}

export interface InfraConsoleEntry {
  id: string;
  label: string;
  consoleUrl: string;
  consoleNote: string;
}

export function resolveInfraConsoleEntries(
  infraIds: string[] | undefined,
  metadata: MetadataResponse,
  locale: Locale,
): InfraConsoleEntry[] {
  if (!infraIds || infraIds.length === 0) return [];
  const selected = new Set(infraIds);
  const entries: InfraConsoleEntry[] = [];

  for (const spec of metadata.infraServices ?? []) {
    if (!selected.has(spec.id) || !spec.consoleUrl) continue;
    const shortText = spec.shortLabel ? pickText(spec.shortLabel, locale) : '';
    const label = spec.badge
      ? shortText && shortText.toLowerCase() !== spec.badge.toLowerCase()
        ? `${spec.badge} (${shortText})`
        : spec.badge
      : pickText(spec.name, locale);
    entries.push({
      id: spec.id,
      label,
      consoleUrl: spec.consoleUrl,
      consoleNote: pickText(spec.consoleNote, locale),
    });
  }

  return entries;
}

export function renderInfraConsoleSummary(
  infraIds: string[] | undefined,
  metadata: MetadataResponse,
  locale: Locale,
): string[] {
  const entries = resolveInfraConsoleEntries(infraIds, metadata, locale);
  if (entries.length === 0) return [];

  const lines: string[] = [];
  lines.push(pc.bold(t(locale, '本地容器服务入口：', 'Local service consoles:')));
  for (const entry of entries) {
    const noteSuffix = entry.consoleNote ? `  ${pc.dim(entry.consoleNote)}` : '';
    lines.push(`  - ${pc.yellow(entry.label)}  ${pc.cyan(entry.consoleUrl)}${noteSuffix}`);
  }
  return lines;
}

export function renderDryRunOutput(
  preview: PreviewResponse,
  locale: Locale,
  metadata?: MetadataResponse,
): string {
  const out: string[] = [];

  out.push('');
  out.push(
    pc.bold(
      t(
        locale,
        `预览工程：${preview.root}（形态：${preview.projectType}）`,
        `Preview project: ${preview.root} (type: ${preview.projectType})`,
      ),
    ),
  );
  out.push('');
  out.push(...renderTreeLines(preview.root, preview.tree));

  if (preview.truncated) {
    out.push(
      pc.dim(
        t(
          locale,
          '（目录树已按最大节点上限截断，完整文件将在下载 ZIP 中提供）',
          '(Tree truncated at preview node limit; full archive is included in /starter.zip)',
        ),
      ),
    );
  }

  out.push('');
  out.push(
    pc.bold(t(locale, '摘要：', 'Summary:')),
  );
  out.push(
    `  ${t(locale, '文件数', 'Files')}: ${preview.summary.fileCount}   ` +
      `${t(locale, '目录数', 'Dirs')}: ${preview.summary.dirCount}   ` +
      `${t(locale, '原始大小', 'Raw size')}: ${formatBytes(preview.summary.totalSizeBytes)}   ` +
      `${t(locale, '预计 ZIP', 'Est. ZIP')}: ${formatBytes(preview.summary.estimatedZipBytes)}`,
  );
  if (preview.summary.infraServices && preview.summary.infraServices.length > 0) {
    out.push(
      `  ${t(locale, '本地容器服务', 'Infra services')}: ${preview.summary.infraServices.join(', ')}`,
    );
  }

  if (preview.warnings.length > 0) {
    out.push('');
    out.push(pc.bold(t(locale, '提示与警告：', 'Warnings & Notes:')));
    for (const line of formatWarnings(preview.warnings, locale)) {
      out.push(`  ${line}`);
    }
  }

  const steps = preview.nextSteps?.[locale] ?? preview.nextSteps?.zh ?? [];
  if (steps.length > 0) {
    out.push('');
    out.push(pc.bold(t(locale, '生成后启动步骤：', 'Next steps after generation:')));
    labelTerminals(steps, preview.projectType, locale).forEach((step, idx) => {
      out.push(`  ${pc.green(`${idx + 1}.`)} ${step}`);
    });
  }

  if (metadata && preview.summary.infraServices && preview.summary.infraServices.length > 0) {
    const consoleLines = renderInfraConsoleSummary(preview.summary.infraServices, metadata, locale);
    if (consoleLines.length > 0) {
      out.push('');
      out.push(...consoleLines);
    }
  }

  out.push('');
  out.push(
    pc.dim(
      t(
        locale,
        '当前为 --dry-run 预览模式，未向磁盘写入任何文件。',
        'Dry-run mode: no files were written to disk.',
      ),
    ),
  );

  return out.join('\n');
}

export function labelTerminals(steps: string[], projectType: string, locale: Locale): string[] {
  if (projectType !== 'fullstack') return steps;
  return steps.map((step) => {
    if (step.includes('spring-boot:run')) {
      return t(locale, '终端 1（后端）', 'Terminal 1 (backend)') + ' — ' + step;
    }
    if (step.startsWith('cd frontend')) {
      return t(locale, '终端 2（从工程根目录启动前端）', 'Terminal 2 (frontend, from project root)') + ' — ' + step;
    }
    return step;
  });
}

export function buildNextSteps(params: {
  request: GenerateRequest;
  metadata: MetadataResponse;
  targetDir: string;
  cwd?: string;
  locale: Locale;
  serverNextSteps?: string[];
}): string[] {
  const { request, metadata, targetDir, cwd = process.cwd(), locale, serverNextSteps } = params;
  const relDir = relative(cwd, targetDir) || '.';
  const path = relDir.startsWith('-') ? './' + relDir : relDir;
  const quoted = /^[a-zA-Z0-9._/-]+$/.test(path) ? path : "'" + path.replaceAll("'", "'\\''") + "'";
  const displayCd = relDir === '.' ? '' : 'cd ' + quoted;

  // If server returned tailored nextSteps, adapt the leading "unzip foo.zip && cd foo" step
  // because CLI has already downloaded and extracted the archive into targetDir.
  if (serverNextSteps && serverNextSteps.length > 0) {
    const adapted: string[] = [];
    for (const raw of serverNextSteps) {
      const cleaned = raw.trim();
      if (/^unzip\s+\S+\.zip\s*&&\s*cd\s+/i.test(cleaned)) {
        if (displayCd) {
          adapted.push(displayCd);
        }
        continue;
      }
      if (/^unzip\s+\S+\.zip$/i.test(cleaned)) {
        if (displayCd) {
          adapted.push(displayCd);
        }
        continue;
      }
      adapted.push(cleaned);
    }
    if (displayCd && adapted.length > 0 && !adapted[0]!.startsWith('cd ')) {
      adapted.unshift(displayCd);
    }
    if (adapted.length > 0) {
      return adapted;
    }
  }

  // Fallback tailored launch guide derived from projectType & database metadata
  const steps: string[] = [];
  if (displayCd) {
    steps.push(displayCd);
  }

  const db = metadata.databases.find((d) => d.id === (request.database ?? metadata.defaults.database));

  if (request.projectType === 'mobile-app') {
    steps.push('node scripts/doctor.mjs && npm run check:release');
    steps.push('npm test');
    steps.push(
      t(
        locale,
        '使用 HBuilderX 4.x 打开项目并运行到目标端',
        'Open the project in HBuilderX 4.x and run on target platform',
      ),
    );
  } else if (request.projectType === 'starter-service') {
    const { startInfra } = starterCapabilities(request, metadata);
    if (startInfra) steps.push('./scripts/init-env.sh && docker compose up -d');
    steps.push('./mvnw -B test');
    steps.push((startInfra ? 'set -a && source .env && set +a && ' : '') + './mvnw spring-boot:run');
  } else {
    const fullstack = request.projectType === 'fullstack';
    const composite = fullstack || Boolean(request.includeApp);
    const compose = request.deliveryOptions?.dockerCompose ?? metadata.defaults.deliveryOptions.dockerCompose;
    const envPrefix = compose ? 'set -a && source .env && set +a && ' : '';
    if (compose) steps.push('./scripts/init-env.sh && docker compose up -d');
    if (db?.initScriptRequired) {
      const init = composite ? '(cd backend && ./scripts/init-db.sh)' : './scripts/init-db.sh';
      steps.push(`${envPrefix}${init}`);
    }
    const cdBackend = composite ? 'cd backend && ' : '';
    steps.push(`${envPrefix}${cdBackend}./mvnw -pl mugsun-boot-server -am spring-boot:run`);
    if (fullstack) steps.push('cd frontend && pnpm install && pnpm dev');
  }

  return steps;
}
