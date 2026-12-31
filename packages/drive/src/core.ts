import { optional, TimeoutError } from '@momots/core';
import { isArray, isObjectType, once } from 'remeda';

import { DriveContext } from './context.js';
import { aborted } from './error.js';
import { isBodiless } from './guard/is-bodiless.js';
import { isTimeout } from './guard/is-timeout.js';
import { parser } from './parser.js';
import { sender } from './transports/sender.js';
import type {
  DriveConstructorParams,
  DriveDataStringify,
  DriveFetchedContext,
  DriveHttp,
  DriveHttpMethod,
  DriveMethodInit,
  DriveMethodOptions,
  DriveMiddleware,
  DriveMiddlewareEntry,
  DriveNext,
  DriveOpts,
  DriveParams,
  DriveParser,
  DrivePattern,
  DrivePrepare,
  DriveTarget,
  DriveTransport,
} from './types.js';
import { encode } from './utils/codec.js';
import { compose } from './utils/compose.js';
import { discard } from './utils/discard.js';
import { filtering } from './utils/match.js';
import { combined } from './utils/signal.js';

const methods = [
  'GET',
  'PUT',
  'POST',
  'HEAD',
  'PATCH',
  'DELETE',
  'OPTIONS',
] as const satisfies readonly DriveHttpMethod[];

function over<T>(
  first: DriveTarget<T>,
  data?: object,
  init?: DriveMethodInit<T>,
): DriveMethodOptions<T> {
  if (isObjectType(first)) return first;
  return {
    api: first,
    ...optional({ data }),
    ...init,
  };
}

function toParams(arg: DriveConstructorParams): DriveParams {
  return isArray(arg) ? { middlewares: arg } : arg;
}

/** 避免旧版自定义发送逻辑被静默忽略，意外发出真实请求。 */
function assertNoStages(options: object): void {
  if ('stages' in options) {
    throw new TypeError(
      'Drive no longer supports stages. Use prepare, transport, or parser',
    );
  }
}

function assertFetched<T>(
  context: DriveContext<T>,
): asserts context is DriveFetchedContext<T> {
  const { raw, headers, status } = context.res;
  if (!raw || !headers || typeof status !== 'number') {
    throw new TypeError(
      'Drive response requires res.raw, res.status, and res.headers',
    );
  }
}

function assertBodyOnly(options: { receiver?: unknown }): void {
  if (options.receiver !== undefined) {
    throw new TypeError('Drive receiver requires request()');
  }
}

function cancelUnreachableBody<T>(
  context: DriveContext<T>,
  reason?: unknown,
): void {
  const { stream, raw } = context.res;
  discard(stream, reason);
  discard(raw?.body, reason);
}

/**
 * helper 只返回正文；正文以流或未读原始响应存在时，调用方需改用 request()。
 * 部分 Fetch 实现不暴露 response.body，无正文响应按请求方法与状态判断。
 */
function unreachable<T>({
  req,
  res,
}: DriveFetchedContext<T>): TypeError | undefined {
  const { raw, body, stream } = res;
  const unread =
    body === undefined &&
    raw.body !== null &&
    !raw.bodyUsed &&
    !isBodiless(raw, req.method);
  if (stream) return new TypeError('Drive stream response requires request()');
  if (unread) {
    return new TypeError(
      'Drive response body is unparsed; use request() to read res.raw',
    );
  }
  return undefined;
}

function extractBody<T>(context: DriveFetchedContext<T>): T {
  const reason = unreachable(context);
  cancelUnreachableBody(context, reason);
  if (reason) throw reason;
  return context.res.body as T;
}

async function withTimeout(
  context: DriveContext,
  timeout: number | undefined,
  run: DriveNext,
): Promise<void> {
  if (isTimeout(timeout)) {
    const controller = new AbortController();
    context.req.signal = combined(context, controller);
    const timer = setTimeout(() => {
      controller.abort(new TimeoutError(timeout));
    }, timeout);
    try {
      await run();
    } finally {
      clearTimeout(timer);
    }
  } else {
    await run();
  }
}

type DriveArgs<T> =
  | [options: DriveMethodOptions<T>]
  | [api: string, data?: object, init?: DriveMethodInit<T>];

export class Drive implements DriveHttp {
  private readonly middlewares: DriveMiddlewareEntry[];

  private readonly stamp: (() => string) | undefined;

  private readonly parser: DriveParser;

  private readonly stringifier: DriveDataStringify;

  private readonly transport: DriveTransport;

  private readonly prepare: DrivePrepare | undefined;

  declare get: DriveHttp['get'];
  declare put: DriveHttp['put'];
  declare head: DriveHttp['head'];
  declare post: DriveHttp['post'];
  declare patch: DriveHttp['patch'];
  declare delete: DriveHttp['delete'];
  declare options: DriveHttp['options'];

  private derived() {
    methods.forEach((method) => {
      const name = method.toLowerCase() as Lowercase<typeof method>;
      this[name] = (async (...args: DriveArgs<unknown>) => {
        const options =
          typeof args[0] === 'string'
            ? over(args[0], args[1], args[2])
            : over(args[0]);
        assertBodyOnly(options);
        return extractBody(await this.request({ ...options, method }));
      }) as DriveHttp[typeof name];
    });
  }

  constructor(opts: DriveConstructorParams = {}) {
    assertNoStages(opts);
    const {
      stamp,
      prepare,
      middlewares = [],
      parser: parse = parser,
      transport = sender(),
      stringifier = JSON.stringify, //
    } = toParams(opts);

    this.stamp = stamp;
    this.parser = parse;
    this.transport = transport;
    this.stringifier = stringifier;
    this.middlewares = [...middlewares];
    this.prepare = prepare;

    this.derived();
  }

  public use = (
    pattern: DrivePattern,
    middleware: DriveMiddleware, //
  ) => {
    this.middlewares.push([pattern, middleware]);
    return this;
  };

  public request = async <T>(options: DriveOpts<T>) => {
    assertNoStages(options);
    const {
      api,
      timeout,
      receiver,
      middlewares = [],
      prepare = this.prepare,
      parser = this.parser,
      transport = this.transport,
      stringifier = this.stringifier,
      ...rest
    } = options;

    const context = new DriveContext<T>(
      api,
      optional({
        ...rest,
        id: this.stamp?.(),
      }),
    );

    const matched = filtering(
      context.path,
      this.middlewares,
      once(() => context.toSnap()),
    );

    const composed = compose<DriveContext<T>>([...matched, ...middlewares]);
    const send = async () => {
      if (prepare) {
        aborted(context.req.signal, 'throw');
        await prepare(context);
      }
      aborted(context.req.signal, 'throw');
      const response = await transport(context);
      context.res.raw = response;
      context.decode(response);
      await parser(response, context, optional({ receiver }));
    };

    try {
      await composed(context, () => {
        encode(context, stringifier);
        return withTimeout(context, timeout, send);
      });
      assertFetched(context);
    } catch (error) {
      cancelUnreachableBody(context, error);
      throw error;
    }

    return context;
  };

  public exec = async <T>(opts: DriveOpts<T> & { receiver?: never }) => {
    assertBodyOnly(opts);
    return extractBody(await this.request(opts));
  };
}
