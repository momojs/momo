import { describe, expect, expectTypeOf, mock, test } from 'bun:test';

import type { SafeFinite as ExportedSafeFinite, FiniteNumber } from '../index';
import { isSafeFinite as exportedIsSafeFinite } from '../index';
import { hasOwn } from './hasOwn';
import type { SafeFinite } from './isSafeFinite';
import { isSafeFinite } from './isSafeFinite';

describe('isSafeFinite', () => {
  test('exports the guard and branded type from the root entry point', () => {
    expect(exportedIsSafeFinite).toBe(isSafeFinite);
    expectTypeOf<ExportedSafeFinite>().toEqualTypeOf<SafeFinite>();
    expectTypeOf<SafeFinite>().toMatchTypeOf<FiniteNumber>();
    expectTypeOf<FiniteNumber>().not.toMatchTypeOf<SafeFinite>();
    expectTypeOf<number>().not.toMatchTypeOf<SafeFinite>();
  });

  test('accepts integers and fractions in the safe numeric range', () => {
    for (const value of [
      Number.MIN_SAFE_INTEGER,
      -1.5,
      -Number.MIN_VALUE,
      -0,
      0,
      Number.MIN_VALUE,
      0.08,
      1.5,
      Number.MAX_SAFE_INTEGER,
    ]) {
      expect(isSafeFinite(value)).toBe(true);
    }
  });

  test('rejects unsafe, non-finite and non-number values without coercion', () => {
    const coerce = mock(() => {
      throw new Error('Unexpected coercion');
    });

    for (const value of [
      Number.MIN_SAFE_INTEGER - 1,
      Number.MAX_SAFE_INTEGER + 1,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      '0.08',
      0n,
      null,
      undefined,
      false,
      Object(1),
      [],
      {},
      Symbol('finite'),
      () => 1,
      { valueOf: coerce, [Symbol.toPrimitive]: coerce },
    ]) {
      expect(isSafeFinite(value)).toBe(false);
    }

    expect(coerce).not.toHaveBeenCalled();
  });

  test('uses inclusive bounds without expanding the safe numeric range', () => {
    expect(isSafeFinite(0.08, { min: 0, max: 1 })).toBe(true);
    expect(isSafeFinite(0, { min: 0, max: 0 })).toBe(true);
    expect(isSafeFinite(-0.01, { min: 0 })).toBe(false);
    expect(isSafeFinite(1.01, { max: 1 })).toBe(false);

    const unbounded = {
      min: Number.NEGATIVE_INFINITY,
      max: Number.POSITIVE_INFINITY,
    };
    expect(isSafeFinite(Number.MAX_SAFE_INTEGER, unbounded)).toBe(true);
    expect(isSafeFinite(Number.MAX_SAFE_INTEGER + 1, unbounded)).toBe(false);
    expect(isSafeFinite(0, { min: 1, max: -1 })).toBe(false);
    expect(isSafeFinite(0, { min: Number.NaN })).toBe(false);
    expect(isSafeFinite(0, { max: Number.NaN })).toBe(false);
  });

  test('rejects non-number bounds without coercion', () => {
    const coerce = mock(() => {
      throw new Error('Unexpected boundary coercion');
    });
    const invalidBounds: unknown[] = [
      '0',
      null,
      0n,
      false,
      Object(0),
      [],
      {},
      Symbol('bound'),
      () => 0,
      { valueOf: coerce, [Symbol.toPrimitive]: coerce },
    ];

    for (const bound of invalidBounds) {
      for (const options of [{ min: bound }, { max: bound }]) {
        expect(isSafeFinite(0, options as { min?: number; max?: number })).toBe(
          false,
        );
      }
    }

    expect(coerce).not.toHaveBeenCalled();
  });

  test('narrows only calls without range options', () => {
    const value: unknown = 0.08;
    if (!isSafeFinite(value)) throw new Error('Expected a safe finite number');

    expectTypeOf(value).toEqualTypeOf<SafeFinite>();
    expect<number>(value).toBe(0.08);
    expect(isSafeFinite(value, { min: 0, max: 1 })).toBe(true);

    const explicitDefault: unknown = -0.5;
    if (isSafeFinite(explicitDefault, undefined)) {
      expectTypeOf(explicitDefault).toEqualTypeOf<SafeFinite>();
    }

    const ranged: unknown = 0.08;
    if (isSafeFinite(ranged, { min: 0 })) {
      expectTypeOf(ranged).toEqualTypeOf<unknown>();
    }
  });

  test('filters and composes with hasOwn as a value guard', () => {
    const values: (number | string)[] = [0.08, Number.NaN, '1', -2, Infinity];
    const finite = values.filter(isSafeFinite);
    expectTypeOf(finite).toEqualTypeOf<SafeFinite[]>();
    expect<number[]>(finite).toEqual([0.08, -2]);

    const data: { ttl?: unknown } = { ttl: 0.08 };
    if (!hasOwn(data, 'ttl', isSafeFinite)) {
      throw new Error('Expected an own safe finite TTL');
    }
    expectTypeOf(data.ttl).toEqualTypeOf<SafeFinite>();
    expect<number>(data.ttl).toBe(0.08);
  });
});
