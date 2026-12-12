import { describe, expect, spyOn, test } from 'bun:test';

import type { MemoizeEntry } from './memoize';
import { memoize } from './memoize';
import type { MomoStorage } from './storage';

const createStorage = <T>() => {
  const entries = new Map<string, MemoizeEntry<T>>();
  const storage: MomoStorage<MemoizeEntry<T>> = {
    keys: async (prefix = '') => {
      return [...entries.keys()].filter((key) => key.startsWith(prefix));
    },
    get: async (key) => entries.get(key) ?? null,
    set: async (key, entry) => {
      entries.set(key, entry);
    },
    del: async (key) => {
      entries.delete(key);
    },
  };
  return { entries, storage };
};

describe('memoize', () => {
  test.each([
    false,
    true,
  ])('controls successful cache set failures with strict=%s', async (strict) => {
    const failure = new Error('set failed');
    const storage: MomoStorage<MemoizeEntry<string>> = {
      keys: async () => [],
      get: async () => null,
      set: async () => {
        throw failure;
      },
      del: async () => undefined,
    };
    const load = memoize({
      handler: async () => 'fresh',
      key: 'set',
      storage,
      strict,
    });

    if (strict) {
      let caught: unknown;
      try {
        await load();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(failure);
    } else {
      await expect(load()).resolves.toBe('fresh');
    }
  });

  test.each([
    false,
    true,
  ])('awaits cache removal and controls its failure with strict=%s', async (strict) => {
    const failure = new Error('remove failed');
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let startRemoval: (() => void) | undefined;
    const removalStarted = new Promise<void>((resolve) => {
      startRemoval = resolve;
    });
    const storage: MomoStorage<MemoizeEntry<string>> = {
      keys: async () => [],
      get: async () => ({
        body: 'old',
        at: 0,
        until: Number.POSITIVE_INFINITY,
      }),
      set: async () => undefined,
      del: async () => {
        startRemoval?.();
        await gate;
        throw failure;
      },
    };
    const load = memoize({
      handler: async () => 'fresh',
      key: 'remove:shared',
      storage,
      strict,
      expired: 0,
      cooldown: { duration: 0, miss: () => true },
    });
    const result = load();
    let settled = false;
    void result.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    await removalStarted;
    await Promise.resolve();
    expect(settled).toBeFalse();
    release?.();

    if (strict) {
      let caught: unknown;
      try {
        await result;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(failure);
    } else {
      await expect(result).resolves.toBe('fresh');
    }
  });

  test('keeps failed-source cooldown local without rewriting the cached body', async () => {
    let now = 2001;
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    const sourceError = new Error('source failed');
    const { entries, storage } = createStorage<number>();
    const cached = { body: 1, at: 1000, until: 10_000 };
    entries.set('failure:shared', cached);
    let calls = 0;
    const load = memoize({
      handler: async (_required: number): Promise<number> => {
        calls += 1;
        throw sourceError;
      },
      key: 'failure:shared',
      storage,
      strict: true,
      cooldown: {
        duration: 1,
        miss: (body, required) => body < required,
      },
    });

    try {
      let caught: unknown;
      try {
        await load(2);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(sourceError);
      expect(entries.get('failure:shared')).toEqual(cached);

      now = 2500;
      await expect(load(2)).resolves.toBe(1);
      expect(calls).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  test('uses the inner deadline as the authoritative TTL', async () => {
    const { entries, storage } = createStorage<string>();
    entries.set('ttl', {
      body: 'stale',
      at: Date.now() - 2000,
      until: Date.now() - 1000,
    });
    let calls = 0;
    const load = memoize({
      handler: async () => {
        calls += 1;
        return 'fresh';
      },
      key: 'ttl',
      storage,
      expired: 60,
    });

    await expect(load()).resolves.toBe('fresh');
    expect(calls).toBe(1);
  });

  test('removes a physically present record whose inner deadline expired', async () => {
    const { entries, storage } = createStorage<string>();
    entries.set('stale', {
      body: 'stale',
      at: Date.now() - 2000,
      until: Date.now() - 1000,
    });
    const load = memoize({
      handler: async () => 'fresh',
      key: 'stale',
      storage,
      expired: 0,
    });

    await expect(load()).resolves.toBe('fresh');
    expect(entries.has('stale')).toBeFalse();
  });

  test('uses a static complete key unchanged', async () => {
    const { entries, storage } = createStorage<string>();
    const load = memoize({
      handler: async () => 'profile',
      key: 'profile:current',
      storage,
    });

    await expect(load()).resolves.toBe('profile');
    expect([...entries.keys()]).toEqual(['profile:current']);
  });

  test('resolves a dynamic complete key from handler arguments', async () => {
    const { entries, storage } = createStorage<string>();
    const calls: number[] = [];
    const load = memoize({
      handler: async (id: number) => {
        calls.push(id);
        return `profile-${id}`;
      },
      key: (id) => JSON.stringify(['profile', id]),
      storage,
    });

    await expect(load(1)).resolves.toBe('profile-1');
    await expect(load(1)).resolves.toBe('profile-1');
    await expect(load(2)).resolves.toBe('profile-2');
    expect(calls).toEqual([1, 2]);
    expect([...entries.keys()]).toEqual(['["profile",1]', '["profile",2]']);
  });

  test('makes callers responsible for complete key uniqueness', async () => {
    const { storage } = createStorage<string>();
    let secondCalls = 0;
    const first = memoize({
      handler: async () => 'first',
      key: 'shared',
      storage,
    });
    const second = memoize({
      handler: async () => {
        secondCalls += 1;
        return 'second';
      },
      key: 'shared',
      storage,
    });

    await expect(first()).resolves.toBe('first');
    await expect(second()).resolves.toBe('first');
    expect(secondCalls).toBe(0);
  });

  test('applies cooldown to a missing value until its window ends', async () => {
    let now = 1500;
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    const { entries, storage } = createStorage<number>();
    entries.set('cooldown:shared', {
      body: 1,
      at: 1000,
      until: 10_000,
    });
    let calls = 0;
    const load = memoize({
      handler: async (required: number) => {
        calls += 1;
        return required;
      },
      key: 'cooldown:shared',
      storage,
      cooldown: {
        duration: 1,
        miss: (body, required) => body < required,
      },
    });

    try {
      await expect(load(1)).resolves.toBe(1);
      await expect(load(2)).resolves.toBe(1);
      expect(calls).toBe(0);

      now = 2001;
      await expect(load(2)).resolves.toBe(2);
      expect(calls).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  test('rechecks the latest cached value before starting a cooldown refresh', async () => {
    const values = [
      { body: 1, at: 0, until: Number.POSITIVE_INFINITY },
      { body: 2, at: 0, until: Number.POSITIVE_INFINITY },
    ];
    let reads = 0;
    const storage: MomoStorage<MemoizeEntry<number>> = {
      keys: async () => [],
      get: async () => values[Math.min(reads++, values.length - 1)]!,
      set: async () => undefined,
      del: async () => undefined,
    };
    let calls = 0;
    const load = memoize({
      handler: async (_required: number): Promise<number> => {
        calls += 1;
        throw new Error('handler should not run');
      },
      key: 'latest:shared',
      storage,
      cooldown: {
        duration: 0,
        miss: (body, required) => body < required,
      },
    });

    await expect(load(2)).resolves.toBe(2);
    expect(calls).toBe(0);
  });

  test('keeps Infinity entries and skips non-positive entries', async () => {
    const foreverStore = createStorage<string>();
    let foreverCalls = 0;
    const forever = memoize({
      handler: async () => {
        foreverCalls += 1;
        return 'cached';
      },
      key: 'forever',
      storage: foreverStore.storage,
      expired: Number.POSITIVE_INFINITY,
    });

    await expect(forever()).resolves.toBe('cached');
    const foreverEntry = foreverStore.entries.get('forever');
    expect(foreverEntry?.until).toBeNull();
    await expect(forever()).resolves.toBe('cached');
    expect(foreverCalls).toBe(1);

    const neverStore = createStorage<number>();
    let neverCalls = 0;
    const never = memoize({
      handler: async () => {
        neverCalls += 1;
        return neverCalls;
      },
      key: 'never',
      storage: neverStore.storage,
      expired: 0,
    });

    await expect(never()).resolves.toBe(1);
    await expect(never()).resolves.toBe(2);
  });

  test.each([
    0,
    -1,
    Number.NaN,
  ])('removes the record for a non-cacheable TTL of %s', async (expired) => {
    let removals = 0;
    const storage: MomoStorage<MemoizeEntry<string>> = {
      keys: () => [],
      get: () => null,
      set: () => undefined,
      del: () => {
        removals += 1;
      },
    };
    const load = memoize({
      handler: async () => 'fresh',
      key: 'remove-missing',
      storage,
      expired,
    });

    await expect(load()).resolves.toBe('fresh');
    expect(removals).toBe(1);
  });

  test('accepts synchronous storage implementations', async () => {
    const entries = new Map<string, MemoizeEntry<number>>();
    const storage: MomoStorage<MemoizeEntry<number>> = {
      keys: (prefix = '') => {
        return [...entries.keys()].filter((key) => key.startsWith(prefix));
      },
      get: (key) => entries.get(key) ?? null,
      set: (key, entry) => {
        entries.set(key, entry);
      },
      del: (key) => {
        entries.delete(key);
      },
    };
    let calls = 0;
    const load = memoize({
      handler: async () => {
        calls += 1;
        return calls;
      },
      key: 'sync',
      storage,
    });

    await expect(load()).resolves.toBe(1);
    await expect(load()).resolves.toBe(1);
    expect(calls).toBe(1);
  });

  test('shares the first handler call for concurrent calls with the same key', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: number[] = [];
    const { storage } = createStorage<number>();
    const load = memoize({
      handler: async (value: number) => {
        calls.push(value);
        await gate;
        return value;
      },
      key: 'flight:shared',
      storage,
    });

    const first = load(1);
    const second = load(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual([1]);

    release?.();
    await expect(Promise.all([first, second])).resolves.toEqual([1, 1]);
  });
});
