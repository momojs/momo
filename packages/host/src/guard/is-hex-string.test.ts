import { describe, expect, test } from 'bun:test';

import { isHexString } from './is-hex-string';

describe('isHexString', () => {
  test('accepts complete hexadecimal bytes with an optional prefix', () => {
    expect(isHexString('00')).toBeTrue();
    expect(isHexString('00ff')).toBeTrue();
    expect(isHexString('0x00ff')).toBeTrue();
    expect(isHexString('0XCAFE')).toBeTrue();
    expect(isHexString('00112233445566778899aabbccddeeff')).toBeTrue();
  });

  test('rejects incomplete bytes, empty, CSS color, and non-hex strings', () => {
    expect(isHexString('')).toBeFalse();
    expect(isHexString('f')).toBeFalse();
    expect(isHexString('abc')).toBeFalse();
    expect(isHexString('0x')).toBeFalse();
    expect(isHexString('0xabc')).toBeFalse();
    expect(isHexString('#fff')).toBeFalse();
    expect(isHexString('xyz')).toBeFalse();
  });
});
