import { describe, expect, expectTypeOf, test } from 'bun:test';

import type { UndefinedToOptional } from 'type-fest';

import { optional as rootOptional } from '../index';
import { optional } from './optional';

describe('optional', () => {
  test('is exported from the root entry point', () => {
    expect(rootOptional).toBe(optional);
  });

  test('returns the same runtime value and keeps undefined keys', () => {
    const source = { href: undefined as string | undefined, title: 'Docs' };

    expect(optional(source) === source).toBe(true);
    expect('href' in optional(source)).toBe(true);
    expect(optional(source).href).toBeUndefined();
  });

  test('treats undefined unions as exact optional properties', () => {
    const source = {
      title: 'Docs',
      href: '/docs' as string | undefined,
    };
    const result = optional(source);

    expectTypeOf(result).toEqualTypeOf<UndefinedToOptional<typeof source>>();
    expectTypeOf(result).toEqualTypeOf<{
      title: string;
      href?: string;
    }>();

    const assigned: { title: string; href?: string } = result;
    expect(assigned === source).toBe(true);
  });
});
