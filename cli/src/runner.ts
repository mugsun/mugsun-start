import { resolve } from 'node:path';
import pc from 'picocolors';
import { CliArgumentError, formatHelp, parseCliArgs, readCliVersion } from './args.js';
import { ApiClientError, formatApiError, MugsunStartClient } from './client.js';
import type { FetchLike } from './client.js';
import {
  assertTargetDirReady,
  extractZipSafely,
  TargetDirectoryError,
  ZipSecurityError,
} from './extract.js';
import { detectLocale, t } from './i18n.js';
import { runInteractiveWizard, UserCancelledError } from './prompts.js';
import type { PromptWizardFn } from './prompts.js';
import {
  buildNextSteps,
  formatBytes,
  formatWarnings,
  labelTerminals,
  renderDryRunOutput,
  renderInfraConsoleSummary,
} from './render.js';
import type { GenerateRequest, Locale, MetadataResponse } from './types.js';
import {
  buildGenerateRequest,
  computeWarnings,
  sanitizeInfraServices,
  validateGenerateRequest,
} from './validation.js';

export interface RunCliOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  isTTY?: boolean;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  fetchImpl?: FetchLike;
  promptWizard?: PromptWizardFn;
}

// The CLI package and catalog are released together. Ignore opaque legacy versions.
function olderCatalog(actual: string, expected: string): boolean {
  const version = /^v?(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?(?:\+[\w.-]+)?$/;
  const a = version.exec(actual);
  const b = version.exec(expected);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) {
    const difference = Number(a[i]) - Number(b[i]);
    if (difference !== 0) return difference < 0;
  }
  return Boolean(a[4] && !b[4]);
}

function formatDegradedSourcesHint(
  metadata: MetadataResponse,
  locale: Locale,
): string | undefined {
  if (!metadata.sourcesReady) return undefined;
  const unavailable = Object.entries(metadata.sourcesReady)
    .filter(([, ready]) => ready === false)
    .map(([name]) => name);
  if (unavailable.length === 0) return undefined;
  return t(
    locale,
    `提示：服务端部分源码快照未就绪（${unavailable.join(', ')}），starter-service 仍可正常生成。`,
    `Notice: server sources not ready (${unavailable.join(', ')}); starter-service remains available.`,
  );
}

