import { describe, expect, test } from 'bun:test';

import { writable as rootWritable } from '../index';
import { writable } from './writable';

describe('writable', () => {
  test('is exported from the root entry point', () => {
    expect(rootWritable).toBe(writable);
  });

  test('returns the same runtime value', () => {
    const source = { name: 'momo' } as const;

    expect(writable(source)).toBe(source);
  });
});
