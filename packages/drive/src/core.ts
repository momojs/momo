import { optional, TimeoutError } from '@momots/core';
import { isArray, isObjectType, once } from 'remeda';

import { DriveContext } from './context.js';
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
  DriveOpts,
  DriveParams,
  DriveParser,
  DrivePattern,
  DriveStagePrepare,
  DriveStageReceive,
  DriveStageSend,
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

function assertFetched<T>(
  context: DriveContext<T>,
): asserts context is DriveFetchedContext<T> {
  const { raw, headers, status } = context.res;
  if (!raw || !headers || typeof status !== 'number') {
    throw new TypeError(
      'Drive send stage must set res.raw, res.status, and res.headers',
    );
  }
}

function assertBodyOnly(options: { receiver?: unknown }): void {
  if (options.receiver !== undefined) {
    throw new TypeError('Drive receiver requires request()');
  }
}

function fetchedBoundary<T>(): DriveMiddleware<T> {
  return async (context, next) => {
    assertFetched(context);
    await next();
  };
}

function encoding<T>(stringify: DriveDataStringify): DriveMiddleware<T> {
  return async (context, next) => {
    encode(context, stringify);
    await next();
  };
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

const prepare: DriveStagePrepare =
  ({ timeout }) =>
  async (ctx, next) => {
    if (isTimeout(timeout)) {
      const controller = new AbortController();
      ctx.req.signal = combined(ctx, controller);
      const timer = setTimeout(() => {
        controller.abort(new TimeoutError(timeout));
      }, timeout);
      try {
        await next();
      } finally {
        clearTimeout(timer);
      }
    } else {
      await next();
    }
  };

const send: DriveStageSend =
  ({ transport }) =>
  async (ctx, next) => {
    const response = await transport(ctx);
    ctx.res.raw = response;
    ctx.decode(response);
    await next();
  };

const receive: DriveStageReceive =
  ({ parse, receiver }) =>
  async (ctx, next) => {
    assertFetched(ctx);
    await parse(ctx.res.raw, ctx, optional({ receiver }));
    await next();
  };

type DriveArgs<T> =
  | [options: DriveMethodOptions<T>]
  | [api: string, data?: object, init?: DriveMethodInit<T>];

export class Drive implements DriveHttp {
  private readonly middlewares: DriveMiddlewareEntry[];

  private readonly stamp: (() => string) | undefined;

  private readonly parser: DriveParser;

  private readonly stringifier: DriveDataStringify;

  private readonly transport: DriveTransport;

  private readonly prepare: DriveStagePrepare;

  private readonly send: DriveStageSend;

  private readonly receive: DriveStageReceive;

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
    const {
      stamp,
      stages = {},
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
    this.prepare = stages.prepare ?? prepare;
    this.send = stages.send ?? send;
    this.receive = stages.receive ?? receive;

    this.derived();
  }

  public use = (
    pattern: DrivePattern,
    middleware: DriveMiddleware, //
  ) => {
    this.middlewares.push([pattern, middleware]);
    return this;
  };

  public request = async <T>({
    api,
    data,
    timeout,
    receiver,
    stages = {},
    middlewares = [],
    parser = this.parser,
    transport = this.transport,
    stringifier = this.stringifier,
    ...rest
  }: DriveOpts<T>) => {
    const {
      prepare = this.prepare,
      send = this.send,
      receive = this.receive, //
    } = stages;

    const context = new DriveContext<T>(
      api,
      optional({
        ...rest,
        data,
        id: this.stamp?.(),
      }),
    );

    const matched = filtering(
      context.path,
      this.middlewares,
      once(() => context.toSnap()),
    );

    const composed = compose<DriveContext<T>>([
      ...matched,
      ...middlewares,
      encoding(stringifier),
      prepare(optional({ timeout })),
      send({ transport }),
      fetchedBoundary(),
      receive(optional({ parse: parser, receiver })),
    ]);

    try {
      await composed(context);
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
