import {
  afterAll,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';

import type { DriveTransport } from '../index';
import { Drive, DriveContext, repeat, sender } from '../index';

/** 记录内层 transport 每次返回的原始响应。 */
function recorded(responses: Response[]): DriveTransport {
  const inner = sender();
  return async (context) => {
    const response = await inner(context);
    responses.push(response);
    return response;
  };
}

type ScenarioHandler = (
  attempt: number,
  request: Request,
) => Response | Promise<Response>;

type Scenario = {
  calls: number;
  handler: ScenarioHandler;
  url: string;
};

const scenarios = new Map<string, Scenario>();
let server: ReturnType<typeof Bun.serve> | undefined;

function respond(
  handler: ScenarioHandler = (attempt) => Response.json({ attempt }),
): Scenario {
  if (!server) throw new Error('repeat fixture server is not running');

  const id = crypto.randomUUID();
  const url = new URL('/users', server.url);
  url.searchParams.set('case', id);
  const scenario = { calls: 0, handler, url: url.href };
  scenarios.set(id, scenario);
  return scenario;
}

function openFirstBody(attempt: number): Response {
  if (attempt > 1) return Response.json({ attempt });
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(1));
      },
    }),
  );
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  const deadline = performance.now() + 2_000;
  while (!predicate()) {
    if (performance.now() >= deadline) {
      throw new Error('timed out waiting for repeat fixture');
    }
    await Bun.sleep(5);
  }
}

beforeAll(() => {
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const id = new URL(request.url).searchParams.get('case');
      const scenario = id ? scenarios.get(id) : undefined;
      if (!scenario)
        return new Response('Unknown test scenario', { status: 404 });

      scenario.calls += 1;
      return scenario.handler(scenario.calls, request);
    },
  });
});

afterAll(() => {
  server?.stop(true);
  scenarios.clear();
});

