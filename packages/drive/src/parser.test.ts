import { describe, expect, test } from 'bun:test';

import { DriveContext } from './context';
import { parser } from './parser';

function context(type?: string): DriveContext {
  const ctx = new DriveContext('https://api.test/resource');
  if (type) ctx.res.type = type;
  return ctx;
}

function withoutReadableBody(
  response: Response,
  body: null | undefined = null,
): Response {
  Object.defineProperty(response, 'body', {
    configurable: true,
    value: body,
  });
  return response;
}

describe('parser', () => {
  test('records status and headers from the response', async () => {
    const ctx = context();
    await parser(Response.json({ ok: true }, { status: 202 }), ctx);

    expect(ctx.res.status).toBe(202);
    expect(ctx.res.headers?.get('Content-Type')).toContain('application/json');
    expect(ctx.res.type).toBe('json');
    expect(ctx.res.body).toEqual({ ok: true });
  });

  test('parses a JSON body when the response type is json', async () => {
    const ctx = context('json');
    await parser(Response.json({ id: 7 }), ctx);

    expect(ctx.res.body).toEqual({ id: 7 });
  });

  test('parses JSON without a readable response body', async () => {
    const ctx = context();
    const response = withoutReadableBody(Response.json({ id: 7 }));

    await parser(response, ctx);

    expect(ctx.res.body).toEqual({ id: 7 });
  });

  test('leaves an empty JSON response body undefined', async () => {
    const ctx = context('json');
    await parser(
      new Response('', {
        headers: { 'Content-Type': 'application/json' },
      }),
      ctx,
    );

    expect(ctx.res.body).toBeUndefined();
  });

  test('leaves a whitespace-only JSON response body undefined', async () => {
    const ctx = context('json');
    await parser(
      new Response(' \n\t', {
        headers: { 'Content-Type': 'application/json' },
      }),
      ctx,
    );

    expect(ctx.res.body).toBeUndefined();
  });

  test('preserves an explicit JSON null', async () => {
    const ctx = new DriveContext<{ id: number } | null>('/api/user');

    await parser(Response.json(null), ctx);

    expect(ctx.res.body).toBeNull();
  });

  test('parses JSON that is padded with surrounding whitespace', async () => {
    const ctx = context();
    await parser(
      new Response('  {"id":7}  ', {
        headers: { 'Content-Type': 'application/json' },
      }),
      ctx,
    );

    expect(ctx.res.body).toEqual({ id: 7 });
  });

  test('rejects a JSON media type whose body is not JSON', async () => {
    const ctx = context();
    const response = new Response('{', {
      headers: { 'Content-Type': 'application/json' },
    });

    await expect(parser(response, ctx)).rejects.toBeInstanceOf(SyntaxError);
    expect(ctx.res.body).toBeUndefined();
    expect(response.bodyUsed).toBe(true);
  });

  test('leaves a response without a body undefined', async () => {
    const ctx = context('txt');

    await parser(new Response(null, { status: 204 }), ctx);

    expect(ctx.res.body).toBeUndefined();
  });

  test.each([
    'text/plain',
    'text/html',
    'text/css',
    'text/xml',
    'application/xml',
  ])('reads %s as text regardless of case and parameters', async (type) => {
    const ctx = context();
    const response = new Response('hello', {
      headers: { 'Content-Type': `${type.toUpperCase()} ; charset=utf-8` },
    });

    await parser(response, ctx);

    expect(ctx.res.body).toBe('hello');
    expect(ctx.res.charset).toBe('utf-8');
  });

  test.each([
    'text/plain',
    'application/json',
  ])('decodes %s as UTF-8 while recording the declared charset', async (type) => {
    const ctx = context();
    const text = type === 'application/json' ? '"中文"' : '中文';
    const response = new Response(new TextEncoder().encode(text), {
      headers: { 'Content-Type': `${type}; charset=gbk` },
    });

    await parser(response, ctx);

    expect(ctx.res.charset).toBe('gbk');
    expect(ctx.res.body).toBe('中文');
  });

  test.each([
    'application/javascript',
    'text/javascript',
  ])('parses %s as JavaScript source text', async (type) => {
    const ctx = context();
    const source = 'export const value = 42;';
    const response = new Response(source, {
      headers: { 'Content-Type': `${type}; charset=utf-8` },
    });

    await parser(response, ctx);

    expect(ctx.res.type).toBe('js');
    expect(ctx.res.body).toBe(source);
  });

  test('parses text without a readable response body', async () => {
    const ctx = context('txt');
    const response = withoutReadableBody(new Response('plain body'), undefined);

    await parser(response, ctx);

    expect(ctx.res.body).toBe('plain body');
  });

  test('falls back to text when Content-Type is missing', async () => {
    const ctx = context();
    const response = new Response(new TextEncoder().encode('plain body'));
    expect(response.headers.has('Content-Type')).toBe(false);

    await parser(response, ctx);

    expect(ctx.res.type).toBe('txt');
    expect(ctx.res.body).toBe('plain body');
  });

  test('recognizes an attachment token before considering JSON', async () => {
    const ctx = context();
    const response = new Response('file', {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': 'AtTaChMeNt ; filename="report.json"',
      },
    });

    await parser(response, ctx);

    expect(ctx.res.type).toBe('json');
    expect(ctx.res.body).toBeInstanceOf(Blob);
  });

  test.each([
    'inline; filename="attachment.txt"',
    'x-attachment',
  ])('ignores attachment substrings in %s', async (disposition) => {
    const ctx = context();
    const response = new Response('{"id":7}', {
      headers: {
        'Content-Type': 'Application/Problem+JSON; charset="utf-8"',
        'Content-Disposition': disposition,
      },
    });

    await parser(response, ctx);

    expect(ctx.res.type).toBe('json');
    expect(ctx.res.body).toEqual({ id: 7 });
  });

  test('gives the receiver priority over attachments', async () => {
    const ctx = context();
    const response = new Response('file', {
      headers: { 'Content-Disposition': 'attachment' },
    });

    await parser(response, ctx, { receiver: () => undefined });

    expect(ctx.res.body).toBeUndefined();
    await expect(new Response(ctx.res.stream).text()).resolves.toBe('file');
  });

  test('returns a Blob for attachment responses', async () => {
    const ctx = context();
    const response = new Response('file-contents', {
      headers: { 'Content-Disposition': 'attachment; filename="report.txt"' },
    });

    await parser(response, ctx);

    expect(ctx.res.body).toBeInstanceOf(Blob);
  });

  test('parses an attachment without a readable response body', async () => {
    const ctx = context();
    const response = withoutReadableBody(
      new Response('file-contents', {
        headers: {
          'Content-Disposition': 'attachment; filename="report.txt"',
        },
      }),
    );

    await parser(response, ctx);

    expect(await (ctx.res.body as Blob).text()).toBe('file-contents');
  });

  test.each([
    204, 205, 304,
  ])('leaves a bodyless %s response undefined', async (status) => {
    const ctx = context('txt');
    const receiver = () => {
      throw new Error('bodyless responses must not notify a receiver');
    };

    await parser(new Response(null, { status }), ctx, { receiver });

    expect(ctx.res.body).toBeUndefined();
    expect(ctx.res.stream).toBeUndefined();
  });

  test('recognizes HEAD from the context and cancels its body', async () => {
    const ctx = new DriveContext('/api/resource', { method: 'HEAD' });
    const response = new Response('ignored');

    await parser(response, ctx, {
      receiver: () => {
        throw new Error('HEAD responses must not notify a receiver');
      },
    });

    expect(ctx.res.body).toBeUndefined();
    expect(ctx.res.stream).toBeUndefined();
    expect(response.bodyUsed).toBe(true);
  });

  test('rejects a receiver when no readable response body is available', async () => {
    const ctx = context('txt');
    const response = withoutReadableBody(new Response('buffered'));

    await expect(
      parser(response, ctx, { receiver: () => undefined }),
    ).rejects.toThrow('Drive receiver requires a readable response body');
    expect(response.bodyUsed).toBe(false);
  });

  test('parses a non-ok response instead of entering receiver mode', async () => {
    const ctx = context();
    const response = withoutReadableBody(
      Response.json({ error: 'failed' }, { status: 400 }),
    );

    await parser(response, ctx, {
      receiver: () => {
        throw new Error('non-ok responses must not notify a receiver');
      },
    });

    expect(ctx.res.body).toEqual({ error: 'failed' });
    expect(response.bodyUsed).toBe(true);
  });

  test.each([
    'application/x-protobuf',
    'application/x-ndjson',
    'text/event-stream',
  ])('leaves %s untouched and readable', async (type) => {
    const ctx = context();
    const bytes = new Uint8Array([0xff, 0, 0x80]);
    const response = new Response(bytes, {
      headers: { 'Content-Type': `${type}; charset=utf-8` },
    });

    await parser(response, ctx);

    expect(ctx.res.body).toBeUndefined();
    expect(ctx.res.stream).toBeUndefined();
    expect(response.bodyUsed).toBe(false);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  test('keeps the category of a recognized binary response', async () => {
    const ctx = context();
    await parser(
      new Response('bytes', {
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
      ctx,
    );

    expect(ctx.res.type).toBe('bin');
    expect(ctx.res.body).toBeUndefined();
  });

  test('preserves raw and reports progress while the monitored stream is read', async () => {
    const ctx = context('txt');
    const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const response = new Response(stream, {
      status: 206,
      headers: {
        'Content-Length': '6',
        'X-Trace': 'one',
      },
    });
    ctx.res.raw = response;

    const events: Array<{
      loaded: number;
      total: number | undefined;
      percentage: number | undefined;
      done: boolean;
      bytes: number | undefined;
      hasReader: boolean;
      sameContext: boolean;
    }> = [];
    await parser(response, ctx, {
      receiver: (event) => {
        const { loaded, total, percentage, done, value } = event;
        events.push({
          loaded,
          total,
          percentage,
          done,
          bytes: value?.byteLength,
          hasReader: 'reader' in event,
          sameContext: event.context === ctx,
        });
      },
    });

    const result = await new Response(ctx.res.stream).arrayBuffer();

    expect([...new Uint8Array(result)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ctx.res.raw).toBe(response);
    expect(ctx.res.raw.status).toBe(206);
    expect(ctx.res.raw.headers.get('X-Trace')).toBe('one');
    expect(events).toEqual([
      {
        loaded: 3,
        total: 6,
        percentage: 50,
        done: false,
        bytes: 3,
        hasReader: false,
        sameContext: true,
      },
      {
        loaded: 6,
        total: 6,
        percentage: 100,
        done: false,
        bytes: 3,
        hasReader: false,
        sameContext: true,
      },
      {
        loaded: 6,
        total: 6,
        percentage: 100,
        done: true,
        bytes: undefined,
        hasReader: false,
        sameContext: true,
      },
    ]);
    expect(events.filter(({ done }) => done)).toHaveLength(1);
  });

  test('streams without Content-Length and omits total and percentage', async () => {
    const ctx = context('txt');
    const response = new Response('abc');
    ctx.res.raw = response;
    const events: Array<{
      loaded: number;
      total: number | undefined;
      percentage: number | undefined;
      done: boolean;
      hasTotal: boolean;
      hasPercentage: boolean;
    }> = [];

    await parser(response, ctx, {
      receiver: (event) => {
        const { loaded, total, percentage, done } = event;
        events.push({
          loaded,
          total,
          percentage,
          done,
          hasTotal: 'total' in event,
          hasPercentage: 'percentage' in event,
        });
      },
    });

    await expect(new Response(ctx.res.stream).text()).resolves.toBe('abc');
    expect(events).toEqual([
      {
        loaded: 3,
        total: undefined,
        percentage: undefined,
        done: false,
        hasTotal: false,
        hasPercentage: false,
      },
      {
        loaded: 3,
        total: undefined,
        percentage: undefined,
        done: true,
        hasTotal: false,
        hasPercentage: false,
      },
    ]);
  });

  test('omits total and percentage after loaded bytes exceed Content-Length', async () => {
    const ctx = context();
    const response = new Response('abcd', {
      headers: { 'Content-Length': '2', 'Content-Type': 'text/plain' },
    });
    const events: Array<{
      loaded: number;
      total: number | undefined;
      percentage: number | undefined;
      done: boolean;
      hasTotal: boolean;
      hasPercentage: boolean;
    }> = [];

    await parser(response, ctx, {
      receiver: (event) => {
        const { loaded, total, percentage, done } = event;
        events.push({
          loaded,
          total,
          percentage,
          done,
          hasTotal: 'total' in event,
          hasPercentage: 'percentage' in event,
        });
      },
    });

    await expect(new Response(ctx.res.stream).text()).resolves.toBe('abcd');
    expect(events).toEqual([
      {
        loaded: 4,
        total: undefined,
        percentage: undefined,
        done: false,
        hasTotal: false,
        hasPercentage: false,
      },
      {
        loaded: 4,
        total: undefined,
        percentage: undefined,
        done: true,
        hasTotal: false,
        hasPercentage: false,
      },
    ]);
  });

  test('omits total and percentage when the stream ends short of Content-Length', async () => {
    const ctx = context();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    });
    const response = new Response(stream, {
      headers: { 'Content-Length': '6' },
    });
    const events: Array<{
      loaded: number;
      total: number | undefined;
      percentage: number | undefined;
      done: boolean;
    }> = [];

    await parser(response, ctx, {
      receiver: ({ loaded, total, percentage, done }) => {
        events.push({ loaded, total, percentage, done });
      },
    });

    await expect(new Response(ctx.res.stream).arrayBuffer()).resolves.toEqual(
      new Uint8Array([1, 2, 3]).buffer,
    );
    expect(events).toEqual([
      { loaded: 3, total: 6, percentage: 50, done: false },
      { loaded: 3, total: undefined, percentage: undefined, done: true },
    ]);
  });

  test.each([
    'gzip',
    'br',
    'gzip, br',
  ])('omits encoded length for a decoded %s stream', async (encoding) => {
    const ctx = context();
    const response = new Response('decoded', {
      headers: { 'Content-Encoding': encoding, 'Content-Length': '3' },
    });
    const events: Array<{ loaded: number; done: boolean }> = [];

    await parser(response, ctx, {
      receiver: (event) => {
        expect('total' in event).toBe(false);
        expect('percentage' in event).toBe(false);
        const { loaded, done } = event;
        events.push({ loaded, done });
      },
    });

    await expect(new Response(ctx.res.stream).text()).resolves.toBe('decoded');
    expect(events).toEqual([
      { loaded: 7, done: false },
      { loaded: 7, done: true },
    ]);
  });

  test('uses Content-Length for identity encoding', async () => {
    const ctx = context();
    const response = new Response('abc', {
      headers: { 'Content-Encoding': 'Identity', 'Content-Length': '3' },
    });

    await parser(response, ctx, {
      receiver: ({ total, percentage }) => {
        expect(total).toBe(3);
        expect(percentage).toBe(100);
      },
    });

    await expect(new Response(ctx.res.stream).text()).resolves.toBe('abc');
  });

  test('pulls on demand and forwards cancellation to the source reader', async () => {
    const ctx = context('bin');
    const reason = new Error('stop');
    let pulls = 0;
    let cancelledWith: unknown;
    const source = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls += 1;
          controller.enqueue(new Uint8Array([pulls]));
        },
        cancel(value) {
          cancelledWith = value;
        },
      },
      { highWaterMark: 0 },
    );
    const response = new Response(source, {
      status: 206,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Metadata': 'preserved',
      },
    });
    ctx.res.raw = response;
    const events: boolean[] = [];

    await parser(response, ctx, {
      receiver: ({ done }) => events.push(done),
    });
    expect(ctx.res.raw).toBe(response);
    expect(ctx.res.status).toBe(206);
    expect(ctx.res.type).toBe('bin');
    expect(ctx.res.headers?.get('X-Metadata')).toBe('preserved');
    await Promise.resolve();
    expect(pulls).toBe(0);

    const reader = ctx.res.stream!.getReader();
    await expect(reader.read()).resolves.toEqual({
      value: new Uint8Array([1]),
      done: false,
    });
    expect(pulls).toBe(1);
    await Promise.resolve();
    expect(pulls).toBe(1);

    await expect(reader.read()).resolves.toEqual({
      value: new Uint8Array([2]),
      done: false,
    });
    expect(pulls).toBe(2);

    await reader.cancel(reason);
    expect(cancelledWith).toBe(reason);
    expect(events).toEqual([false, false]);
    expect(ctx.res.raw).toBe(response);
    expect(ctx.res.status).toBe(206);
    expect(ctx.res.headers?.get('X-Metadata')).toBe('preserved');
    expect(response.body?.locked).toBe(false);
  });

  test.each([
    false,
    true,
  ])('allows the receiver to cancel the reader (throws after cancel: %s)', async (throws) => {
    const ctx = context();
    const reason = new Error('stop');
    const upstream = Promise.withResolvers<void>();
    const reasons: unknown[] = [];
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1]));
        },
        cancel(reason) {
          reasons.push(reason);
          return upstream.promise;
        },
      }),
    );
    const events: boolean[] = [];
    let cancellation: Promise<void> | undefined;
    await parser(response, ctx, {
      receiver: ({ done }) => {
        events.push(done);
        cancellation = reader.cancel(reason);
        if (throws) throw new Error('receiver failed after cancellation');
      },
    });

    const reader = ctx.res.stream!.getReader();
    expect((await reader.read()).done).toBe(true);
    expect(response.body?.locked).toBe(true);
    upstream.resolve();
    await cancellation;

    expect(response.body?.locked).toBe(false);
    expect(reasons).toEqual([reason]);
    expect(events).toEqual([false]);
  });

  test('errors the monitored stream when the source reader fails', async () => {
    const ctx = context('bin');
    const failure = new Error('source failed');
    const source = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.error(failure);
        },
      },
      { highWaterMark: 0 },
    );
    const response = new Response(source);
    ctx.res.raw = response;
    const events: boolean[] = [];

    await parser(response, ctx, {
      receiver: ({ done }) => events.push(done),
    });

    await expect(ctx.res.stream!.getReader().read()).rejects.toBe(failure);
    expect(events).toEqual([]);
    expect(ctx.res.raw).toBe(response);
    expect(response.body?.locked).toBe(false);
  });

  test('cancels the source when the receiver throws for a chunk', async () => {
    const ctx = context('bin');
    const failure = new Error('receiver failed');
    let cancelledWith: unknown;
    const response = new Response(
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            controller.enqueue(new Uint8Array([1]));
          },
          cancel(reason) {
            cancelledWith = reason;
          },
        },
        { highWaterMark: 0 },
      ),
    );

    await parser(response, ctx, {
      receiver: () => {
        throw failure;
      },
    });

    await expect(ctx.res.stream!.getReader().read()).rejects.toBe(failure);
    expect(cancelledWith).toBe(failure);
    expect(response.body?.locked).toBe(false);
  });

  test('reports receiver errors without waiting for source cancellation', async () => {
    const ctx = context('bin');
    const failure = new Error('receiver failed');
    let cancelCalled = false;
    const response = new Response(
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            controller.enqueue(new Uint8Array([1]));
          },
          cancel() {
            cancelCalled = true;
            return new Promise<void>(() => undefined);
          },
        },
        { highWaterMark: 0 },
      ),
    );

    await parser(response, ctx, {
      receiver: () => {
        throw failure;
      },
    });

    await expect(ctx.res.stream!.getReader().read()).rejects.toBe(failure);
    expect(cancelCalled).toBe(true);
    expect(response.body?.locked).toBe(false);
  });

  test('errors the monitored stream when the final receiver event throws', async () => {
    const ctx = context('bin');
    const failure = new Error('completion failed');
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close();
        },
      }),
    );

    await parser(response, ctx, {
      receiver: ({ done }) => {
        if (done) throw failure;
      },
    });

    await expect(ctx.res.stream!.getReader().read()).rejects.toBe(failure);
    expect(response.body?.locked).toBe(false);
  });
});
