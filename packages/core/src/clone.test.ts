import { describe, expect, expectTypeOf, test } from 'bun:test';

import { clone } from './clone';
import { clone as rootClone } from './index';

describe('clone', () => {
  test('accepts a single value and preserves its type', () => {
    expect(rootClone).toBe(clone);
    expectTypeOf<Parameters<typeof clone>>().toEqualTypeOf<[unknown]>();
    const input = { items: [{ id: 1 }], label: 'momo' } as const;
    const result = clone(input);

    expectTypeOf(result).toEqualTypeOf<typeof input>();
    expect(result).toStrictEqual(input);
    expect(result).not.toBe(input);
    expect(result.items).not.toBe(input.items);
    expect(result.items[0]).not.toBe(input.items[0]);
  });

  test('returns primitives, functions and unsupported objects unchanged', () => {
    const values = [
      null,
      undefined,
      false,
      NaN,
      1n,
      'momo',
      Symbol('id'),
      () => 1,
      Promise.resolve(1),
      new WeakMap(),
    ];
    for (const value of values) expect(clone(value)).toBe(value);
  });

  test('copies each occurrence independently and fills array holes', () => {
    const item = { count: 1 };
    const source = new Array<typeof item>(3);
    source[0] = item;
    source[2] = item;
    const result = clone(source);

    result[0].count++;
    expect(item.count).toBe(1);
    expect(result[2].count).toBe(1);
    expect(Object.hasOwn(result, 1)).toBe(true);
    expect(result[1]).toBeUndefined();
  });

  test('copies own enumerable string keys regardless of toStringTag', () => {
    const input = {
      ['__proto__']: { safe: true },
      constructor: { prototype: { value: 1 } },
      [Symbol.toStringTag]: 'Map',
    };
    Object.defineProperty(input, 'hidden', { value: 1 });
    const result = clone(input);

    expect(Reflect.ownKeys(result)).toEqual(['__proto__', 'constructor']);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(result.__proto__).toEqual({ safe: true });
    expect(result.__proto__).not.toBe(input.__proto__);
    expect(result.constructor.prototype).not.toBe(input.constructor.prototype);
  });

  test('treats an own constructor as data even on a dictionary', () => {
    const input = {
      constructor: () => 'data',
      nested: { value: 1 },
    };
    Object.setPrototypeOf(input, null);
    const result = clone(input);

    expect(result.constructor).toBe(input.constructor);
    expect(result.nested).not.toBe(input.nested);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  });

  test('keeps instances without constructing them or reading their fields', () => {
    class User {
      constructor(readonly id: number) {
        if (id === undefined) throw new TypeError('User requires an id');
      }
    }

    const user = new User(7);
    Object.defineProperty(user, 'profile', {
      enumerable: true,
      get() {
        throw new Error('Unexpected field access');
      },
    });
    const source = {
      users: [{ user }],
      lookup: new Map([[user, user]]),
      members: new Set([user]),
    };
    const copy = rootClone(source);

    expectTypeOf(copy).toEqualTypeOf<typeof source>();
    expect(clone(user)).toBe(user);
    expect(copy.users).not.toBe(source.users);
    expect(copy.users[0]).not.toBe(source.users[0]);
    expect(copy.users[0].user).toBe(user);
    expect(copy.lookup).not.toBe(source.lookup);
    expect(copy.lookup.get(user)).toBe(user);
    expect(copy.members).not.toBe(source.members);
    expect(copy.members.has(user)).toBe(true);
  });

  test('keeps subclasses of built-ins without invoking their constructors', () => {
    class Bytes extends Uint8Array {
      constructor(length: number) {
        if (typeof length !== 'number') throw new TypeError('Expected length');
        super(length);
      }
    }
    class Users extends Map<number, string> {
      readonly group = 'users';
    }
    class Items extends Array<number> {}
    const source = {
      bytes: new Bytes(2),
      users: new Users(),
      items: new Items(),
    };
    const copy = clone(source);

    expect(copy.bytes).toBe(source.bytes);
    expect(copy.users).toBe(source.users);
    expect(copy.items).toBe(source.items);
  });

  test('ignores own constructors on typed arrays and their buffers', () => {
    const bytes = new Uint8Array([1, 2]);
    const { buffer } = bytes;
    Object.defineProperty(bytes, 'constructor', { value: 'data' });
    Object.defineProperty(buffer, 'constructor', { value: 'data' });
    const copy = clone({ bytes, buffer, view: new DataView(buffer) });

    expect(copy.bytes).toEqual(new Uint8Array([1, 2]));
    expect(copy.bytes.buffer).not.toBe(buffer);
    expect(copy.buffer).not.toBe(buffer);
    expect(copy.view.buffer).not.toBe(buffer);
    expect(copy.view.getUint8(1)).toBe(2);
  });

  test('recursively copies map keys, map values and set members', () => {
    const key = { id: 1 };
    const member = { name: 'momo' };
    const value = new Set([member]);
    const source = new Map([[key, value]]);
    const result = clone(source);
    const [[copiedKey, copiedValue]] = result;

    expect(result.has(key)).toBe(false);
    expect(copiedKey).toEqual(key);
    expect(copiedValue).not.toBe(value);
    expect(copiedValue.has(member)).toBe(false);
    expect([...copiedValue]).toEqual([member]);
  });

  test('copies dates and preserves regexp flags and lastIndex', () => {
    const date = new Date(123);
    const pattern = /momo/giu;
    pattern.lastIndex = 3;
    const result = clone({ date, pattern });

    expect(result.date).not.toBe(date);
    expect(result.date.getTime()).toBe(123);
    expect(result.pattern).not.toBe(pattern);
    expect(result.pattern.source).toBe(pattern.source);
    expect(result.pattern.flags).toBe(pattern.flags);
    expect(result.pattern.lastIndex).toBe(3);
  });

  test('copies buffers, typed arrays and bounded data views independently', () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const { buffer } = bytes;
    const view = new DataView(buffer, 1, 2);
    const result = clone({ buffer, bytes, view });

    expect(result.buffer).not.toBe(buffer);
    expect(new Uint8Array(result.buffer)).toEqual(bytes);
    expect(result.bytes).toBeInstanceOf(Uint8Array);
    expect(result.bytes).toEqual(bytes);
    expect(result.view.byteOffset).toBe(1);
    expect(result.view.byteLength).toBe(2);
    expect(result.view.getUint8(0)).toBe(2);
    result.view.setUint8(0, 9);
    result.bytes[0] = 8;
    expect([...bytes]).toEqual([1, 2, 3, 4]);
  });
});
