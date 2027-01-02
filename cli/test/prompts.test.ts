import { beforeEach, describe, expect, it, vi } from 'vitest';

const clackMocks = vi.hoisted(() => ({
  intro: vi.fn(),
  cancel: vi.fn(),
  isCancel: vi.fn(() => false),
  select: vi.fn(),
  text: vi.fn(),
  multiselect: vi.fn(),
  confirm: vi.fn(),
  log: {
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('@clack/prompts', () => clackMocks);

import { parseCliArgs } from '../src/args.js';
import { runInteractiveWizard } from '../src/prompts.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';

describe('runInteractiveWizard infraServices dynamic filtering', () => {
  const metadata = loadCatalogMetadata();

  beforeEach(() => {
    vi.clearAllMocks();
    clackMocks.isCancel.mockReturnValue(false);
  });

  it('offers fullstack infra services when dockerCompose is enabled and includes chosen IDs', async () => {
    clackMocks.select
      .mockResolvedValueOnce('fullstack') // projectType
      .mockResolvedValueOnce('postgresql'); // database
    clackMocks.text
      .mockResolvedValueOnce('acme-erp') // artifactId
      .mockResolvedValueOnce('com.acme') // groupId
      .mockResolvedValueOnce('acme-erp') // name
      .mockResolvedValueOnce('') // bizPackage
      .mockResolvedValueOnce('acme-erp'); // targetDir
    clackMocks.confirm.mockResolvedValueOnce(false); // includeApp
    clackMocks.multiselect
      .mockResolvedValueOnce(['gis']) // modules
      .mockResolvedValueOnce(['dockerCompose', 'dockerfile', 'githubCi']) // deliveryOptions
      .mockResolvedValueOnce(['minio', 'powerjob']); // infraServices

    const result = await runInteractiveWizard(parseCliArgs([], {}), metadata, 'en');

    expect(clackMocks.multiselect).toHaveBeenCalledTimes(3);
    const infraCall = clackMocks.multiselect.mock.calls[2]?.[0] as {
      options: Array<{ value: string }>;
    };
    expect(infraCall.options.map((o) => o.value)).toEqual([
      'minio',
      'powerjob',
      'observability',
      'mailpit',
    ]);
    expect(result.request.infraServices).toEqual(['minio', 'powerjob']);
  });

  it('skips infra services prompt and omits infraServices when dockerCompose is disabled', async () => {
    clackMocks.select
      .mockResolvedValueOnce('backend')
      .mockResolvedValueOnce('postgresql');
    clackMocks.text
      .mockResolvedValueOnce('acme-api')
      .mockResolvedValueOnce('com.acme')
      .mockResolvedValueOnce('acme-api')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('acme-api');
    clackMocks.confirm.mockResolvedValueOnce(false);
    clackMocks.multiselect
      .mockResolvedValueOnce([]) // modules
      .mockResolvedValueOnce(['dockerfile', 'v1']); // keep newly advertised options

    const extended = structuredClone(metadata);
    extended.deliveryOptions.push({ ...extended.deliveryOptions[0]!, id: 'v1' });
    const result = await runInteractiveWizard(parseCliArgs([], {}), extended, 'en');
    expect(result.request.deliveryOptions?.v1).toBe(true);

    expect(clackMocks.multiselect).toHaveBeenCalledTimes(2);
    expect(result.request.deliveryOptions?.dockerCompose).toBe(false);
    expect(result.request.infraServices).toBeUndefined();
  });

  it('dynamically shows nacos in starter-service only when cloud starter is selected', async () => {
    // 1. With cloud starter -> offers nacos
    clackMocks.select
      .mockResolvedValueOnce('starter-service')
      .mockResolvedValueOnce('postgresql');
    clackMocks.text
      .mockResolvedValueOnce('order-svc')
      .mockResolvedValueOnce('com.acme')
      .mockResolvedValueOnce('order-svc')
      .mockResolvedValueOnce('com.acme.order_svc')
      .mockResolvedValueOnce('order-svc');
    clackMocks.multiselect
      .mockResolvedValueOnce(['web', 'cloud']) // starters
      .mockResolvedValueOnce(['dockerCompose']) // deliveryOptions
      .mockResolvedValueOnce(['nacos']); // infraServices

    const withCloud = await runInteractiveWizard(parseCliArgs([], {}), metadata, 'en');
    expect(clackMocks.multiselect).toHaveBeenCalledTimes(3);
    const nacosCall = clackMocks.multiselect.mock.calls[2]?.[0] as {
      options: Array<{ value: string }>;
    };
    expect(nacosCall.options.map((o) => o.value)).toEqual(['nacos']);
    expect(withCloud.request.infraServices).toEqual(['nacos']);

    // 2. Without cloud starter -> skips infraServices prompt completely
    vi.clearAllMocks();
    clackMocks.isCancel.mockReturnValue(false);
    clackMocks.select
      .mockResolvedValueOnce('starter-service')
      .mockResolvedValueOnce('postgresql');
    clackMocks.text
      .mockResolvedValueOnce('order-svc')
      .mockResolvedValueOnce('com.acme')
      .mockResolvedValueOnce('order-svc')
      .mockResolvedValueOnce('com.acme.order_svc')
      .mockResolvedValueOnce('order-svc');
    clackMocks.multiselect
      .mockResolvedValueOnce(['web', 'doc']) // starters without cloud
      .mockResolvedValueOnce(['dockerCompose']); // deliveryOptions

    const withoutCloud = await runInteractiveWizard(parseCliArgs([], {}), metadata, 'en');
    expect(clackMocks.multiselect).toHaveBeenCalledTimes(2);
    expect(withoutCloud.request.infraServices).toBeUndefined();
  });
});
