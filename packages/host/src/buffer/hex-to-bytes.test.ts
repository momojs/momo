import { describe, expect, test } from 'bun:test';

import { hexToBytes } from './hex-to-bytes';

describe('hexToBytes', () => {
  test('decodes hex as bytes', () => {
    expect(Array.from(hexToBytes('000f10ff'))).toEqual([0, 15, 16, 255]);
    expect(Array.from(hexToBytes('010203'))).toEqual([1, 2, 3]);
    expect(Array.from(hexToBytes('0x010203'))).toEqual([1, 2, 3]);
    expect(Array.from(hexToBytes('0X0A'))).toEqual([10]);
  });

  test('rejects invalid hex strings', () => {
    expect(() => hexToBytes('abc')).toThrow('Invalid hex string');
    expect(() => hexToBytes('0xabc')).toThrow('Invalid hex string');
    expect(() => hexToBytes('zz')).toThrow('Invalid hex string');
  });
});
