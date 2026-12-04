import { describe, expect, expectTypeOf, spyOn, test } from 'bun:test';

import { make, pack, unpack } from './shared';

describe('Storagefy record codec', () => {
  test('preserves the value type and records the current time', () => {
    const now = spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const record = make({ value: { count: 1 } });

      expectTypeOf(record.value).toEqualTypeOf<{ count: number }>();
      expect(record).toEqual({
        version: 1,
        value: { count: 1 },
        ttl: null,
        utime: 1_000,
      });
    } finally {
      now.mockRestore();
    }
  });

  test('inherits, replaces and clears TTL', () => {
    const previous = make({ value: 'old', ttl: 30 });

    expect(make({ value: 'inherited', prev: previous }).ttl).toBe(30);
    expect(make({ value: 'replaced', prev: previous, ttl: 60 }).ttl).toBe(60);
    expect(make({ value: 'fractional', ttl: 0.08 }).ttl).toBe(0.08);
    expect(make({ value: 'null', prev: previous, ttl: null }).ttl).toBeNull();
    expect(make({ value: 'zero', prev: previous, ttl: 0 }).ttl).toBeNull();
    expect(make({ value: 'empty' }).ttl).toBeNull();
  });

  test.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
  ])('preserves the previous TTL for invalid input %s', (ttl) => {
    const previous = make({ value: 'old', ttl: 30 });

    expect(make({ value: 'next', prev: previous, ttl }).ttl).toBe(30);
    expect(make({ value: 'next', ttl }).ttl).toBeNull();
  });

  test('round-trips a record and accepts null as a stored value', () => {
    const now = spyOn(Date, 'now').mockReturnValue(2_000);
    try {
      const record = make({
        value: { enabled: true, nested: [1, null, 'x'] },
        ttl: 60,
      });
      const restored = unpack<typeof record.value>(pack(record));

      expectTypeOf(restored.value).toEqualTypeOf<typeof record.value>();
      expect(restored).toEqual(record);
      expect(unpack<null>(pack(make({ value: null }))).value).toBeNull();
      expect(unpack(pack(make({ value: 'short', ttl: 0.08 }))).ttl).toBe(0.08);
    } finally {
      now.mockRestore();
    }
  });

  test('deeply freezes restored records', () => {
    const restored = unpack<{
      nested: { values: number[] };
    }>(
      JSON.stringify({
        version: 1,
        value: { nested: { values: [1, 2] } },
        ttl: null,
        utime: 1_000,
      }),
    );

    expect(Object.isFrozen(restored)).toBeTrue();
    expect(Object.isFrozen(restored.value)).toBeTrue();
    expect(Object.isFrozen(restored.value.nested)).toBeTrue();
    expect(Object.isFrozen(restored.value.nested.values)).toBeTrue();
  });

  test.each([
    'null',
    '1',
    '[]',
    '{}',
    '{"version":2,"value":"x","ttl":null,"utime":1000}',
    '{"version":1,"ttl":null,"utime":1000}',
    '{"version":1,"value":"x","ttl":0,"utime":1000}',
    '{"version":1,"value":"x","ttl":-1,"utime":1000}',
    '{"version":1,"value":"x","ttl":"60","utime":1000}',
    '{"version":1,"value":"x","ttl":null,"utime":-1}',
    '{"version":1,"value":"x","ttl":null,"utime":"1000"}',
  ])('rejects an invalid record: %s', (raw) => {
    expect(() => unpack(raw)).toThrow(TypeError);
  });

  test.each(['invalid', '', '   ', '{'])('rejects invalid JSON: %s', (raw) => {
    expect(() => unpack(raw)).toThrow(SyntaxError);
  });
});