export async function runCli(
  argv: string[],
  options: RunCliOptions = {},
): Promise<number> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const stdout = options.stdout ?? ((line: string) => console.log(line));
  const stderr = options.stderr ?? ((line: string) => console.error(line));
  const isTTY =
    options.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  let locale: Locale = detectLocale(undefined, env);

  try {
    const args = parseCliArgs(argv, env);
    locale = detectLocale(args.lang, env);

    if (args.help) {
      stdout(formatHelp(locale));
      return 0;
    }

    if (args.version) {
      stdout(readCliVersion());
      return 0;
    }

    const client = new MugsunStartClient({
      endpoint: args.endpoint,
      locale,
      fetchImpl: options.fetchImpl,
    });

    // Fetch metadata + optional health status concurrently
    const [metadata, health] = await Promise.all([
      client.fetchMetadata(),
      client.fetchHealth(),
    ]);

    if (health && health.status === 'DOWN') {
      stderr(
        pc.red(
          t(
            locale,
            `生成服务 ${args.endpoint} 当前不可用（healthz status=DOWN）。`,
            `Generator server ${args.endpoint} is currently DOWN.`,
          ),
        ),
      );
      return 1;
    }

    const version = metadata.catalogVersion;
    const healthVersion = health?.catalogVersion;
    const expected = readCliVersion();
    if (healthVersion && version && healthVersion !== version) {
      stderr(pc.yellow(t(locale,
        '警告：/api/v1/metadata 与 /healthz 的 catalogVersion 不一致，请检查缓存和部署版本。',
        'Warning: catalogVersion mismatch between /api/v1/metadata and /healthz. Check caches and deployments.',
      ) + ' (' + version + ' / ' + healthVersion + ')'));
    }
    const older = [version, healthVersion].find((v) => v && olderCatalog(v, expected));
    if (older) {
      stderr(pc.yellow(t(locale,
        '警告：服务端 catalogVersion 低于 CLI 预期，请检查服务端升级。',
        'Warning: server catalogVersion is older than the CLI expects. Check the server upgrade.',
      ) + ' (' + older + ' < ' + expected + ')'));
    }

    const degradedHint = formatDegradedSourcesHint(metadata, locale);
    if (degradedHint) {
      stderr(pc.yellow(degradedHint));
    }

    const interactive = !args.yes && isTTY;

    let request: GenerateRequest;
    let targetDirInput: string;
    const notices: string[] = [];

    if (interactive) {
      const wizard = options.promptWizard ?? runInteractiveWizard;
      const result = await wizard(args, metadata, locale);
      request = result.request;
      targetDirInput = result.targetDir;
    } else {
      const built = buildGenerateRequest(args, metadata, locale);
      request = built.request;
      targetDirInput = built.targetDir;
      notices.push(...built.notices);
    }

    for (const notice of notices) {
      stderr(pc.yellow(notice));
    }

    // Client-side metadata-driven validation (mirrors server rules, fails fast with exit 2)
    const issues = validateGenerateRequest(request, metadata, locale);
    if (issues.length > 0) {
      stderr(
        pc.red(
          t(locale, '参数校验未通过：', 'Parameter validation failed:'),
        ),
      );
      for (const issue of issues) {
        stderr(pc.red(`  - ${issue.field} (${issue.reason}): ${issue.message}`));
      }
      return 2;
    }

    // Normalize validated infraServices to canonical catalog order, or omit cleanly when empty
    if (request.infraServices !== undefined) {
      const sanitizedInfra = sanitizeInfraServices(
        request.infraServices,
        metadata,
        request.projectType,
        request.starters ?? [],
        request.deliveryOptions?.dockerCompose ?? metadata.defaults.deliveryOptions.dockerCompose,
      );
      if (sanitizedInfra.length > 0) {
        request.infraServices = sanitizedInfra;
      } else {
        delete request.infraServices;
      }
    }

    // Dry-run mode: preview only, never touch filesystem
    if (args.dryRun) {
      const preview = await client.fetchPreview(request);
      stdout(renderDryRunOutput(preview, locale, metadata));
      return 0;
    }

    // Fail-fast check on target directory before hitting /starter.zip
    const resolvedTargetDir = await assertTargetDirReady(
      resolve(cwd, targetDirInput),
      args.force,
      locale,
    );

    // Emit local conflict warnings in non-interactive mode (interactive mode already displayed them)
    if (!interactive) {
      const localWarnings = computeWarnings(request, metadata);
      if (localWarnings.length > 0) {
        for (const line of formatWarnings(localWarnings, locale)) {
          stderr(line);
        }
      }
    }

    // Download ZIP archive first; then best-effort fetch preview for tailored nextSteps
    // (sequential to avoid occupying two concurrent server semaphore slots at once).
    const zipPayload = await client.downloadStarterZip(request);

    const extracted = await extractZipSafely({
      buffer: zipPayload.buffer,
      targetDir: resolvedTargetDir,
      force: args.force,
      stripCommonRoot: true,
      locale,
    });

    const previewResult = await client.fetchPreview(request).catch(() => undefined);

    stdout('');
    stdout(
      pc.green(
        pc.bold(
          t(
            locale,
            `✓ 工程已生成至：${extracted.targetDir}`,
            `✓ Project generated in: ${extracted.targetDir}`,
          ),
        ),
      ),
    );
    stdout(
      pc.dim(
        t(
          locale,
          `  共解压 ${extracted.fileCount} 个文件（${formatBytes(extracted.totalBytes)}），恢复 ${extracted.executableCount} 个可执行脚本权限。`,
          `  Extracted ${extracted.fileCount} files (${formatBytes(extracted.totalBytes)}), restored ${extracted.executableCount} executable permissions.`,
        ),
      ),
    );

    const serverSteps = previewResult?.nextSteps?.[locale] ?? previewResult?.nextSteps?.zh;
    const nextSteps = buildNextSteps({
      request,
      metadata,
      targetDir: extracted.targetDir,
      cwd,
      locale,
      serverNextSteps: serverSteps,
    });

    if (nextSteps.length > 0) {
      stdout('');
      stdout(pc.bold(t(locale, '下一步（快速启动）：', 'Next steps:')));
      labelTerminals(nextSteps, request.projectType, locale).forEach((step, idx) => {
        stdout(`  ${pc.cyan(`${idx + 1}.`)} ${step}`);
      });
    }

    const activeInfra =
      previewResult?.summary?.infraServices && previewResult.summary.infraServices.length > 0
        ? previewResult.summary.infraServices
        : request.infraServices;
    const consoleLines = renderInfraConsoleSummary(activeInfra, metadata, locale);
    if (consoleLines.length > 0) {
      stdout('');
      for (const line of consoleLines) {
        stdout(line);
      }
    }
    stdout('');

    return 0;
  } catch (err) {
    if (err instanceof UserCancelledError) {
      return err.exitCode;
    }
    if (err instanceof CliArgumentError || err instanceof TargetDirectoryError) {
      stderr(pc.red(err.message));
      return err.exitCode;
    }
    if (err instanceof ApiClientError) {
      stderr(pc.red(formatApiError(err, locale)));
      return err.exitCode;
    }
    if (err instanceof ZipSecurityError) {
      stderr(pc.red(`[ZIP_SECURITY:${err.reason}] ${err.message}`));
      return err.exitCode;
    }
    const message = err instanceof Error ? err.message : String(err);
    stderr(pc.red(message));
    return 1;
  }
}
