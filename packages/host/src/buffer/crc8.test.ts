import { describe, expect, test } from 'bun:test';

import { crc8 } from './index';

describe('crc8', () => {
  test('is exported from buffer and computes the CRC-8/SMBUS check value', () => {
    const input = new TextEncoder().encode('123456789');
    expect(crc8(input)).toBe(0xf4);
  });

  test('supports a custom initial value', () => {
    expect(crc8(new Uint8Array(), 0xa5)).toBe(0xa5);
    expect(crc8(new TextEncoder().encode('123456789'), 0xff)).toBe(0xfb);
  });

  test('does not mutate the input', () => {
    const input = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f]);
    const snapshot = input.slice();

    expect(crc8(input)).toBe(0xf6);
    expect(input).toEqual(snapshot);
  });

  test.each([
    -1,
    256,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])('rejects an invalid initial value: %s', (initial) => {
    expect(() => crc8(new Uint8Array(), initial)).toThrow(RangeError);
  });
});
