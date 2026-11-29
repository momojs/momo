import { describe, expect, expectTypeOf, test } from 'bun:test';

import { eliminate } from './eliminate';

describe('eliminate', () => {
  test('returns otherwise when source equals the sentinel', () => {
    expect(eliminate(false, false)).toBeUndefined();
    expect(eliminate(false, false, 'fallback')).toBe('fallback');
  });

  test('returns source when it does not equal the sentinel', () => {
    expect(eliminate('momo', false, 'fallback')).toBe('momo');
  });

  test('preserves source types for sentinels that represent multiple values', () => {
    const withNumber = (source: 1 | 2, sentinel: number) =>
      eliminate(source, sentinel, 'fallback' as const);
    const withUnion = (source: 1 | 2, sentinel: 1 | 2) =>
      eliminate(source, sentinel, 'fallback' as const);

    expectTypeOf<ReturnType<typeof withNumber>>().toEqualTypeOf<
      1 | 2 | 'fallback'
    >();
    expectTypeOf<ReturnType<typeof withUnion>>().toEqualTypeOf<
      1 | 2 | 'fallback'
    >();
    expect(withNumber(1, 3)).toBe(1);
    expect(withNumber(1, 1)).toBe('fallback');
  });

  test('narrows only a single primitive literal sentinel', () => {
    const withLiteral = (source: 1 | 2) => eliminate(source, 1);
    const withBroadSource = (source: number) =>
      eliminate(source, 1, 'fallback' as const);
    const withNull = (source: string | null) => eliminate(source, null);

    expectTypeOf<ReturnType<typeof withLiteral>>().toEqualTypeOf<
      2 | undefined
    >();
    expectTypeOf<ReturnType<typeof withBroadSource>>().toEqualTypeOf<
      number | 'fallback'
    >();
    expectTypeOf<ReturnType<typeof withNull>>().toEqualTypeOf<
      string | undefined
    >();
    expect(withBroadSource(1)).toBe('fallback');
    expect(withBroadSource(2)).toBe(2);
  });

  test('preserves object types because structural types do not identify a reference', () => {
    type Item = { id: number };
    const withObject = (source: Item, sentinel: Item) =>
      eliminate(source, sentinel, 'fallback' as const);

    expectTypeOf<ReturnType<typeof withObject>>().toEqualTypeOf<
      Item | 'fallback'
    >();

    const source = { id: 1 };
    expect(withObject(source, { id: 1 })).toBe(source);
    expect(withObject(source, source)).toBe('fallback');
  });

  test('preserves a broad object source that can share the sentinel reference', () => {
    const withBroadObject = (source: object, sentinel: { id: number }) =>
      eliminate(source, sentinel, 'fallback' as const);

    expectTypeOf<ReturnType<typeof withBroadObject>>().toEqualTypeOf<
      object | 'fallback'
    >();

    const source = { id: 1 };
    expect(withBroadObject(source, source)).toBe('fallback');
  });

  test('omits fallback only when source and sentinel types cannot overlap', () => {
    const withDisjointTypes = (source: string) =>
      eliminate(source, 1, 'fallback' as const);

    expectTypeOf<
      ReturnType<typeof withDisjointTypes>
    >().toEqualTypeOf<string>();
    expect(withDisjointTypes('momo')).toBe('momo');
  });

  test('uses Object.is equality', () => {
    expect(eliminate(Number.NaN, Number.NaN, 'nan')).toBe('nan');
    const signedZero = eliminate(0, -0, 'zero' as const);

    expectTypeOf(signedZero).toEqualTypeOf<0 | 'zero'>();
    expect(Object.is(signedZero, 0)).toBe(true);
  });

  test('respects explicit nullish sentinels', () => {
    expect(eliminate(null, null, 'nil')).toBe('nil');
    expect(eliminate(undefined, undefined, 'void')).toBe('void');
  });

  test('defaults sentinel to false for single-argument calls', () => {
    expect(eliminate(false)).toBeUndefined();
    expect(eliminate('momo')).toBe('momo');
  });
});
