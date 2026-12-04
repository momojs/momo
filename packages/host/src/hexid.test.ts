import { describe, expect, test } from 'bun:test';

import { hexid } from './hexid';
import { hexidBy } from './hexid-by';

describe('hexid', () => {
  test('uses Web Crypto with its receiver intact', () => {
    expect(hexid()).toMatch(/^[0-9a-f]{32}$/);
    expect(hexid(1)).toMatch(/^[0-9a-f]$/);
  });

  test('uses the minimum number of randomized bytes', () => {
    let length = 0;
    const generate = hexidBy({
      randomizer: (bytes) => {
        length = bytes.length;
        bytes.set([0xab, 0xcd]);
        return bytes;
      },
    });

    expect(generate(3)).toBe('abc');
    expect(length).toBe(2);
  });

  test('supports the upper bound and rejects invalid sizes', () => {
    const generate = hexidBy({
      randomizer: (bytes) => {
        bytes.fill(0);
        return bytes;
      },
    });

    expect(generate(256)).toBe('0'.repeat(256));
    for (const size of [
      0,
      -1,
      1.5,
      257,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() => generate(size)).toThrow(RangeError);
    }
  });
});
