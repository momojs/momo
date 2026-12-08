import { describe, expect, test } from 'bun:test';

import { DriveContext } from '../context';
import { sender } from './sender';

describe('sender', () => {
  test('uses the platform Fetch by default', async () => {
    const context = new DriveContext('data:text/plain,platform');

    await sender()()(context, async () => undefined);

    expect(context.res.status).toBe(200);
    await expect(context.res.raw?.text()).resolves.toBe('platform');
  });

  test('sends with the supplied fetcher and decodes the response', async () => {
    const context = new DriveContext('https://api.test/users', {
      method: 'GET',
    });
    const response = Response.json({ ok: true }, { status: 202 });
    let nextCalled = false;
    const send = sender(async (api, request) => {
      expect(api).toBe(context.api);
      expect(request).toBe(context.req);
      return response;
    });

    await send()(context, async () => {
      nextCalled = true;
      expect(context.res.raw).toBe(response);
      expect(context.res.status).toBe(202);
      expect(context.res.type).toBe('json');
    });

    expect(nextCalled).toBe(true);
  });

  test('preserves fetcher rejection without calling next', async () => {
    const context = new DriveContext('https://api.test/users');
    const failure = new Error('network unavailable');
    let nextCalled = false;
    const send = sender(() => Promise.reject(failure));

    await expect(
      send()(context, async () => {
        nextCalled = true;
      }),
    ).rejects.toBe(failure);

    expect(nextCalled).toBe(false);
    expect(context.res.raw).toBeUndefined();
  });
});
