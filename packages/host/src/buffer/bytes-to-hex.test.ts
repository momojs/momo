import { describe, expect, test } from 'bun:test';

import { bytesToHex } from './bytes-to-hex';

describe('bytesToHex', () => {
  test('encodes bytes as hex', () => {
    expect(bytesToHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
    expect(bytesToHex(new Uint8Array([1, 2, 3]))).toBe('010203');
  });
});