describe('repeat transport', () => {
  test('sends once when eligible is omitted', async () => {
    const fixture = respond();
    const drive = new Drive({ transport: repeat({}) });

    const body = await drive.get<{ attempt: number }>(fixture.url);

    expect(fixture.calls).toBe(1);
    expect(body).toEqual({ attempt: 1 });
  });

  test('repeats while eligible returns true and parses the final response', async () => {
    const fixture = respond();
    const attempts: number[] = [];
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => {
          attempts.push(attempt);
          return attempt < 3;
        },
      }),
    });

    const body = await drive.get<{ attempt: number }>(fixture.url);

    expect(fixture.calls).toBe(3);
    expect(attempts).toEqual([1, 2, 3]);
    expect(body).toEqual({ attempt: 3 });
  });

  test('prepares the encoded request once across all attempts', async () => {
    const fixture = respond((attempt, request) =>
      Response.json({ attempt, trace: request.headers.get('X-Trace') }),
    );
    const prepare = mock(({ req }: DriveContext) => {
      req.headers.set('X-Trace', 'prepared');
    });
    const drive = new Drive({
      prepare,
      transport: repeat({ eligible: (attempt) => attempt < 2 }),
    });

    const body = await drive.get(fixture.url);

    expect(prepare).toHaveBeenCalledTimes(1);
    expect(body).toEqual({ attempt: 2, trace: 'prepared' });
  });

  test('provides the encoded request snapshot to eligible', async () => {
    const fixture = respond();
    const snapshots: Array<{ api: string; method: string | undefined }> = [];
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt, context) => {
          snapshots.push({ api: context.api, method: context.req.method });
          return context.path === '/users' && attempt < 2;
        },
      }),
    });

    await drive.get(fixture.url, new URLSearchParams({ page: '2' }));

    expect(fixture.calls).toBe(2);
    expect(snapshots.map(({ method }) => method)).toEqual(['GET', 'GET']);
    for (const { api } of snapshots) {
      const encoded = new URL(api);
      expect(encoded.pathname).toBe('/users');
      expect(encoded.searchParams.get('page')).toBe('2');
      expect(encoded.searchParams.get('case')).toBe(
        new URL(fixture.url).searchParams.get('case'),
      );
    }
  });

  test('preserves URLs and class instances in the snapshot after a JSON POST', async () => {
    class User {
      readonly id: number;

      constructor(id: number) {
        if (id === undefined) throw new TypeError('User requires an id');
        this.id = id;
      }
    }

    const json = {
      user: new User(7),
      profile: { website: new URL('https://momo.dev/') },
    };
    const fixture = respond(async (_, request) =>
      Response.json({ method: request.method, payload: await request.json() }),
    );
    const attempts: number[] = [];
    const send = repeat({
      eligible: (attempt, snapshot) => {
        attempts.push(attempt);
        const copy = snapshot.json as typeof json;
        expect(copy).not.toBe(json);
        expect(copy.profile).not.toBe(json.profile);
        expect(copy.profile.website).toBe(json.profile.website);
        expect(copy.user).toBe(json.user);
        return false;
      },
    });

    const drive = new Drive({ transport: send });
    const body = await drive.post({ api: fixture.url, json });

    expect(attempts).toEqual([1]);
    expect(fixture.calls).toBe(1);
    expect(body).toEqual({
      method: 'POST',
      payload: { user: { id: 7 }, profile: { website: 'https://momo.dev/' } },
    });
  });

  test('provides current response metadata to eligible', async () => {
    const fixture = respond((attempt) =>
      Response.json(
        { attempt },
        {
          status: attempt === 1 ? 401 : 200,
          headers: { 'X-Trace': String(attempt) },
        },
      ),
    );
    const responses: Array<{
      status: number | undefined;
      trace: string | null | undefined;
      rawStatus: number | undefined;
    }> = [];
    const drive = new Drive({
      transport: repeat({
        eligible: (_attempt, context) => {
          responses.push({
            status: context.res.status,
            trace: context.res.headers?.get('X-Trace'),
            rawStatus: context.res.raw?.status,
          });
          return context.res.status === 401;
        },
      }),
    });

    const body = await drive.get<{ attempt: number }>(fixture.url);

    expect(fixture.calls).toBe(2);
    expect(responses).toEqual([
      { status: 401, trace: '1', rawStatus: 401 },
      { status: 200, trace: '2', rawStatus: 200 },
    ]);
    expect(body).toEqual({ attempt: 2 });
  });

  test('removes a previous body before inspecting the next response', async () => {
    const fixture = respond(() => new Response(null, { status: 204 }));
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt, { res }) => {
          expect(Object.hasOwn(res, 'body')).toBe(false);
          return attempt === 1;
        },
        effect: (_, { res }) => {
          res.body = 'previous';
        },
      }),
    });

    const { res } = await drive.request({ api: fixture.url });

    expect(fixture.calls).toBe(2);
    expect(Object.hasOwn(res, 'body')).toBe(false);
  });

  test('removes a previous stream before inspecting the next response', async () => {
    const fixture = respond((attempt) =>
      Response.json({ attempt }, { status: attempt === 1 ? 503 : 200 }),
    );
    const leftover = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt, { res }) => {
          expect(Object.hasOwn(res, 'stream')).toBe(false);
          return attempt === 1;
        },
        effect: (_, { res }) => {
          res.stream = leftover;
        },
      }),
    });

    const body = await drive.get<{ attempt: number }>(fixture.url);

    expect(fixture.calls).toBe(2);
    expect(body).toEqual({ attempt: 2 });
  });

  test('allows eligible to inspect a cloned response body', async () => {
    const fixture = respond((attempt) =>
      Response.json({ repeat: attempt === 1, attempt }),
    );
    const drive = new Drive({
      transport: repeat({
        eligible: async (_attempt, context) => {
          const body = await context.res.raw?.clone().json();
          return body?.repeat === true;
        },
      }),
    });

    const body = await drive.get<{ repeat: boolean; attempt: number }>(
      fixture.url,
    );

    expect(fixture.calls).toBe(2);
    expect(body).toEqual({ repeat: false, attempt: 2 });
  });

  test('discards the response when eligible throws', async () => {
    const fixture = respond();
    const failure = new Error('eligibility failed');
    const responses: Response[] = [];
    const drive = new Drive({
      transport: repeat(
        {
          eligible: () => {
            throw failure;
          },
        },
        recorded(responses),
      ),
    });

    await expect(drive.get(fixture.url)).rejects.toBe(failure);
    expect(fixture.calls).toBe(1);
    expect(responses[0]?.bodyUsed).toBe(true);
  });

  test('cancels an independent stream when effect throws', async () => {
    const fixture = respond();
    const failure = new Error('effect failed');
    let cancelledWith: unknown;
    const stream = new ReadableStream<Uint8Array>(
      {
        cancel(reason) {
          cancelledWith = reason;
        },
      },
      { highWaterMark: 0 },
    );
    const drive = new Drive({
      transport: repeat({
        eligible: () => true,
        effect: (_attempt, { res }) => {
          res.stream = stream;
          throw failure;
        },
      }),
    });

    await expect(drive.get(fixture.url)).rejects.toBe(failure);
    await Promise.resolve();

    expect(fixture.calls).toBe(1);
    expect(cancelledWith).toBe(failure);
  });

  test('resolves delay only between attempts', async () => {
    const fixture = respond();
    const delays: Array<{ attempt: number; path: string }> = [];
    const drive = new Drive({
      transport: repeat({
        eligible: async (attempt) => attempt < 3,
        delay: (attempt, context) => {
          delays.push({ attempt, path: context.path });
          return 0;
        },
      }),
    });

    await drive.get(fixture.url);

    expect(fixture.calls).toBe(3);
    expect(delays).toEqual([
      { attempt: 1, path: '/users' },
      { attempt: 2, path: '/users' },
    ]);
  });

  test('uses the eligible snapshot when resolving delay', async () => {
    const fixture = respond();
    let eligibleSnapshot: unknown;
    let delaySnapshot: unknown;
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt, context) => {
          if (attempt === 1) eligibleSnapshot = context;
          return attempt < 2;
        },
        delay: (_attempt, context) => {
          delaySnapshot = context;
          return 0;
        },
      }),
    });

    await drive.get(fixture.url);

    expect(delaySnapshot).toBe(eligibleSnapshot);
  });

  test('discards the response when delay throws', async () => {
    const fixture = respond();
    const failure = new Error('delay failed');
    const responses: Response[] = [];
    const drive = new Drive({
      transport: repeat(
        {
          eligible: () => true,
          delay: () => {
            throw failure;
          },
        },
        recorded(responses),
      ),
    });

    await expect(drive.get(fixture.url)).rejects.toBe(failure);
    expect(fixture.calls).toBe(1);
    expect(responses[0]?.bodyUsed).toBe(true);
  });

  test('cancels an unread intermediate response body', async () => {
    const fixture = respond((attempt) =>
      Response.json({ attempt }, { status: attempt === 1 ? 503 : 200 }),
    );
    const responses: Response[] = [];
    const drive = new Drive({
      transport: repeat(
        { eligible: (_attempt, { res }) => res.status === 503 },
        recorded(responses),
      ),
    });

    await drive.get(fixture.url);

    expect(fixture.calls).toBe(2);
    expect(responses[0]?.bodyUsed).toBe(true);
  });

  test('cancels an independent intermediate stream before retrying', async () => {
    const fixture = respond((attempt) =>
      Response.json({ attempt }, { status: attempt === 1 ? 503 : 200 }),
    );
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => attempt < 2,
        effect: (_, { res }) => {
          res.stream = stream;
        },
      }),
    });

    const body = await drive.get<{ attempt: number }>(fixture.url);
    await Promise.resolve();

    expect(fixture.calls).toBe(2);
    expect(cancelled).toBe(true);
    expect(body).toEqual({ attempt: 2 });
  });

  test('cancels a locked intermediate stream that wraps the raw body', async () => {
    const fixture = respond(openFirstBody);
    let cancelled = false;
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => attempt < 2,
        effect: (_, { res }) => {
          const body = res.raw?.body;
          if (!body) throw new Error('missing response body');
          const reader = body.getReader();
          res.stream = new ReadableStream<Uint8Array>({
            async cancel(reason) {
              cancelled = true;
              await reader.cancel(reason);
              reader.releaseLock();
            },
          });
        },
      }),
    });

    const result = await drive.get<{ attempt: number }>(fixture.url);
    await Promise.resolve();

    expect(fixture.calls).toBe(2);
    expect(cancelled).toBe(true);
    expect(result).toEqual({ attempt: 2 });
  });

  test('passes the original response to eligible by reference', async () => {
    const fixture = respond();
    const responses: Response[] = [];
    let seen: Response | undefined;
    const drive = new Drive({
      transport: repeat(
        {
          eligible: (_attempt, { res }) => {
            seen = res.raw;
            return false;
          },
        },
        recorded(responses),
      ),
    });

    expect(await drive.get<{ attempt: number }>(fixture.url)).toEqual({
      attempt: 1,
    });
    expect(seen === responses[0]).toBe(true);
  });

  test('keeps the res object held by middleware current across attempts', async () => {
    let attempts = 0;
    const seen: unknown[] = [];
    const drive = new Drive({
      transport: repeat(
        { eligible: (attempt, { res }) => res.status === 503 && attempt < 2 },
        async () => {
          attempts += 1;
          return attempts === 1
            ? new Response('busy', { status: 503 })
            : Response.json({ ok: true });
        },
      ),
    }).use('*', async ({ res }, next) => {
      await next();
      seen.push(res.status, res.body);
    });

    const context = await drive.request({ api: 'https://api.test/users' });

    expect(seen).toEqual([200, { ok: true }]);
    expect(context.res.status).toBe(200);
  });

  test('cancels a partially read intermediate body after the reader releases its lock', async () => {
    const fixture = respond(openFirstBody);
    const responses: Response[] = [];
    let body: ReadableStream<Uint8Array> | undefined;
    const send = repeat(
      {
        eligible: (attempt) => attempt < 2,
        effect: async (_attempt, { res }) => {
          const { raw } = res;
          if (!raw?.body) throw new Error('missing response body');
          body = raw.body;
          const reader = body.getReader();
          expect((await reader.read()).done).toBe(false);
          reader.releaseLock();
          expect(raw.bodyUsed).toBe(true);
          spyOn(body, 'cancel');
        },
      },
      recorded(responses),
    );

    try {
      const drive = new Drive({ transport: send });
      const result = await drive.get<{ attempt: number }>(fixture.url);
      expect(result).toEqual({ attempt: 2 });
      expect(responses[0]?.body === body).toBe(true);
      expect(body?.cancel).toHaveBeenCalledTimes(1);
    } finally {
      await body?.cancel();
    }
  });

  test('does not wait for an abandoned response clone to be cancelled', async () => {
    const fixture = respond(openFirstBody);
    let clone: Response | undefined;
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt, context) => {
          if (attempt === 1) clone = context.res.raw?.clone();
          return attempt < 2;
        },
      }),
    });

    const request = drive.get(fixture.url);
    await waitUntil(() => fixture.calls === 2);
    const callsBeforeReleasingClone = fixture.calls;
    await clone?.body?.cancel();
    await request;

    expect(callsBeforeReleasingClone).toBe(2);
  });

  test('skips the snapshot and eligible when cancelled after fetch', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled after fetch');
    const context = new DriveContext('data:text/plain,ok', {
      signal: controller.signal,
    });
    const { decode } = context;
    context.decode = (response) => {
      decode(response);
      controller.abort(reason);
    };
    const snapshot = spyOn(context, 'toSnap');
    const eligible = mock(() => false);
    const transport = repeat({ eligible });

    await expect(transport(context)).rejects.toBe(reason);
    expect(context.res.status).toBe(200);
    expect(context.res.raw?.bodyUsed).toBe(true);
    expect(snapshot).not.toHaveBeenCalled();
    expect(eligible).not.toHaveBeenCalled();
  });

  test.each([
    true,
    false,
  ])('stops after cancellation while eligible is pending (result: %p)', async (result) => {
    const fixture = respond();
    const controller = new AbortController();
    const reason = new Error('cancelled during eligibility check');
    const entered = Promise.withResolvers<void>();
    const decision = Promise.withResolvers<boolean>();
    const calls: string[] = [];
    const responses: Response[] = [];
    const drive = new Drive({
      transport: repeat(
        {
          eligible: () => {
            entered.resolve();
            return decision.promise;
          },
          effect: () => {
            calls.push('effect');
          },
          delay: () => {
            calls.push('delay');
            return 0;
          },
        },
        recorded(responses),
      ),
    });

    const request = drive.get({
      api: fixture.url,
      signal: controller.signal,
      parser: async () => {
        calls.push('parse');
      },
    });
    await entered.promise;
    controller.abort(reason);
    decision.resolve(result);

    await expect(request).rejects.toBe(reason);
    expect(calls).toEqual([]);
    expect(fixture.calls).toBe(1);
    expect(responses[0]?.bodyUsed).toBe(true);
  });

  test('skips delay after cancellation while effect is pending', async () => {
    const fixture = respond();
    const controller = new AbortController();
    const reason = new Error('cancelled during effect');
    const entered = Promise.withResolvers<Response | undefined>();
    const effect = Promise.withResolvers<void>();
    let delayCalls = 0;
    const drive = new Drive({
      transport: repeat({
        eligible: () => true,
        effect: (_attempt, { res }) => {
          entered.resolve(res.raw);
          return effect.promise;
        },
        delay: () => {
          delayCalls += 1;
          return 0;
        },
      }),
    });

    const request = drive.get({ api: fixture.url, signal: controller.signal });
    const response = await entered.promise;
    controller.abort(reason);
    effect.resolve();

    await expect(request).rejects.toBe(reason);
    expect(delayCalls).toBe(0);
    expect(fixture.calls).toBe(1);
    expect(response?.bodyUsed).toBe(true);
  });

  test('aborts while waiting for the next attempt', async () => {
    const fixture = respond();
    const controller = new AbortController();
    const reason = new Error('stopped');
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => attempt < 2,
        delay: () => {
          queueMicrotask(() => controller.abort(reason));
          return 60_000;
        },
      }),
    });

    await expect(
      drive.get(fixture.url, undefined, { signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(fixture.calls).toBe(1);
  });

  test('rejects before sending when the request signal is already aborted', async () => {
    const fixture = respond();
    const controller = new AbortController();
    const failure = new Error('already stopped');
    let eligibleCalls = 0;
    controller.abort(failure);
    const drive = new Drive({
      transport: repeat({
        eligible: () => {
          eligibleCalls += 1;
          return true;
        },
      }),
    });

    await expect(
      drive.get(fixture.url, undefined, { signal: controller.signal }),
    ).rejects.toBe(failure);
    expect(fixture.calls).toBe(0);
    expect(eligibleCalls).toBe(0);
  });

  test('propagates a later fetch rejection without evaluating eligible again', async () => {
    const fixture = respond();
    const attempts: number[] = [];
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => {
          attempts.push(attempt);
          return true;
        },
        effect: (_attempt, context) => {
          context.api = 'http://[invalid';
        },
      }),
    });

    await expect(drive.get(fixture.url)).rejects.toBeInstanceOf(TypeError);
    expect(fixture.calls).toBe(1);
    expect(attempts).toEqual([1]);
  });

  test('clears the previous response before sending again', async () => {
    let attempts = 0;
    const failure = new TypeError('network down');
    const seen: unknown[] = [];
    const drive = new Drive({
      transport: repeat(
        { eligible: (attempt, { res }) => res.status === 503 && attempt < 2 },
        async () => {
          attempts += 1;
          if (attempts > 1) throw failure;
          return new Response('busy', { status: 503 });
        },
      ),
    }).use('*', async ({ res }, next) => {
      try {
        await next();
      } catch (error) {
        seen.push({ ...res });
        throw error;
      }
    });

    await expect(drive.get('https://api.test/users')).rejects.toBe(failure);
    expect(seen).toEqual([{}]);
  });

  test('rejects rather than replaying a consumed ReadableStream request body', async () => {
    const uploads: string[] = [];
    const fixture = respond(async (attempt, request) => {
      uploads.push(await request.text());
      return Response.json({ attempt });
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('one shot'));
        controller.close();
      },
    });
    const drive = new Drive({
      transport: repeat({ eligible: (attempt) => attempt < 2 }),
    });

    await expect(drive.post(fixture.url, undefined, { body })).rejects.toThrow(
      'Drive repeat cannot replay a ReadableStream body; supply a fresh body in effect',
    );
    expect(fixture.calls).toBe(1);
    expect(uploads).toEqual(['one shot']);
  });

  test('repeats a one-shot body when effect supplies a fresh stream', async () => {
    const uploads: string[] = [];
    const fixture = respond(async (attempt, request) => {
      uploads.push(await request.text());
      return Response.json({ attempt });
    });
    const stream = (value: string) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(value));
          controller.close();
        },
      });
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => attempt < 2,
        effect: (_attempt, context) => {
          context.req.body = stream('second');
        },
      }),
    });

    const body = await drive.post<{ attempt: number }>(fixture.url, undefined, {
      body: stream('first'),
    });

    expect(body).toEqual({ attempt: 2 });
    expect(fixture.calls).toBe(2);
    expect(uploads).toEqual(['first', 'second']);
  });

  test('awaits effect before delay and applies mutations to the next send', async () => {
    const order: string[] = [];
    const fixture = respond((attempt, request) => {
      order.push(
        `fetch:${attempt}:${request.headers.get('Authorization') ?? 'none'}`,
      );
      return Response.json({ attempt });
    });
    const drive = new Drive({
      transport: repeat({
        eligible: (attempt) => {
          order.push(`eligible:${attempt}`);
          return attempt < 2;
        },
        effect: async (attempt, context) => {
          await Promise.resolve();
          order.push(`effect:${attempt}`);
          context.req.headers.set('Authorization', 'Bearer refreshed');
        },
        delay: (attempt) => {
          order.push(`delay:${attempt}`);
          return 0;
        },
      }),
    });

    await drive.get(fixture.url);

    expect(order).toEqual([
      'fetch:1:none',
      'eligible:1',
      'effect:1',
      'delay:1',
      'fetch:2:Bearer refreshed',
      'eligible:2',
    ]);
  });

  test('propagates effect errors without starting another send', async () => {
    const fixture = respond();
    const failure = new Error('refresh failed');
    const responses: Response[] = [];
    const drive = new Drive({
      transport: repeat(
        {
          eligible: () => true,
          effect: () => {
            throw failure;
          },
        },
        recorded(responses),
      ),
    });

    await expect(drive.get(fixture.url)).rejects.toBe(failure);
    expect(fixture.calls).toBe(1);
    expect(responses[0]?.bodyUsed).toBe(true);
  });

  test('wraps an inner transport on every attempt', async () => {
    const fixture = respond();
    const seen: string[] = [];
    const inner = sender();
    const drive = new Drive({
      transport: repeat({ eligible: (attempt) => attempt < 3 }, (context) => {
        seen.push(context.api);
        return inner(context);
      }),
    });

    await drive.get(fixture.url);

    expect(fixture.calls).toBe(3);
    expect(seen).toEqual([fixture.url, fixture.url, fixture.url]);
  });

  test('can be supplied as a per-request transport', async () => {
    const fixture = respond();
    const drive = new Drive();

    await drive.get(fixture.url, undefined, {
      transport: repeat({ eligible: (attempt) => attempt < 2 }),
    });

    expect(fixture.calls).toBe(2);
  });
});
