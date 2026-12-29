import type { Nil, Realizable } from '@momots/core';
import { cardinality, eliminate, optional, realize } from '@momots/core';
import { isString } from 'remeda';

import { aborted } from '../error.js';
import { isCsrfUrl } from '../guard/is-csrf-url.js';
import { isSafeMethod } from '../guard/is-safe-method.js';
import { sender } from '../transports/sender.js';
import type { DriveRequest, DriveTransport } from '../types.js';

export interface CsrfOptions {
  /** 每次发送前求值；只允许这个 HTTP(S) origin。 */
  origin: Realizable<string>;
  /** 每次发送前求值，默认 X-CSRF-Token。 */
  header?: Realizable<string>;
  /** 每次写请求重新读取；异步工作应观察请求的 signal。 */
  token: (options: {
    signal?: AbortSignal;
  }) => string | Nil | Promise<string | Nil>;
}

export class CsrfTokenMissingError extends Error {
  constructor() {
    super('CSRF token is missing');
    this.name = 'CsrfTokenMissingError';
  }
}

function isNonEmptyString(value: unknown): value is string {
  return isString(value) && cardinality(value.trim()) > 0;
}

function toTarget(value: string): URL {
  return new URL(value, globalThis.document?.baseURI);
}

function toOrigin(value: string): string {
  const url = new URL(value);
  if (!isCsrfUrl(url, 'origin')) {
    throw new TypeError('CSRF origin must be an HTTP(S) origin');
  }
  return url.origin;
}

function toSnapshot(req: DriveRequest) {
  return {
    ...req,
    headers: new Headers(req.headers),
  };
}

/**
 * 创建校验请求目标并附加 CSRF token 的 transport 装饰器。
 * 校验后的请求（含 token 与 redirect: 'error'）写回 context.req，作为实际发送的请求。
 *
 * @param options 可信 origin、token 解析器与可选 header 名称。
 * @param transport 内层 transport，默认 sender()。
 * @returns 校验后调用内层 transport 的 transport。
 * @example
 * const drive = new Drive({
 *   transport: csrf({
 *     origin: 'https://api.example.com',
 *     token: () => readToken(),
 *   }),
 * });
 */
export function csrf(
  { token, origin, header = 'X-CSRF-Token' }: CsrfOptions,
  transport: DriveTransport = sender(),
): DriveTransport {
  return async (context) => {
    const { api } = context;

    const req = toSnapshot(context.req);

    const { method, signal } = context.req;

    aborted(signal, 'throw');

    const target = toTarget(api);

    if (
      !isCsrfUrl(target, 'request') ||
      target.origin !== toOrigin(realize(origin))
    ) {
      throw new TypeError('CSRF request is outside the configured origin');
    }

    if (!isNonEmptyString(method)) {
      throw new TypeError('CSRF transport requires a resolved request method');
    }

    const name = realize(header);
    if (!isNonEmptyString(name)) {
      throw new TypeError('CSRF header must be a non-empty HTTP header name');
    }

    // has() 也校验 header 名称；GET 等请求上手动传入的 token 同样禁止重定向。
    const hasTokenHeader = req.headers.has(name);
    if (!isSafeMethod(method) || hasTokenHeader) {
      if (req.mode === 'no-cors') {
        throw new TypeError(
          'CSRF token headers require a CORS-capable request',
        );
      }
      req.redirect = 'error';
    }

    if (!isSafeMethod(method)) {
      const signal = eliminate(req.signal, null);
      const value = await realize(token, optional({ signal }));
      aborted(req.signal, 'throw');
      if (!isNonEmptyString(value)) {
        throw new CsrfTokenMissingError();
      }
      req.headers.set(name, value);
    }

    aborted(req.signal, 'throw');
    context.api = target.href;
    context.req = req;
    return transport(context);
  };
}
