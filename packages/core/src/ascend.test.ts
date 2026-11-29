import { describe, expect, test } from 'bun:test';

import { ascend } from './ascend';

describe('ascend', () => {
  const parents = new Map<string, string>([
    ['leaf', 'branch'],
    ['branch', 'root'],
  ]);
  const preimage = (node: string) => parents.get(node);

  test('finds the first matching ancestor without checking the target', () => {
    expect(
      ascend('leaf', preimage, (node) => ['branch', 'root'].includes(node)),
    ).toBe('branch');
    expect(ascend('leaf', preimage, (node) => node === 'leaf')).toBeUndefined();
  });

  test('uses depth as the maximum number of ancestors to inspect', () => {
    expect(
      ascend('leaf', preimage, (node) => node === 'root', { depth: 2 }),
    ).toBe('root');
    expect(
      ascend('leaf', preimage, (node) => node === 'root', { depth: 1 }),
    ).toBeUndefined();
  });

  test('checks at most 99 ancestors by default', () => {
    let calls = 0;
    const parent = (value: number) => {
      calls += 1;
      return value + 1;
    };

    expect(ascend(0, parent, (value) => value === 99)).toBe(99);
    expect(calls).toBe(99);

    calls = 0;
    expect(ascend(0, parent, (value) => value === 100)).toBeUndefined();
    expect(calls).toBe(99);
  });

  test.each([
    null,
    undefined,
  ])('stops at the nullish parent %s without evaluating it', (root) => {
    let preimageCalls = 0;
    let predicateCalls = 0;
    const parent = () => {
      preimageCalls += 1;
      return root;
    };

    expect(
      ascend('leaf', parent, () => {
        predicateCalls += 1;
        return true;
      }),
    ).toBeUndefined();
    expect(preimageCalls).toBe(1);
    expect(predicateCalls).toBe(0);
  });

  test('does not resolve a parent at depth zero', () => {
    let calls = 0;
    const parent = () => {
      calls += 1;
      return 'root';
    };

    expect(ascend('leaf', parent, () => true, { depth: 0 })).toBeUndefined();
    expect(calls).toBe(0);
  });

  test.each([
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])('rejects invalid depth %s', (depth) => {
    expect(() => ascend('leaf', preimage, () => false, { depth })).toThrow(
      RangeError,
    );
  });
});
