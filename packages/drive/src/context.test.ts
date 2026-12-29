import { describe, expect, test } from 'bun:test';

import { DriveContext } from './context';

describe('DriveContext', () => {
  test('uses URL pathname for absolute APIs', () => {
    const ctx = new DriveContext('https://api.test/users?active=1');

    expect(ctx.url?.href).toBe('https://api.test/users?active=1');
    expect(ctx.path).toBe('/users');
  });

  test('keeps relative APIs as the path', () => {
    const ctx = new DriveContext('/api/users');

    expect(ctx.url).toBeNull();
    expect(ctx.path).toBe('/api/users');
  });

  test('strips query and fragment from relative API paths', () => {
    expect(new DriveContext('/api/users?active=1').path).toBe('/api/users');
    expect(new DriveContext('/api/users#details').path).toBe('/api/users');
    expect(new DriveContext('/api/users?active=1#details').path).toBe(
      '/api/users',
    );
  });

  test('derives url and path from the current api', () => {
    const ctx = new DriveContext('/api/users');

    ctx.api = 'https://api.test/accounts?page=2';

    expect(ctx.url?.href).toBe('https://api.test/accounts?page=2');
    expect(ctx.path).toBe('/accounts');
  });

  test('returns a cloned object snapshot', () => {
    const data = { profile: { name: 'Ada' } };
    const ctx = new DriveContext('https://api.test/users', {
      data,
      headers: { 'X-Trace': '1' },
    });
    const snapshot = ctx.toSnap();

    snapshot.req.headers.set('X-Trace', '2');
    (snapshot.data as typeof data).profile.name = 'Grace';

    expect(ctx.req.headers.get('X-Trace')).toBe('1');
    expect(data.profile.name).toBe('Ada');
  });

  test('isolates query and json values in snapshots', () => {
    const query = new URLSearchParams({ page: '2' });
    const json = {
      profile: { name: 'Ada' },
      roles: ['admin'],
    };
    const ctx = new DriveContext('/api/users', { query, json });

    const snapshot = ctx.toSnap();
    const snapshotJson = snapshot.json as typeof json;

    snapshot.query?.set('page', '3');
    snapshotJson.profile.name = 'Grace';
    ctx.query?.set('sort', 'name');
    (ctx.json as typeof json).roles.push('editor');

    expect(snapshot.query).not.toBe(query);
    expect(snapshot.json).not.toBe(json);
    expect(ctx.query?.get('page')).toBe('2');
    expect((ctx.json as typeof json).profile.name).toBe('Ada');
    expect(snapshot.query?.has('sort')).toBe(false);
    expect(snapshotJson.roles).toEqual(['admin']);
  });

  test('clones response headers and plain bodies', () => {
    const headers = new Headers({ 'X-Trace': '1' });
    const body = { profile: { name: 'Ada' } };
    const ctx = new DriveContext<typeof body>('https://api.test/users');
    ctx.res = { headers, body };

    const snapshot = ctx.toSnap();

    snapshot.res.headers?.set('X-Trace', '2');
    snapshot.res.body!.profile.name = 'Grace';

    expect(ctx.res.headers?.get('X-Trace')).toBe('1');
    expect(ctx.res.body?.profile.name).toBe('Ada');
  });

  test('keeps the raw response by reference without touching its body', () => {
    const raw = Response.json({ ok: true });
    const ctx = new DriveContext('https://api.test/users');
    ctx.res.raw = raw;

    expect(ctx.toSnap().res.raw).toBe(raw);
    expect(raw.bodyUsed).toBe(false);
  });

  test('isolates snapshot data and response bodies while keeping nested instances', () => {
    class User {
      constructor(readonly id: number) {
        if (id === undefined) throw new TypeError('User requires an id');
      }
    }

    const user = new User(7);
    const website = new URL('https://momo.dev/');
    const data = [{ user, website }];
    const body = { profile: { user, website } };
    const ctx = new DriveContext<typeof body>('/api/users', { data });
    ctx.res.body = body;

    const snapshot = ctx.toSnap();
    const copied = snapshot.data as typeof data;
    expect(copied[0]).not.toBe(data[0]);
    expect(copied[0].user).toBe(user);
    expect(copied[0].website).toBe(website);
    expect(snapshot.res.body?.profile).not.toBe(body.profile);
    expect(snapshot.res.body?.profile.user).toBe(user);
    expect(snapshot.res.body?.profile.website).toBe(website);
  });

  test('copies nested maps but keeps a top-level map by reference', () => {
    const users = new Map([[1, { name: 'Ada' }]]);
    const body = { users };
    const ctx = new DriveContext<typeof body>('/api/users', { data: users });
    ctx.res.body = body;

    const { data, res } = ctx.toSnap();

    expect(data).toBe(users);
    expect(res.body?.users).not.toBe(users);
    expect(res.body?.users.get(1)).toEqual({ name: 'Ada' });
    expect(res.body?.users.get(1)).not.toBe(users.get(1));
  });

  test('preserves consumed responses in snapshots', async () => {
    const raw = Response.json({ ok: true });
    const ctx = new DriveContext('https://api.test/users');
    ctx.res.raw = raw;
    await raw.text();

    const snapshot = ctx.toSnap();

    expect(snapshot.res.raw).toBe(raw);
    expect(snapshot.res.raw?.bodyUsed).toBe(true);
  });

  test('copies response arrays and leaves missing body fields absent', () => {
    const body = [{ count: 1 }];
    const ctx = new DriveContext<typeof body>('/api/items');
    expect(Object.hasOwn(ctx.toSnap().res, 'body')).toBe(false);

    ctx.res.body = body;
    const snapshot = ctx.toSnap();
    expect(snapshot.res.body).not.toBe(body);
    expect(snapshot.res.body?.[0]).not.toBe(body[0]);
    expect(snapshot.res.body).toEqual(body);
  });

  test('omits the response type before decoding in both context and snapshot', () => {
    const ctx = new DriveContext('/api/users');

    expect(Object.hasOwn(ctx.res, 'type')).toBe(false);
    expect(Object.hasOwn(ctx.toSnap().res, 'type')).toBe(false);
  });

  test('falls back to text when Content-Type is missing', () => {
    const ctx = new DriveContext('https://api.test/users');
    ctx.decode(
      new Response(null, {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );

    ctx.decode(new Response(null));

    expect(ctx.res.type).toBe('txt');
    expect(Object.hasOwn(ctx.res, 'charset')).toBe(false);
  });

  test('keeps the declared charset even when the media type is unknown', () => {
    const ctx = new DriveContext('https://api.test/users');
    ctx.decode(
      new Response(null, {
        headers: {
          'Content-Type': 'application/x-unknown-momo-type; charset=gbk',
        },
      }),
    );

    expect(Object.hasOwn(ctx.res, 'type')).toBe(false);
    expect(ctx.res.charset).toBe('gbk');
  });

  test('decodes response metadata before parsing its body', () => {
    const ctx = new DriveContext('https://api.test/users');
    const response = new Response(null, {
      status: 401,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Trace': '1',
      },
    });

    ctx.decode(response);

    expect(ctx.res.status).toBe(401);
    expect(ctx.res.headers).toBe(response.headers);
    expect(ctx.res.headers?.get('X-Trace')).toBe('1');
    expect(ctx.res.type).toBe('json');
    expect(ctx.res.charset).toBe('utf-8');
  });

  test('replaces metadata when decoding another response', () => {
    const ctx = new DriveContext('https://api.test/users');
    ctx.decode(
      new Response(null, {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );

    ctx.decode(
      new Response(null, {
        status: 204,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );

    expect(ctx.res.status).toBe(204);
    expect(ctx.res.type).toBe('txt');
    expect(Object.hasOwn(ctx.res, 'charset')).toBe(false);

    ctx.decode(
      new Response(null, {
        headers: { 'Content-Type': 'application/x-unknown-momo-type' },
      }),
    );

    expect(Object.hasOwn(ctx.res, 'type')).toBe(false);
    expect(Object.hasOwn(ctx.res, 'charset')).toBe(false);
  });

  test('preserves non-plain platform values in snapshots', () => {
    const data = new URLSearchParams({ page: '2' });
    const signal = new AbortController().signal;
    const ctx = new DriveContext('https://api.test/users', { data, signal });

    const snapshot = ctx.toSnap();

    expect(snapshot.data).toBe(data);
    expect(snapshot.req.signal).toBe(signal);
  });
});
