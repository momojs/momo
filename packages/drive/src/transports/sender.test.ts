import { afterEach, describe, expect, test } from 'bun:test';

import { DriveContext } from '../context';
import { sender } from './sender';

const platform = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = platform;
});

describe('sender', () => {
  test('uses the platform Fetch by default', async () => {
    const context = new DriveContext('data:text/plain,platform');

    const response = await sender()(context);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe('platform');
  });

  test('reads the global Fetch at send time', async () => {
    const transport = sender();
    const response = Response.json({ patched: true });
    globalThis.fetch = (async () => response) as unknown as typeof fetch;

    await expect(
      transport(new DriveContext('https://api.test/users')),
    ).resolves.toBe(response);
  });

  test('sends the context api and request with the supplied fetcher', async () => {
    const context = new DriveContext('https://api.test/users', {
      method: 'GET',
    });
    const response = Response.json({ ok: true }, { status: 202 });
    const transport = sender(async (api, request) => {
      expect(api).toBe(context.api);
      expect(request).toBe(context.req);
      return response;
    });

    await expect(transport(context)).resolves.toBe(response);
    expect(context.res.raw).toBeUndefined();
  });

  test('preserves fetcher rejection', async () => {
    const failure = new Error('network unavailable');
    const transport = sender(() => Promise.reject(failure));

    await expect(
      transport(new DriveContext('https://api.test/users')),
    ).rejects.toBe(failure);
  });
});
