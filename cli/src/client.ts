import { acceptLanguageHeader, t } from './i18n.js';
import type {
  ErrorResponse,
  GenerateRequest,
  HealthResponse,
  Locale,
  MetadataResponse,
  PreviewResponse,
} from './types.js';

export const DEFAULT_TIMEOUT_MS = 30_000;
export const DOWNLOAD_TIMEOUT_MS = 120_000;
export const MAX_ZIP_RESPONSE_BYTES = 256 * 1024 * 1024; // 256 MiB

export type FetchLike = typeof globalThis.fetch;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryAfter?: number;
  readonly details: NonNullable<ErrorResponse['details']>;
  readonly exitCode: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    retryAfter?: number;
    details?: ErrorResponse['details'];
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.retryAfter = params.retryAfter;
    this.details = params.details ?? [];
    this.exitCode = isValidationStatus(params.status, params.code) ? 2 : 1;
  }
}

function isValidationStatus(status: number, code: string): boolean {
  if (status !== 400) return false;
  return (
    code === 'INVALID_PARAMETER' ||
    code === 'UNSUPPORTED_OPTION' ||
    code === 'UNKNOWN_MODULE' ||
    code === 'UNKNOWN_STARTER' ||
    code === 'UNKNOWN_INFRA_SERVICE' ||
    code === 'OPTION_NOT_APPLICABLE'
  );
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return secs > 0 ? secs : undefined;
  }
  return undefined;
}

export async function parseErrorResponse(
  response: Response,
  locale: Locale,
): Promise<ApiClientError> {
  const headerRequestId = response.headers.get('x-request-id') ?? undefined;
  const retryAfter = parseRetryAfter(response.headers.get('retry-after'));

  let body: ErrorResponse | undefined;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.toLowerCase().includes('json')) {
    try {
      body = (await response.json()) as ErrorResponse;
    } catch {
      body = undefined;
    }
  } else {
    try {
      const text = (await response.text()).trim();
      if (text.startsWith('{')) {
        body = JSON.parse(text) as ErrorResponse;
      }
    } catch {
      body = undefined;
    }
  }

  const code = body?.code || `HTTP_${response.status}`;
  const requestId = body?.requestId || headerRequestId;
  const details = Array.isArray(body?.details) ? body.details : [];
  const defaultMsg =
    response.status === 429
      ? t(
          locale,
          '请求过于频繁或服务端正忙，请稍后重试',
          'Too many requests or generator busy, please retry later',
        )
      : response.status === 503
        ? t(
            locale,
            '所需模板源码暂不可用，请检查服务端源码状态或改用 starter-service',
            'Required template sources are temporarily unavailable on the server',
          )
        : t(
            locale,
            `服务端返回错误（HTTP ${response.status}）`,
            `Server returned error (HTTP ${response.status})`,
          );

  return new ApiClientError({
    status: response.status,
    code,
    message: body?.message || defaultMsg,
    requestId,
    retryAfter,
    details,
  });
}

export function formatApiError(err: ApiClientError, locale: Locale): string {
  const lines: string[] = [];
  lines.push(`[${err.code}] (HTTP ${err.status}) ${err.message}`);
  for (const detail of err.details) {
    const prefix = detail.field
      ? detail.reason
        ? `${detail.field} (${detail.reason})`
        : detail.field
      : detail.reason || 'detail';
    lines.push(`  - ${prefix}: ${detail.message}`);
  }
  if (err.retryAfter !== undefined) {
    lines.push(
      t(
        locale,
        `  建议等待 ${err.retryAfter} 秒后重试。`,
        `  Please retry after ${err.retryAfter}s.`,
      ),
    );
  }
  if (err.requestId) {
    lines.push(`  Request ID: ${err.requestId}`);
  }
  return lines.join('\n');
}

