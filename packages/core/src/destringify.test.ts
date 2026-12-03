import { describe, expect, expectTypeOf, test } from 'bun:test';

import type { DestringifiedValue } from './destringify';
import { destringify } from './destringify';
import { destringify as exportedDestringify } from './index';

describe('destringify', () => {
  test('is exported from the root entry point', () => {
    expect(exportedDestringify).toBe(destringify);
  });

  test('models string results and preserves non-string input types', () => {
    expectTypeOf(destringify('1')).toEqualTypeOf<DestringifiedValue>();

    const object = { id: 1 } as const;
    expectTypeOf(destringify(object)).toEqualTypeOf<typeof object>();

    const mixed = '1' as string | 1;
    expectTypeOf(destringify(mixed)).toEqualTypeOf<DestringifiedValue | 1>();

    expect(destringify(object)).toBe(object);
    expect(destringify(null)).toBeNull();
    expect(destringify(undefined)).toBeUndefined();
  });

  test('allows callers to assert a string result type without runtime validation', () => {
    type Payload = { count: number };

    const result = destringify<Payload>('{"count":1}');
    expectTypeOf(result).toEqualTypeOf<Payload>();
    expect(result).toEqual({ count: 1 });

    const invalid = destringify<Payload>('invalid');
    expectTypeOf(invalid).toEqualTypeOf<Payload>();
    expect(invalid).toBeNull();
  });

  test('parses JSON strings after trimming surrounding whitespace', () => {
    expect(destringify(' "Hello" ')).toBe('Hello');
    expect(destringify(' { "count": 1 } ')).toEqual({ count: 1 });
    expect(destringify(' [true, null, 1] ')).toEqual([true, null, 1]);
    expect(destringify(' 1e2 ')).toBe(100);
  });

  test('parses JSON numbers beyond 16 integer digits and 17 fractional digits', () => {
    expect(destringify('12345678901234567')).toBe(12_345_678_901_234_568);
    expect(destringify('1.123456789012345678')).toBe(1.1234567890123457);
  });

  test('keeps object keys named __proto__ and constructor', () => {
    expect(
      destringify(
        '{"safe":1,"__proto__":{"polluted":true},"constructor":{"prototype":{"admin":true}}}',
      ),
    ).toEqual({
      safe: 1,
      ['__proto__']: { polluted: true },
      constructor: { prototype: { admin: true } },
    });
    expect(
      Object.getOwnPropertyDescriptor(Object.prototype, 'polluted'),
    ).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(Object.prototype, 'admin'),
    ).toBeUndefined();
  });

  test('parses standard JSON primitives with their exact spelling', () => {
    expect(destringify(' true ')).toBe(true);
    expect(destringify('false')).toBe(false);
    expect(destringify('null')).toBeNull();
  });

  test('rejects non-JSON primitive spellings', () => {
    for (const value of [
      ' TRUE ',
      'False',
      'UNDEFINED',
      'Null',
      'NaN',
      'Infinity',
      '-INFINITY',
    ]) {
      expect(destringify(value)).toBeNull();
      expect(() => destringify(value, { strict: true })).toThrow(SyntaxError);
    }
  });

  test('returns null for invalid strings and throws SyntaxError in strict mode', () => {
    for (const value of ['plain text', '"a"b"', '"line\nfeed"', '', '   ']) {
      expect(destringify(value)).toBeNull();
      expect(() => destringify(value, { strict: true })).toThrow(SyntaxError);
    }
  });
});
