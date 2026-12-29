import { isNonRawBodyInit } from '@momots/host/guard/is-non-raw-body-init';
import { isURLSearchParams } from '@momots/host/guard/is-url-search-params';
import { entries, forEach, isNullish, isString, pipe } from 'remeda';

import type { DriveContext } from '../context.js';
import { isJsonData } from '../guard/is-json-data.js';
import type { DriveDataStringify } from '../types.js';

type Encoded = {
  body?: BodyInit;
  headers?: Record<string, string>;
};

/**
 * 将查询参数合并到 URL，同时保留已有参数、重复 key 与 fragment。
 * 新参数排在已有参数之前。
 */
export function encodeQuery(api: string, query: URLSearchParams): string {
  const encoded = query.toString();
  if (encoded.length === 0) return api;

  const fragmentIndex = api.indexOf('#');
  const target = fragmentIndex < 0 ? api : api.slice(0, fragmentIndex);
  const fragment = fragmentIndex < 0 ? '' : api.slice(fragmentIndex);
  const queryIndex = target.indexOf('?');
  const path = queryIndex < 0 ? target : target.slice(0, queryIndex);
  const search = queryIndex < 0 ? '' : target.slice(queryIndex + 1);
  const merged = new URLSearchParams(encoded);

  for (const [key, value] of new URLSearchParams(search)) {
    merged.append(key, value);
  }

  return `${path}?${merged.toString()}${fragment}`;
}

/** 显式编码 JSON，并由该分支提供对应的 Content-Type。 */
export function encodeJson(
  json: unknown,
  stringify: DriveDataStringify,
): {
  body: string;
  headers: Record<'Content-Type', string>;
} {
  const body = stringify(json);
  if (isString(body)) {
    return {
      body,
      headers: {
        'Content-Type': 'application/json',
      },
    };
  }
  throw new TypeError('Drive json must serialize to a string');
}

/** 编码自动 `data` 通道中的请求体：数组与普通对象按 JSON 编码，原生 body 透传。 */
export function encodeData(
  data: object,
  stringify: DriveDataStringify,
): Encoded {
  if (isJsonData(data)) return encodeJson(data, stringify);
  if (isNonRawBodyInit(data)) return { body: data };
  throw new TypeError(
    'Drive data must be URLSearchParams, a non-string BodyInit, a plain object, or an array',
  );
}

/**
 * 按 query / data / json / body 通道编码请求：合并查询参数、写入请求体与默认请求头，
 * 并在未指定方法时按是否有请求体推断 GET 或 POST。每个上下文只能编码一次。
 */
export function encode(
  context: DriveContext,
  stringify: DriveDataStringify,
): void {
  const { api, req, data, query, json } = context;
  const search = isURLSearchParams(data) ? data : undefined;
  const payload = isNullish(data) || search ? undefined : data;
  const hasJson = json !== undefined;
  const hasBody = !isNullish(req.body);

  if (query && search) {
    throw new TypeError(
      'Drive request cannot combine query with URLSearchParams data',
    );
  }
  if (hasJson && hasBody) {
    throw new TypeError('Drive request cannot combine json with body');
  }
  if (payload && (hasJson || hasBody)) {
    throw new TypeError(
      'Drive request cannot combine payload data with json or body',
    );
  }

  const target = query ?? search;
  const { body, headers = {} }: Encoded = hasJson
    ? encodeJson(json, stringify)
    : payload
      ? encodeData(payload, stringify)
      : {};

  context.api = target ? encodeQuery(api, target) : api;
  if (body !== undefined) req.body = body;
  pipe(
    entries(headers),
    forEach(([key, value]) => {
      if (!req.headers.has(key)) req.headers.set(key, value);
    }),
  );
  req.method ??= isNullish(req.body) ? 'GET' : 'POST';
}
