import { isPlainObject, omitBy } from 'remeda';

import { isUndefined } from './guard/isUndefined.js';
import type { Optional, PlainObject } from './types.js';

/**
 * 浅复制普通对象，省略值为 `undefined` 的自有可枚举属性。
 *
 * 仅可能为 `undefined` 的字段从结果类型中移除，`T | undefined` 字段变为
 * 可选的 `T`。展开结果时，缺失的字段不会覆盖已有值。
 *
 * @param value 待处理的普通对象。
 * @returns 新对象，保留 `null`、`false`、`0`、空字符串和嵌套对象的引用。
 * @example
 * const props = optional({ href: undefined as string | undefined, title: 'Docs' });
 * 'href' in props; // false
 * const link = { href: '/', ...props }; // { href: '/', title: 'Docs' }
 */
export function optional<T extends PlainObject>(value: T): Optional<T>;
export function optional(value: PlainObject): PlainObject {
  if (isPlainObject(value)) {
    const result: PlainObject = omitBy(value, isUndefined);
    // omitBy 只对字符串键调用谓词，symbol 键会直接复制。
    for (const key of Object.getOwnPropertySymbols(result)) {
      if (result[key] === undefined) delete result[key];
    }
    return result;
  }
  return value;
}
