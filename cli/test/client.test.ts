import { describe, expect, it } from 'vitest';
import {
  ApiClientError,
  formatApiError,
  MugsunStartClient,
  parseErrorResponse,
} from '../src/client.js';

describe('MugsunStartClient & error response parsing', () => {
  it('parses structured {code, message, requestId, details} 400 error with exitCode 2', async () => {
    const res = new Response(
      JSON.stringify({
        code: 'INVALID_PARAMETER',
        message: '部分参数格式不正确',
        requestId: '01J8X9Z2K4M6N8P0Q2R4S6T8V2',
        timestamp: '2026-12-27T01:40:00Z',
        details: [
          {
            field: 'packageName',
            reason: 'keyword',
            message: '包名中不能包含 Java 关键字：class',
          },
        ],
      }),
      {
        status: 400,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
          'X-Request-Id': '01J8X9Z2K4M6N8P0Q2R4S6T8V2',
        },
      },
    );

    const err = await parseErrorResponse(res, 'zh');
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err.code).toBe('INVALID_PARAMETER');
    expect(err.exitCode).toBe(2);
    expect(err.requestId).toBe('01J8X9Z2K4M6N8P0Q2R4S6T8V2');
    expect(err.details).toHaveLength(1);

    const formatted = formatApiError(err, 'zh');
    expect(formatted).toContain('[INVALID_PARAMETER]');
    expect(formatted).toContain('packageName (keyword)');
    expect(formatted).toContain('01J8X9Z2K4M6N8P0Q2R4S6T8V2');

    const unknownInfraRes = new Response(
      JSON.stringify({
        code: 'UNKNOWN_INFRA_SERVICE',
        message: 'Unknown infra service',
        requestId: '01J8X9Z2K4M6N8P0Q2R4S6T8V3',
        details: [{ field: 'infraServices', reason: 'unknown', message: 'Unknown infra service: kafka' }],
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
    const unknownInfraErr = await parseErrorResponse(unknownInfraRes, 'en');
    expect(unknownInfraErr.code).toBe('UNKNOWN_INFRA_SERVICE');
    expect(unknownInfraErr.exitCode).toBe(2);
  });

  it('parses 429 RATE_LIMITED with Retry-After and exitCode 1', async () => {
    const res = new Response(
      JSON.stringify({
        code: 'RATE_LIMITED',
        message: 'Too many requests',
        requestId: '01J8X9Z2K4M6N8P0Q2R4S6T8V9',
        details: [],
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': '12',
        },
      },
    );

    const err = await parseErrorResponse(res, 'en');
    expect(err.exitCode).toBe(1);
    expect(err.retryAfter).toBe(12);
    expect(formatApiError(err, 'en')).toContain('12s');
  });

  it('rejects /starter.zip responses whose Content-Type is not application/zip', async () => {
    const client = new MugsunStartClient({
      endpoint: 'http://stub.local',
      locale: 'en',
      fetchImpl: async () =>
        new Response('<html>oops</html>', {
          status: 200,
          headers: {
            'Content-Type': 'text/html',
            'X-Request-Id': '01J8X9Z2K4M6N8P0Q2R4S6T8Z0',
          },
        }),
    });

    await expect(
      client.downloadStarterZip({ projectType: 'starter-service' }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      code: 'UNEXPECTED_CONTENT_TYPE',
      exitCode: 1,
    });
  });
});
