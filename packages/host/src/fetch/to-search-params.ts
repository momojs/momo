import {
  entries,
  flatMap,
  isArray,
  isPlainObject,
  isString,
  pipe,
} from 'remeda';

import { isURLSearchParams } from '../guard/is-url-search-params.js';

export type SearchParamScalar =
  | string
  | number
  | boolean
  | bigint
  | Date
  | null;

export type SearchParamValue =
  | SearchParamScalar
  | readonly SearchParamScalar[]
  | undefined;

export type SearchParamsInput =
  | string
  | URLSearchParams
  | Readonly<Record<string, SearchParamValue>>;

function toParamValue(value: unknown, key: string): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    try {
      return Date.prototype.toISOString.call(value);
    } catch {
      throw new TypeError(`Invalid Date for search parameter "${key}"`);
    }
  }

  throw new TypeError(`Unsupported value for search parameter "${key}"`);
}

/** 对象值展开为参数值序列：undefined 省略，数组按序生成重复键。 */
function toParamValues(value: unknown): readonly unknown[] {
  if (isArray(value)) return value;
  return value === undefined ? [] : [value];
}

function fromRecord(data: Record<string, unknown>): URLSearchParams {
  return new URLSearchParams(
    pipe(
      entries(data),
      flatMap(([key, value]) =>
        toParamValues(value).map((item): [string, string] => [
          key,
          toParamValue(item, key),
        ]),
      ),
    ),
  );
}

/**
 * 将查询字符串、URLSearchParams 或普通对象转换为独立的 URLSearchParams。
 * 对象值中的 undefined 与空数组会被省略；数组按原顺序生成重复键。
 * 不支持的输入和值会抛出 TypeError。
 *
 * @param data 查询字符串、URLSearchParams 或值为标量 / 标量数组的普通对象。
 * @returns 与输入互不共享状态的 URLSearchParams。
 * @example
 * toSearchParams({ page: 2, tags: ['a', 'b'] }).toString();
 * // => "page=2&tags=a&tags=b"
 */
export function toSearchParams(data: SearchParamsInput): URLSearchParams;
export function toSearchParams<T extends object>(
  data: T &
    (T extends readonly unknown[] | ((...args: never[]) => unknown)
      ? never
      : { readonly [K in keyof T]: SearchParamValue }),
): URLSearchParams;
export function toSearchParams(data: unknown): URLSearchParams {
  if (isURLSearchParams(data) || isString(data)) {
    return new URLSearchParams(data);
  }
  if (isPlainObject(data)) return fromRecord(data);
  throw new TypeError(
    'Search parameters must be a string, URLSearchParams, or plain object',
  );
}
