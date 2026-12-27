import { describe, expect, expectTypeOf, test } from 'bun:test';

import { optional as rootOptional } from './index';
import { optional } from './optional';

describe('optional', () => {
  test('is exported from the root entry point', () => {
    expect(rootOptional).toBe(optional);
  });

  test('omits undefined keys without changing the source or overriding defaults', () => {
    const source = Object.freeze({
      href: undefined as string | undefined,
      title: 'Docs',
      unused: undefined,
    });
    const result = optional(source);

    expect(result).not.toBe(source);
    expect('href' in source).toBe(true);
    expect('href' in result).toBe(false);
    expect(Reflect.ownKeys(result)).toEqual(['title']);
    expect({ href: '/', ...result }).toEqual({ href: '/', title: 'Docs' });
    expectTypeOf(result).toEqualTypeOf<{
      readonly href?: string;
      readonly title: 'Docs';
    }>();
  });

  test('always returns a shallow copy and keeps other falsy values', () => {
    const nested = { missing: undefined };
    const source = {
      nested,
      nil: null,
      flag: false,
      count: 0,
      text: '',
      nan: NaN,
    };
    const result = optional(source);

    expect(result).not.toBe(source);
    expect(result).toStrictEqual(source);
    expect(result.nested).toBe(nested);
    expect('missing' in result.nested).toBe(true);
    expectTypeOf(result).toEqualTypeOf<typeof source>();
  });

  test('keeps defined own enumerable keys including symbols and __proto__', () => {
    const keep = Symbol('keep');
    const drop = Symbol('drop');
    const source = {
      [keep]: 0,
      [drop]: undefined,
      ['__proto__']: { safe: true },
      1: undefined,
    };
    Object.defineProperty(source, 'hidden', { value: true });
    const result = optional(source);

    expect(Reflect.ownKeys(result)).toEqual(['__proto__', keep]);
    expect(result[keep]).toBe(0);
    expect(result.__proto__).toBe(source.__proto__);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expectTypeOf(result).toEqualTypeOf<{
      [keep]: number;
      __proto__: { safe: boolean };
    }>();
  });

  test('narrows a present property under exactOptionalPropertyTypes', () => {
    const source: {
      href: string | undefined;
      count?: number | undefined;
      label?: string;
    } = { href: '/docs', count: undefined };
    const result = optional(source);

    expectTypeOf(result).toEqualTypeOf<{
      href?: string;
      count?: number;
      label?: string;
    }>();
    expect(result).toStrictEqual({ href: '/docs' });
    if ('href' in result) {
      expectTypeOf(result.href).toEqualTypeOf<string>();
      expect(result.href.toUpperCase()).toBe('/DOCS');
    }
  });

  test('preserves discriminated unions and treats unknown fields as optional', () => {
    type Item =
      | { kind: 'link'; href: string | undefined }
      | { kind: 'data'; value: unknown; unused: undefined };
    const transform = (item: Item) => optional(item);

    expectTypeOf(transform).returns.toEqualTypeOf<
      { kind: 'link'; href?: string } | { kind: 'data'; value?: unknown }
    >();
    expect(
      transform({ kind: 'data', value: undefined, unused: undefined }),
    ).toStrictEqual({ kind: 'data' });
  });

  test('does not convert arrays or class instances into plain objects', () => {
    const array = [undefined];
    const date = new Date();

    // @ts-expect-error 数组不满足普通对象约束
    expect(optional(array)).toBe(array);
    // @ts-expect-error Date 不满足普通对象约束
    expect(optional(date)).toBe(date);
  });
});
