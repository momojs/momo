import { describe, expect, expectTypeOf, spyOn, test } from 'bun:test';

import type { MomoStorage } from '../storage';
import type { OutboxBatch } from './outbox';
import { PersistentOutbox } from './outbox';

function parseNumber(raw: string): number {
  const value: unknown = JSON.parse(raw);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new TypeError('invalid number');
}

function createStorage(initial: ReadonlyMap<string, string> = new Map()) {
  const records = new Map(initial);
  const storage: MomoStorage<string> = {
    entries: () => [...records.entries()],
    get: (key) => records.get(key) ?? null,
    set: (key, value) => void records.set(key, value),
    del: (key) => void records.delete(key),
  };
  return { records, storage };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('PersistentOutbox', () => {
  test('keeps acknowledgement batches opaque in the type system', () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });

    expectTypeOf<{ readonly values: readonly number[] }>().not.toMatchTypeOf<
      OutboxBatch<number>
    >();
    expectTypeOf(outbox.size()).toEqualTypeOf<Promise<number>>();
    expectTypeOf(outbox.peek()).toEqualTypeOf<Promise<OutboxBatch<number>>>();
  });

  test('initializes lazily and only once', async () => {
    const { storage } = createStorage();
    const entries = spyOn(storage, 'entries');
    const outbox = new PersistentOutbox<number>({ storage });

    expect(entries).not.toHaveBeenCalled();
    expect(await outbox.size()).toBe(0);
    expect((await outbox.peek()).values).toEqual([]);
    expect(entries).toHaveBeenCalledTimes(1);
  });

  test('retries lazy initialization after a transient read failure', async () => {
    const { storage } = createStorage(
      new Map([['1:restored', JSON.stringify('restored')]]),
    );
    const failure = new DOMException('Unavailable', 'NetworkError');
    const entries = spyOn(storage, 'entries').mockImplementationOnce(() => {
      throw failure;
    });
    const outbox = new PersistentOutbox<string>({ storage });

    try {
      await expect(outbox.size()).rejects.toBe(failure);
      await expect(outbox.size()).resolves.toBe(1);
      expect((await outbox.peek()).values).toEqual(['restored']);
      expect(entries).toHaveBeenCalledTimes(2);
    } finally {
      entries.mockRestore();
    }
  });

  test('lets an already queued operation retry failed initialization', async () => {
    const { storage } = createStorage();
    const failure = new DOMException('Unavailable', 'NetworkError');
    let reads = 0;
    const original = storage.entries.bind(storage);
    storage.entries = () => {
      reads += 1;
      if (reads === 1) throw failure;
      return original();
    };
    const outbox = new PersistentOutbox<number>({ storage });

    const rejected = outbox.size();
    const accepted = outbox.append(1);

    await expect(rejected).rejects.toBe(failure);
    await expect(accepted).resolves.toBe(1);
    expect((await outbox.peek()).values).toEqual([1]);
    expect(reads).toBe(2);
  });

  test('appends a canonical snapshot and restores it', async () => {
    const { storage } = createStorage();
    const value = { n: 1, omitted: undefined };
    const outbox = new PersistentOutbox<{ n: number }>({ storage });

    const appended = outbox.append(value);
    value.n = 2;

    expect(await appended).toEqual({ n: 1 });
    expect((await outbox.peek()).values).toEqual([{ n: 1 }]);
    expect(
      (await new PersistentOutbox<{ n: number }>({ storage }).peek()).values,
    ).toEqual([{ n: 1 }]);
  });

  test('supports asynchronous storage methods', async () => {
    const records = new Map<string, string>();
    const storage: MomoStorage<string> = {
      entries: async () => [...records.entries()],
      get: async (key) => records.get(key) ?? null,
      set: async (key, value) => void records.set(key, value),
      del: async (key) => void records.delete(key),
    };
    const outbox = new PersistentOutbox<string>({ storage });

    await outbox.append('queued');
    const batch = await outbox.peek();
    expect(batch.values).toEqual(['queued']);

    await outbox.ack(batch);
    expect(await outbox.size()).toBe(0);
  });

  test('serializes reads and mutations by call order', async () => {
    const { records, storage } = createStorage();
    const entered = deferred();
    const release = deferred();
    let writes = 0;
    storage.set = async (key, value) => {
      writes += 1;
      if (writes === 1) {
        entered.resolve();
        await release.promise;
      }
      records.set(key, value);
    };
    const outbox = new PersistentOutbox<string>({ storage });

    const first = outbox.append('first');
    const second = outbox.append('second');
    const peeked = outbox.peek();

    await entered.promise;
    expect(writes).toBe(1);
    release.resolve();

    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect((await peeked).values).toEqual(['first', 'second']);
  });

  test('continues queued operations after a rejected append', async () => {
    const { records, storage } = createStorage();
    const failure = new DOMException('Full', 'QuotaExceededError');
    let writes = 0;
    storage.set = (key, value) => {
      writes += 1;
      if (writes === 1) throw failure;
      records.set(key, value);
    };
    const outbox = new PersistentOutbox<number>({ storage });

    const rejected = outbox.append(1);
    const accepted = outbox.append(2);

    await expect(rejected).rejects.toBe(failure);
    await expect(accepted).resolves.toBe(2);
    expect((await outbox.peek()).values).toEqual([2]);
  });

  test('acknowledges exactly the captured records', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<string>({ storage });
    await outbox.append('old');
    const first = await outbox.peek();
    const second = await outbox.peek();

    await outbox.ack(second);
    await outbox.append('later');
    await outbox.ack(first);
    await outbox.ack(first);

    expect((await outbox.peek()).values).toEqual(['later']);
    expect(
      (await new PersistentOutbox<string>({ storage }).peek()).values,
    ).toEqual(['later']);
  });

  test('does not access storage after a batch is acknowledged', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();
    await outbox.ack(batch);
    const del = spyOn(storage, 'del');

    try {
      await outbox.ack(batch);
      expect(del).not.toHaveBeenCalled();
    } finally {
      del.mockRestore();
    }
  });

  test('coalesces concurrent acknowledgement of the same batch', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();
    const del = spyOn(storage, 'del');

    try {
      await Promise.all([outbox.ack(batch), outbox.ack(batch)]);
      expect(del).toHaveBeenCalledTimes(1);
    } finally {
      del.mockRestore();
    }
  });

  test('rejects a batch created by another outbox', async () => {
    const { storage } = createStorage();
    const first = new PersistentOutbox<number>({ storage });
    const second = new PersistentOutbox<number>({ storage });
    await first.append(1);

    await expect(second.ack(await first.peek())).rejects.toThrow(
      'another outbox',
    );
  });

  test('allows two instances to acknowledge the same stored record', async () => {
    const { storage } = createStorage();
    const first = new PersistentOutbox<string>({ storage });
    await first.append('shared');
    const second = new PersistentOutbox<string>({ storage });
    const secondBatch = await second.peek();

    await second.ack(secondBatch);
    await first.append('later');
    await first.ack(await first.peek(1));

    expect(
      (await new PersistentOutbox<string>({ storage }).peek()).values,
    ).toEqual(['later']);
  });

  test('preserves records appended by another live instance', async () => {
    const { storage } = createStorage();
    const first = new PersistentOutbox<string>({ storage });
    const second = new PersistentOutbox<string>({ storage });
    await Promise.all([first.size(), second.size()]);

    await first.append('first');
    await second.append('second');
    await first.clear();

    expect(
      (await new PersistentOutbox<string>({ storage }).peek()).values,
    ).toEqual(['second']);
  });

  test('does not overwrite records from concurrent writers', async () => {
    const { records, storage } = createStorage();
    const clock = spyOn(Date, 'now').mockReturnValue(100);
    try {
      const first = new PersistentOutbox<string>({ storage });
      const second = new PersistentOutbox<string>({ storage });

      await Promise.all([first.append('first'), second.append('second')]);

      expect(records).toHaveLength(2);
      expect(
        new Set(
          (await new PersistentOutbox<string>({ storage }).peek()).values,
        ),
      ).toEqual(new Set(['first', 'second']));
    } finally {
      clock.mockRestore();
    }
  });

  test('clears visible records without parsing their values again', async () => {
    const { records, storage } = createStorage();
    let canParse = true;
    const parse = (raw: string) => {
      if (!canParse) throw new Error('parser unavailable');
      return parseNumber(raw);
    };
    const outbox = new PersistentOutbox<number>({ storage, parse });
    await outbox.append(1);
    await outbox.append(2);
    canParse = false;

    await expect(outbox.clear()).resolves.toBeUndefined();
    expect(await outbox.size()).toBe(0);
    expect(records).toHaveLength(0);
  });

  test('keeps a batch retryable when acknowledgement fails', async () => {
    const { records, storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();
    const failure = new DOMException('Denied', 'SecurityError');
    const original = storage.del.bind(storage);
    const del = spyOn(storage, 'del').mockImplementationOnce(() => {
      throw failure;
    });

    await expect(outbox.ack(batch)).rejects.toBe(failure);
    expect(await outbox.size()).toBe(1);
    del.mockImplementation(original);

    await outbox.ack(batch);
    expect(await outbox.size()).toBe(0);
    expect(records).toHaveLength(0);
  });

  test('keeps a multi-record batch retryable after a partial acknowledgement', async () => {
    const { records, storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    await outbox.append(2);
    const batch = await outbox.peek();
    const failure = new DOMException('Denied', 'SecurityError');
    const original = storage.del.bind(storage);
    let removals = 0;
    const del = spyOn(storage, 'del').mockImplementation(async (key) => {
      removals += 1;
      if (removals === 2) throw failure;
      await original(key);
    });

    await expect(outbox.ack(batch)).rejects.toBe(failure);
    expect(await outbox.size()).toBe(2);
    expect(records).toHaveLength(1);
    del.mockImplementation(original);

    await expect(outbox.ack(batch)).resolves.toBeUndefined();
    expect(await outbox.size()).toBe(0);
    expect(records).toHaveLength(0);
  });

  test('keeps an old receipt idempotent after clearing visible records', async () => {
    const { records, storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();

    await outbox.clear();
    await outbox.append(2);

    await outbox.ack(batch);
    await outbox.ack(batch);
    expect((await outbox.peek()).values).toEqual([2]);
    expect(records).toHaveLength(1);
  });

  test('captures clear at its queued position', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });

    const first = outbox.append(1);
    const clear = outbox.clear();
    const second = outbox.append(2);
    await Promise.all([first, clear, second]);

    expect((await outbox.peek()).values).toEqual([2]);
  });

  test('rejects parsing and storage failures without accepting the value', async () => {
    const { records, storage } = createStorage();
    const outbox = new PersistentOutbox({ storage, parse: parseNumber });

    await expect(outbox.append(Number.NaN)).rejects.toThrow('invalid');
    expect(await outbox.size()).toBe(0);

    const failure = new DOMException('Full', 'QuotaExceededError');
    const set = spyOn(storage, 'set').mockImplementationOnce(() => {
      throw failure;
    });
    await expect(outbox.append(1)).rejects.toBe(failure);
    expect(await outbox.size()).toBe(0);
    expect(records).toHaveLength(0);
    set.mockRestore();
  });

  test('throws or drops invalid restored records according to strict', async () => {
    const invalid = JSON.stringify('invalid');
    const strictStorage = createStorage(new Map([['1:broken', invalid]]));

    await expect(
      new PersistentOutbox({
        storage: strictStorage.storage,
        parse: parseNumber,
      }).size(),
    ).rejects.toThrow('invalid');
    expect(strictStorage.records).toHaveLength(1);

    const looseStorage = createStorage(new Map([['1:broken', invalid]]));
    const dropped = new PersistentOutbox({
      storage: looseStorage.storage,
      parse: parseNumber,
      strict: false,
    });
    expect(await dropped.size()).toBe(0);
    expect(looseStorage.records).toHaveLength(0);
  });

  test('retries strict restoration after an invalid record is repaired', async () => {
    const { records, storage } = createStorage(
      new Map([['1:repaired', JSON.stringify('invalid')]]),
    );
    const outbox = new PersistentOutbox({ storage, parse: parseNumber });

    await expect(outbox.size()).rejects.toThrow('invalid');
    records.set('1:repaired', JSON.stringify(1));

    await expect(outbox.size()).resolves.toBe(1);
    expect((await outbox.peek()).values).toEqual([1]);
  });

  test('propagates and retries non-strict cleanup failures', async () => {
    const { records, storage } = createStorage(
      new Map([['1:broken', JSON.stringify('invalid')]]),
    );
    const failure = new DOMException('Denied', 'SecurityError');
    const original = storage.del.bind(storage);
    storage.del = () => Promise.reject(failure);
    const outbox = new PersistentOutbox({
      storage,
      parse: parseNumber,
      strict: false,
    });

    await expect(outbox.size()).rejects.toBe(failure);
    storage.del = original;
    await expect(outbox.size()).resolves.toBe(0);
    expect(records).toHaveLength(0);
  });

  test('ignores keys that are not outbox record identifiers', async () => {
    const { records, storage } = createStorage(
      new Map([
        ['metadata', 'invalid JSON'],
        ['1:record', JSON.stringify(1)],
      ]),
    );
    const outbox = new PersistentOutbox({ storage, parse: parseNumber });

    expect((await outbox.peek()).values).toEqual([1]);
    expect(records.has('metadata')).toBe(true);
  });

  test('restores by local order and advances past restored records', async () => {
    const { records, storage } = createStorage(
      new Map([
        ['101:b', JSON.stringify('second')],
        ['100:a', JSON.stringify('first')],
      ]),
    );
    const clock = spyOn(Date, 'now').mockReturnValue(50);
    try {
      const outbox = new PersistentOutbox<string>({ storage });
      expect((await outbox.peek()).values).toEqual(['first', 'second']);

      await outbox.append('third');
      expect((await outbox.peek()).values).toEqual([
        'first',
        'second',
        'third',
      ]);
      expect([...records.keys()].some((key) => key.startsWith('102:'))).toBe(
        true,
      );
    } finally {
      clock.mockRestore();
    }
  });

  test('validates peek limits and freezes batch values', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);

    expect((await outbox.peek(0)).values).toEqual([]);
    expect(Object.isFrozen((await outbox.peek()).values)).toBe(true);
    await expect(outbox.peek(-1)).rejects.toThrow(RangeError);
    await expect(outbox.peek(0.5)).rejects.toThrow(RangeError);
    await expect(outbox.peek(Number.POSITIVE_INFINITY)).rejects.toThrow(
      RangeError,
    );
  });
});
