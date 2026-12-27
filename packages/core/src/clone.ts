import { isObjectType } from 'remeda';

import { defineEnumerableDataProperty } from './casing/mapStringKeys.js';
import type { PlainObject } from './types.js';

function cloneObject(input: PlainObject): PlainObject {
  const result: PlainObject = {};
  for (const key of Object.keys(input)) {
    defineEnumerableDataProperty(result, key, clone(input[key]));
  }
  return result;
}

function cloneBuffer(buffer: ArrayBufferLike): ArrayBuffer {
  // 直接复制字节，避免 buffer.slice() 通过 Symbol.species 调用自定义构造器。
  return new Uint8Array(buffer).slice().buffer;
}

/**
 * 深拷贝不含循环引用的值。
 *
 * 递归复制普通对象的自有可枚举字符串键、数组元素、Map 的键和值以及 Set 成员。
 * 支持 Date、RegExp、ArrayBuffer、DataView 和类型化数组。
 * 可复制的值每次出现都会单独复制，数组空位会填为 `undefined`。
 * 自定义类实例（包括内置类型的子类）保留引用，不调用构造器或遍历实例字段。
 *
 * @param input 待复制的值。
 * @returns 保持输入类型的副本。原始值、函数和不支持的对象原样返回。
 * @example
 * const source = { items: [{ count: 1 }] };
 * const copy = clone(source);
 * copy.items[0].count++;
 * source.items[0].count; // 1
 * @example
 * class User { constructor(readonly id: number) {} }
 * const user = new User(7);
 * const copy = clone({ user });
 * copy.user === user; // true
 */
export function clone<T>(input: T): T;
export function clone(input: unknown): unknown {
  if (isObjectType(input)) {
    const prototype: object | null = Object.getPrototypeOf(input);
    switch (prototype) {
      case null:
      case Object.prototype:
        return cloneObject(input as PlainObject);
      case Array.prototype:
        return Array.from(input as readonly unknown[], clone);
      case Map.prototype: {
        const result = new Map<unknown, unknown>();
        for (const [key, value] of input as ReadonlyMap<unknown, unknown>) {
          result.set(clone(key), clone(value));
        }
        return result;
      }
      case Set.prototype: {
        const result = new Set<unknown>();
        for (const value of input as ReadonlySet<unknown>) {
          result.add(clone(value));
        }
        return result;
      }
      case Date.prototype:
        return new Date(Date.prototype.getTime.call(input));
      case RegExp.prototype: {
        const { source, flags, lastIndex } = input as RegExp;
        const result = new RegExp(source, flags);
        result.lastIndex = lastIndex;
        return result;
      }
      case ArrayBuffer.prototype:
        return cloneBuffer(input as ArrayBuffer);
      case DataView.prototype: {
        const { buffer, byteOffset, byteLength } = input as DataView;
        return new DataView(cloneBuffer(buffer), byteOffset, byteLength);
      }
    }
    // 内置类型化数组的原型直接继承 TypedArray.prototype，子类则多一层。
    if (
      ArrayBuffer.isView(input) &&
      Object.getPrototypeOf(prototype) ===
        Object.getPrototypeOf(Uint8Array.prototype)
    ) {
      return Reflect.construct(prototype.constructor, [input]);
    }
  }
  return input;
}
