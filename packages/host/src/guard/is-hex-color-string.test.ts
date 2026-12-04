import { describe, expect, test } from 'bun:test';

import { isHexColorString } from './is-hex-color-string';

describe('isHexColorString', () => {
  test('accepts every CSS hex color length', () => {
    expect(isHexColorString('#fff')).toBeTrue();
    expect(isHexColorString('#0f08')).toBeTrue();
    expect(isHexColorString('#112233')).toBeTrue();
    expect(isHexColorString('#11223344')).toBeTrue();
  });

  test('rejects raw hex and invalid CSS color lengths', () => {
    expect(isHexColorString('112233')).toBeFalse();
    expect(isHexColorString('#ff')).toBeFalse();
    expect(isHexColorString('rgb(1, 2, 3)')).toBeFalse();
  });
});
