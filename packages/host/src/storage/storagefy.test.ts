import { describe, expect, expectTypeOf, spyOn, test } from 'bun:test';

import type { ReadonlyDeep } from 'type-fest';

import { MemoryStorage } from './memory';
import { unpack } from './shared';
import { Storagefy } from './storagefy';

describe('Storagefy current behavior', () => {
  test('propagates backend reads and rejects unencodable values before writing', () => {
    const failure = new Error('backend failed');
    class FailingStorage extends MemoryStorage {
      override getItem(_key: string): string | null {
        throw failure;
      }
    }

    const failing = new Storagefy('failing', new FailingStorage());
    expect(() => failing.get()).toThrow(failure);

    const errors = spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = new MemoryStorage();
    const cell = new Storagefy<unknown>('undefined', storage);
    try {
      expect(() => cell.set(undefined)).toThrow(TypeError);
      expect(storage.length).toBe(0);
    } finally {
      errors.mockRestore();
    }
  });

  test('does not refresh expired or malformed records', () => {
    const storage = new MemoryStorage();
    const now = spyOn(Date, 'now').mockReturnValue(1_000);
    const stale = new Storagefy<{ count: number }>('stale', storage);

    try {
      stale.set({ count: 1 }, 1);
      const raw = storage.getItem(stale.key);
      now.mockReturnValue(2_001);

      stale.expire(60);
      expect(stale.get()).toBeNull();
      expect(storage.getItem(stale.key)).toBe(raw);

      const broken = new Storagefy<number>('broken', storage);
      storage.setItem(broken.key, 'broken');
      expect(() => broken.expire(60)).not.toThrow();
      expect(storage.getItem(broken.key)).toBe('broken');
    } finally {
      now.mockRestore();
    }
  });

  test('propagates backend read failures without deleting healthy records', () => {
    const failure = new Error('read failed');
    class FlakyStorage extends MemoryStorage {
      failNextRead = false;

      override getItem(key: string): string | null {
        if (this.failNextRead) {
          this.failNextRead = false;
          throw failure;
        }
        return super.getItem(key);
      }
    }

    const storage = new FlakyStorage();
    const cell = new Storagefy<number>('healthy', storage);
    cell.set(1, 60);

    storage.failNextRead = true;
    expect(() => cell.expire(120)).toThrow(failure);
    expect(cell.get()).toBe(1);

    storage.failNextRead = true;
    expect(() => cell.prune()).toThrow(failure);
    expect(cell.get()).toBe(1);
  });

  test('prunes expired and malformed records', () => {
    const storage = new MemoryStorage();
    const now = spyOn(Date, 'now').mockReturnValue(1_000);
    const stale = new Storagefy<number>('stale', storage);
    const current = new Storagefy<number>('current', storage);
    const broken = new Storagefy<number>('broken', storage);

    try {
      stale.set(1, 1);
      current.set(2, 60);
      storage.setItem(broken.key, 'broken');
      now.mockReturnValue(2_001);

      stale.prune();
      current.prune();
      broken.prune();

      expect(storage.getItem(stale.key)).toBeNull();
      expect(storage.getItem(current.key)).not.toBeNull();
      expect(storage.getItem(broken.key)).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  test('lists keys from its own namespace without parsing', () => {
    const storage = new MemoryStorage();
    const kept = new Storagefy<number>('kept', storage);
    const broken = new Storagefy<number>('broken', storage);
    kept.set(1, 60);
    storage.setItem(broken.key, 'broken');
    storage.setItem('StoragefyOther:other', '2');

    expect(Storagefy.keys(storage)).toEqual([kept.key, broken.key]);
  });

  test('finishes clear before notifying subscribers', () => {
    const storage = new MemoryStorage();
    const cell = new Storagefy('clear', storage);
    cell.set(1, 60);
    const lengths: number[] = [];
    const stop = cell.subscribe(() => lengths.push(storage.length));

    Storagefy.clear(storage);
    stop();

    expect(lengths).toEqual([0]);
  });

  test('keeps partial clear failures observable and retryable', () => {
    class FailingStorage extends MemoryStorage {
      failKey: string | undefined;

      override removeItem(key: string): void {
        if (key === this.failKey) throw new Error(`failed to remove ${key}`);
        super.removeItem(key);
      }
    }

    const storage = new FailingStorage();
    const first = new Storagefy<number>('first', storage);
    const second = new Storagefy<number>('second', storage);
    first.set(1, 60);
    second.set(2, 60);
    let firstCalls = 0;
    let secondCalls = 0;
    const stopFirst = first.subscribe(() => firstCalls++);
    const stopSecond = second.subscribe(() => secondCalls++);
    storage.failKey = second.key;

    try {
      expect(() => Storagefy.clear(storage)).toThrow('failed to remove');
      expect(first.get()).toBeNull();
      expect(second.get()).toBe(2);
      expect(firstCalls).toBe(1);
      expect(secondCalls).toBe(0);
      expect(Storagefy.keys(storage)).toEqual([second.key]);

      storage.failKey = undefined;
      Storagefy.clear(storage);
      expect(storage.length).toBe(0);
    } finally {
      stopFirst();
      stopSecond();
    }
  });

  test('clear removes every own namespace key without touching others', () => {
    const storage = new MemoryStorage();
    storage.setItem('Storagefy:orphan', 'broken');
    storage.setItem('StoragefyOther:other', '2');

    Storagefy.clear(storage);

    expect([...storage.store]).toEqual([['StoragefyOther:other', '2']]);
  });

  test('isolates listener failures after a successful write', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'reportError',
    );
    const failure = new Error('listener failed');
    const reports: unknown[] = [];
    Object.defineProperty(globalThis, 'reportError', {
      configurable: true,
      value: (error: unknown) => reports.push(error),
    });

    const storage = new MemoryStorage();
    const cell = new Storagefy('listeners', storage);
    let calls = 0;
    const stopFailing = cell.subscribe(() => {
      throw failure;
    });
    const stopWorking = cell.subscribe(() => calls++);

    try {
      expect(() => cell.set(1)).not.toThrow();
      expect(cell.get()).toBe(1);
      expect(calls).toBe(1);
      expect(reports).toEqual([failure]);
    } finally {
      stopFailing();
      stopWorking();
      if (descriptor) {
        Object.defineProperty(globalThis, 'reportError', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'reportError');
      }
    }
  });

  test('keeps the previous complete record when setItem fails', () => {
    class FailingStorage extends MemoryStorage {
      failKey: string | undefined;

      override setItem(key: string, value: string): void {
        if (key === this.failKey) throw new Error(`failed to write ${key}`);
        super.setItem(key, value);
      }
    }

    const errors = spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = new FailingStorage();
    const cell = new Storagefy<number>('atomic', storage);
    let calls = 0;
    const stop = cell.subscribe(() => calls++);

    try {
      storage.failKey = cell.key;
      expect(() => cell.set(1, 60)).toThrow('failed to write');
      expect(storage.getItem(cell.key)).toBeNull();
      expect(calls).toBe(0);

      storage.failKey = undefined;
      cell.set(1, 60);
      const previous = storage.getItem(cell.key);
      expect(previous).not.toBeNull();
      calls = 0;

      storage.failKey = cell.key;
      expect(() => cell.set(2, 120)).toThrow('failed to write');
      expect(storage.getItem(cell.key)).toBe(previous);
      expect(cell.get()).toBe(1);
      expect(unpack<number>(previous!).ttl).toBe(60);
      expect(calls).toBe(0);
    } finally {
      stop();
      errors.mockRestore();
    }
  });

  test('keeps the record visible when its single removeItem fails', () => {
    class FailingStorage extends MemoryStorage {
      failKey: string | undefined;

      override removeItem(key: string): void {
        if (key === this.failKey) throw new Error(`failed to remove ${key}`);
        super.removeItem(key);
      }
    }

    const storage = new FailingStorage();
    const cell = new Storagefy<number>('atomic-delete', storage);
    cell.set(1, 60);
    storage.failKey = cell.key;

    expect(() => cell.del()).toThrow('failed to remove');
    expect(cell.get()).toBe(1);
    expect(Storagefy.keys(storage)).toEqual([cell.key]);

    storage.failKey = undefined;
    cell.del();
    expect(cell.get()).toBeNull();
    expect(Storagefy.keys(storage)).toEqual([]);
  });

  test('returns the same deeply frozen value for the same record raw', () => {
    const storage = new MemoryStorage();
    const cell = new Storagefy<{ nested: { count: number } }>(
      'frozen',
      storage,
    );
    cell.set({ nested: { count: 1 } });

    const value = cell.get();
    expect(value).not.toBeNull();
    expect(cell.get()).toBe(value);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value?.nested)).toBe(true);
    expect(() => {
      if (value) Object.defineProperty(value.nested, 'count', { value: 2 });
    }).toThrow(TypeError);
  });

  test('exposes deeply readonly values to readers and update callbacks', () => {
    type State = { nested: { count: number }; labels: string[] };
    const cell = new Storagefy<State>('readonly', new MemoryStorage());
    cell.set({ nested: { count: 1 }, labels: ['first'] });

    expectTypeOf(cell.get()).toEqualTypeOf<ReadonlyDeep<State> | null>();
    cell.set((previous) => {
      expectTypeOf(previous).toEqualTypeOf<ReadonlyDeep<State> | null>();
      return {
        nested: { count: (previous?.nested.count ?? 0) + 1 },
        labels: [...(previous?.labels ?? []), 'second'],
      };
    });
    cell.expire((value) => {
      expectTypeOf(value).toEqualTypeOf<ReadonlyDeep<State> | null>();
      return value?.nested.count ?? 0;
    });

    expect(cell.get()).toEqual({
      nested: { count: 2 },
      labels: ['first', 'second'],
    });
  });

  test('preserves TTL on omission, refreshes utime and clears with null', () => {
    const storage = new MemoryStorage();
    const now = spyOn(Date, 'now').mockReturnValue(1_000);
    const cell = new Storagefy<number>('ttl', storage);

    try {
      cell.set(1, 60);
      now.mockReturnValue(2_000);
      cell.set(2);
      expect(unpack<number>(storage.getItem(cell.key)!)).toEqual({
        version: 1,
        value: 2,
        ttl: 60,
        utime: 2_000,
      });

      cell.set(3, null);
      expect(unpack<number>(storage.getItem(cell.key)!).ttl).toBeNull();
      expect(cell.expired).toBe(Infinity);
      expect(storage.length).toBe(1);
    } finally {
      now.mockRestore();
    }
  });

  test('supports fractional TTL from the Unix epoch', () => {
    const storage = new MemoryStorage();
    const now = spyOn(Date, 'now').mockReturnValue(0);
    const cell = new Storagefy<number>('fractional-ttl', storage);

    try {
      cell.set(1, 0.08);
      expect(cell.expired).toBe(80);
      now.mockReturnValue(81);
      expect(cell.get()).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  test('notifies once for each single-record mutation', () => {
    const storage = new MemoryStorage();
    const cell = new Storagefy<number>('notifications', storage);
    let calls = 0;
    const stop = cell.subscribe(() => calls++);

    try {
      cell.set(1, 60);
      expect(calls).toBe(1);
      cell.expire(120);
      expect(calls).toBe(2);
      cell.del();
      expect(calls).toBe(3);
    } finally {
      stop();
    }
  });
});
