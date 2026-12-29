import { describe, expect, test } from 'bun:test';

import type { Middleware } from './compose';
import { compose } from './compose';

describe('compose', () => {
  test('runs middlewares in onion order', async () => {
    const calls: string[] = [];
    const middlewares: Middleware<{ value: number }>[] = [
      async (context, next) => {
        calls.push('a:start');
        context.value += 1;
        await next();
        calls.push('a:end');
      },
      async (context, next) => {
        calls.push('b:start');
        context.value += 1;
        await next();
        calls.push('b:end');
      },
    ];
    const context = { value: 0 };

    await compose(middlewares)(context, async () => {
      calls.push('next');
      context.value += 1;
    });

    expect(context.value).toBe(3);
    expect(calls).toEqual(['a:start', 'b:start', 'next', 'b:end', 'a:end']);
  });

  test('rejects when next is called more than once', async () => {
    const middleware: Middleware<object> = async (_, next) => {
      await next();
      await next();
    };

    await expect(compose([middleware])({})).rejects.toThrow(
      'next() called multiple times',
    );
  });

  test('turns a synchronous middleware throw into a rejected next()', async () => {
    const failure = new Error('boom');
    let caught: unknown;
    const middlewares: Middleware<object>[] = [
      async (_, next) => {
        const pending = next();
        expect(pending).toBeInstanceOf(Promise);
        await pending.catch((error: unknown) => {
          caught = error;
        });
      },
      () => {
        throw failure;
      },
    ];

    await compose(middlewares)({});

    expect(caught).toBe(failure);
  });

  test('rejects instead of throwing when the first middleware throws synchronously', async () => {
    const failure = new Error('boom');
    const run = compose<object>([
      () => {
        throw failure;
      },
    ]);

    let pending: Promise<void> | undefined;
    expect(() => {
      pending = run({});
    }).not.toThrow();
    await expect(pending).rejects.toBe(failure);
  });

  test('runs final next when no middlewares are provided', async () => {
    const calls: string[] = [];

    await compose<object>([])({}, async () => {
      calls.push('next');
    });

    expect(calls).toEqual(['next']);
  });

  test('resolves when no middleware and no final next are provided', async () => {
    await expect(compose<object>([])({})).resolves.toBeUndefined();
  });
});