export class MugsunStartClient {
  readonly endpoint: string;
  readonly locale: Locale;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    endpoint: string;
    locale: Locale;
    fetchImpl?: FetchLike;
  }) {
    this.endpoint = options.endpoint.replace(/\/+$/, '');
    this.locale = options.locale;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  private async doFetch(
    path: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const url = `${this.endpoint}${path}`;
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'Accept-Language': acceptLanguageHeader(this.locale),
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiClientError({
          status: 0,
          code: 'REQUEST_TIMEOUT',
          message: t(
            this.locale,
            `连接生成服务超时（${url}）`,
            `Request timed out contacting ${url}`,
          ),
        });
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new ApiClientError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: t(
          this.locale,
          `无法连接生成服务 ${this.endpoint}：${detail}`,
          `Failed to connect to generator server ${this.endpoint}: ${detail}`,
        ),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchHealth(): Promise<HealthResponse | undefined> {
    try {
      const res = await this.doFetch(
        '/healthz',
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
        10_000,
      );
      if (res.status === 404) {
        return undefined;
      }
      if (res.status === 503) {
        try {
          const data = (await res.json()) as HealthResponse;
          return data;
        } catch {
          return { status: 'DOWN' };
        }
      }
      if (!res.ok) {
        return undefined;
      }
      return (await res.json()) as HealthResponse;
    } catch {
      return undefined;
    }
  }

  async fetchMetadata(): Promise<MetadataResponse> {
    const res = await this.doFetch(
      '/api/v1/metadata',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      DEFAULT_TIMEOUT_MS,
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, this.locale);
    }

    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('json')) {
      throw new ApiClientError({
        status: res.status,
        code: 'INVALID_RESPONSE',
        message: t(
          this.locale,
          `服务端 /api/v1/metadata 返回了非 JSON 响应（Content-Type: ${ct || '空'}）`,
          `Server /api/v1/metadata returned non-JSON Content-Type: ${ct || 'none'}`,
        ),
      });
    }

    const data = (await res.json()) as MetadataResponse;
    if (!data || !Array.isArray(data.projectTypes) || !data.defaults) {
      throw new ApiClientError({
        status: res.status,
        code: 'INVALID_METADATA',
        message: t(
          this.locale,
          '服务端返回的元数据缺少必要字段（projectTypes / defaults）',
          'Server metadata is missing required fields (projectTypes / defaults)',
        ),
      });
    }
    return data;
  }

  async fetchPreview(request: GenerateRequest): Promise<PreviewResponse> {
    const res = await this.doFetch(
      '/api/v1/preview',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(request),
      },
      DEFAULT_TIMEOUT_MS,
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, this.locale);
    }

    return (await res.json()) as PreviewResponse;
  }

  async downloadStarterZip(
    request: GenerateRequest,
  ): Promise<{ buffer: Buffer; requestId?: string; filename?: string }> {
    const res = await this.doFetch(
      '/starter.zip',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/zip, application/json',
        },
        body: JSON.stringify(request),
      },
      DOWNLOAD_TIMEOUT_MS,
    );

    if (!res.ok) {
      throw await parseErrorResponse(res, this.locale);
    }

    const requestId = res.headers.get('x-request-id') ?? undefined;
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('application/zip')) {
      throw new ApiClientError({
        status: res.status,
        code: 'UNEXPECTED_CONTENT_TYPE',
        requestId,
        message: t(
          this.locale,
          `/starter.zip 响应 Content-Type 异常，期望包含 application/zip，实际为：${contentType || '空'}`,
          `Unexpected /starter.zip Content-Type: expected application/zip, got "${contentType || 'none'}"`,
        ),
      });
    }

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader && /^\d+$/.test(contentLengthHeader)) {
      const declared = Number.parseInt(contentLengthHeader, 10);
      if (declared > MAX_ZIP_RESPONSE_BYTES) {
        throw new ApiClientError({
          status: res.status,
          code: 'ARCHIVE_TOO_LARGE',
          requestId,
          message: t(
            this.locale,
            `返回的 ZIP 体积超过安全上限（${declared} 字节）`,
            `Returned ZIP archive exceeds safety limit (${declared} bytes)`,
          ),
        });
      }
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      throw new ApiClientError({
        status: res.status,
        code: 'EMPTY_ARCHIVE',
        requestId,
        message: t(
          this.locale,
          '服务端返回了空的 ZIP 响应体',
          'Server returned an empty ZIP archive',
        ),
      });
    }
    if (arrayBuffer.byteLength > MAX_ZIP_RESPONSE_BYTES) {
      throw new ApiClientError({
        status: res.status,
        code: 'ARCHIVE_TOO_LARGE',
        requestId,
        message: t(
          this.locale,
          `返回的 ZIP 体积超过安全上限（${arrayBuffer.byteLength} 字节）`,
          `Returned ZIP archive exceeds safety limit (${arrayBuffer.byteLength} bytes)`,
        ),
      });
    }

    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="?([^";\r\n]+)"?/i.exec(disposition);

    return {
      buffer: Buffer.from(arrayBuffer),
      requestId,
      filename: match?.[1],
    };
  }
}
