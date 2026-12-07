import { describe, expect, spyOn, test } from 'bun:test';

import { MemoryStorage, Storagefy, StoragefyCodec } from './index';
import { make, pack, unpack } from './shared';

describe('StoragefyCodec', () => {
  test('stores and reads values with asynchronous codecs', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<number>('count', {
      storage,
      encode: async (value) => `value:${value}`,
      decode: async (value) => Number(value.slice('value:'.length)),
    });

    await cell.set(1);
    await cell.set((old) => (old ?? 0) + 1);

    await expect(cell.get()).resolves.toBe(2);
    expect(unpack<string>(storage.getItem(cell.key)!).value).toBe('value:2');
    expect(Storagefy.keys(storage)).toEqual([cell.key]);
    expect(Storagefy.usage(storage)).toBeGreaterThan(0);

    await cell.del();
    await expect(cell.get()).resolves.toBeNull();
  });

  test('returns null for expired values and propagates decode failures', async () => {
    const storage = new MemoryStorage();
    const now = spyOn(Date, 'now');
    const cell = new StoragefyCodec<number>('expired', { storage });

    try {
      now.mockReturnValue(1_000);
      await cell.set(1, 1);
      now.mockReturnValue(2_001);

      await expect(cell.get()).resolves.toBeNull();
      expect(unpack<string>(storage.getItem(cell.key)!).value).toBe('1');

      const broken = new StoragefyCodec<number>('broken', { storage });
      storage.setItem(broken.key, pack(make({ value: 'broken' })));
      await expect(broken.get()).rejects.toThrow();
    } finally {
      now.mockRestore();
    }
  });

  test('rejects non-string codec output before writing', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<undefined>('undefined', { storage });

    await expect(cell.set(undefined)).rejects.toThrow(TypeError);
    expect(storage.length).toBe(0);
  });

  test('serializes concurrent functional updates on the same instance', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<number>('concurrent', { storage });
    await cell.set(0);

    await Promise.all([
      cell.set((value) => (value ?? 0) + 1),
      cell.set((value) => (value ?? 0) + 1),
    ]);

    await expect(cell.get()).resolves.toBe(2);
  });

  test('serializes deletion with pending writes in call order', async () => {
    const storage = new MemoryStorage();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cell = new StoragefyCodec<number>('delete-after-write', {
      storage,
      encode: async (value) => {
        await pending;
        return JSON.stringify(value);
      },
    });

    const write = cell.set(1);
    const deletion = cell.del();
    release();

    await Promise.all([write, deletion]);
    await expect(cell.get()).resolves.toBeNull();
  });

  test('applies a later write after a queued deletion', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<number>('write-after-delete', { storage });
    await cell.set(1);

    const deletion = cell.del();
    const write = cell.set((value) => (value ?? 0) + 1);

    await Promise.all([deletion, write]);
    await expect(cell.get()).resolves.toBe(1);
  });

  test('continues queued mutations after a rejected deletion', async () => {
    class FailingStorage extends MemoryStorage {
      fail = false;

      override removeItem(key: string): void {
        if (this.fail) {
          this.fail = false;
          throw new Error(`failed to remove ${key}`);
        }
        super.removeItem(key);
      }
    }

    const storage = new FailingStorage();
    const cell = new StoragefyCodec<number>('failed-delete', { storage });
    await cell.set(1);
    storage.fail = true;

    const deletion = cell.del();
    const write = cell.set(2);

    await expect(deletion).rejects.toThrow('failed to remove');
    await expect(write).resolves.toBeUndefined();
    await expect(cell.get()).resolves.toBe(2);
  });

  test('uses one record snapshot for a functional update and inherited TTL', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<number>('snapshot', { storage });
    await cell.set(1, 60);
    const read = spyOn(storage, 'getItem');

    try {
      await cell.set((value) => (value ?? 0) + 1);

      expect(read.mock.calls.filter(([key]) => key === cell.key)).toHaveLength(
        1,
      );
      expect(unpack<string>(storage.getItem(cell.key)!).ttl).toBe(60);
      await expect(cell.get()).resolves.toBe(2);
    } finally {
      read.mockRestore();
    }
  });

  test('decodes a fresh mutable value for every read', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<{ count: number }>('mutable', { storage });
    await cell.set({ count: 1 });

    const first = await cell.get();
    if (first) first.count = 2;

    await expect(cell.get()).resolves.toEqual({ count: 1 });
    expect(unpack<string>(storage.getItem(cell.key)!).value).toBe(
      '{"count":1}',
    );
  });

  test('clears a finite TTL when expires is null', async () => {
    const storage = new MemoryStorage();
    const cell = new StoragefyCodec<number>('ttl', { storage });
    await cell.set(1, 60);
    await cell.set(2, null);

    expect(unpack<string>(storage.getItem(cell.key)!).ttl).toBeNull();
    expect(cell.expired).toBe(Infinity);
  });
});
