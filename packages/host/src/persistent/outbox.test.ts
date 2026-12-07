import { describe, expect, expectTypeOf, spyOn, test } from 'bun:test';

import type {
  SequenceStorage,
  SequenceStorageEntry,
  SequenceStorageRange,
} from '../storage/sequence';
import type { OutboxBatch } from './outbox';
import { PersistentOutbox } from './outbox';

function parseNumber(raw: string): number {
  const value: unknown = JSON.parse(raw);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new TypeError('invalid number');
}

function createStorage(initial: readonly string[] = []) {
  const records = new Map<string, string>();
  const history: string[] = [];
  let sequence = 0;

  const append = (value: string) => {
    sequence += 1;
    const id = `sequence-${sequence}`;
    history.push(id);
    records.set(id, value);
    return id;
  };

  for (const value of initial) append(value);

  const storage: SequenceStorage<string> = {
    append,
    range: ({ after, limit }: SequenceStorageRange = {}) => {
      if (limit === 0) return [];

      const index = after === undefined ? -1 : history.indexOf(after);
      if (after !== undefined && index === -1) {
        throw new TypeError(`unknown cursor: ${after}`);
      }

      const entries: SequenceStorageEntry<string>[] = [];
      for (const id of history.slice(index + 1)) {
        const value = records.get(id);
        if (value === undefined) continue;
        entries.push({ id, value });
        if (limit !== undefined && entries.length === limit) break;
      }
      return entries;
    },
    del: (id) => void records.delete(id),
    size: () => records.size,
    clear: () => void records.clear(),
  };

  return { append, history, records, storage };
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

  test('does not access storage in the constructor and reads storage for every query', async () => {
    const { storage } = createStorage();
    const size = spyOn(storage, 'size');
    const range = spyOn(storage, 'range');
    const outbox = new PersistentOutbox<number>({ storage });

    expect(size).not.toHaveBeenCalled();
    expect(range).not.toHaveBeenCalled();
    expect(await outbox.size()).toBe(0);
    expect((await outbox.peek()).values).toEqual([]);
    expect(size).toHaveBeenCalledTimes(1);
    expect(range).toHaveBeenCalledTimes(1);
    expect(range).toHaveBeenCalledWith({ limit: undefined });
  });

  test('counts records without reading or parsing their values', async () => {
    const { storage } = createStorage(['invalid JSON']);
    const range = spyOn(storage, 'range');
    const outbox = new PersistentOutbox({
      storage,
      parse: () => {
        throw new Error('must not parse');
      },
    });

    expect(await outbox.size()).toBe(1);
    expect(range).not.toHaveBeenCalled();
  });

  test('reads one finite storage page', async () => {
    const { storage } = createStorage([JSON.stringify(1)]);
    const range = spyOn(storage, 'range');
    const outbox = new PersistentOutbox<number>({ storage });

    expect((await outbox.peek(20)).values).toEqual([1]);
    expect(range).toHaveBeenCalledTimes(1);
    expect(range).toHaveBeenCalledWith({ limit: 20 });
  });

  test('continues queued operations after a failed query', async () => {
    const { storage } = createStorage();
    const failure = new DOMException('Unavailable', 'NetworkError');
    spyOn(storage, 'size').mockImplementationOnce(() => {
      throw failure;
    });
    const outbox = new PersistentOutbox<number>({ storage });

    const rejected = outbox.size();
    const accepted = outbox.append(1);

    await expect(rejected).rejects.toBe(failure);
    await expect(accepted).resolves.toBe(1);
    expect((await outbox.peek()).values).toEqual([1]);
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

  test('lets storage preserve order across outbox instances', async () => {
    const { history, storage } = createStorage();
    const first = new PersistentOutbox<string>({ storage });
    await first.append('first');

    const restarted = new PersistentOutbox<string>({ storage });
    await restarted.append('second');

    expect((await restarted.peek()).values).toEqual(['first', 'second']);
    expect(history).toEqual(['sequence-1', 'sequence-2']);
  });

  test('supports asynchronous storage methods', async () => {
    const base = createStorage();
    const storage: SequenceStorage<string> = {
      append: async (value) => await base.storage.append(value),
      range: async (options) => await base.storage.range(options),
      del: async (id) => {
        await base.storage.del(id);
      },
      size: async () => await base.storage.size(),
      clear: async () => {
        await base.storage.clear();
      },
    };
    const outbox = new PersistentOutbox<string>({ storage });

    await outbox.append('queued');
    const batch = await outbox.peek();
    expect(batch.values).toEqual(['queued']);

    await outbox.ack(batch);
    expect(await outbox.size()).toBe(0);
  });

  test('serializes reads and mutations by call order', async () => {
    const { storage } = createStorage();
    const entered = deferred();
    const release = deferred();
    const original = storage.append.bind(storage);
    let writes = 0;
    storage.append = async (value) => {
      writes += 1;
      if (writes === 1) {
        entered.resolve();
        await release.promise;
      }
      return original(value);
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

  test('waits for a failed read before continuing the operation queue', async () => {
    const { storage } = createStorage([JSON.stringify(1)]);
    const entered = deferred();
    const release = deferred();
    const failure = new DOMException('Unavailable', 'NetworkError');
    spyOn(storage, 'range').mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      throw failure;
    });
    const append = spyOn(storage, 'append');
    const outbox = new PersistentOutbox<number>({ storage });

    const rejected = outbox.peek();
    const accepted = outbox.append(2);

    await entered.promise;
    await Promise.resolve();
    expect(append).not.toHaveBeenCalled();
    release.resolve();

    await expect(rejected).rejects.toBe(failure);
    await expect(accepted).resolves.toBe(2);
    expect((await outbox.peek()).values).toEqual([1, 2]);
  });

  test('continues queued operations after a rejected append', async () => {
    const { storage } = createStorage();
    const failure = new DOMException('Full', 'QuotaExceededError');
    spyOn(storage, 'append').mockImplementationOnce(() => {
      throw failure;
    });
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

    await outbox.ack(batch);
    expect(del).not.toHaveBeenCalled();
  });

  test('coalesces concurrent acknowledgement of the same batch', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();
    const del = spyOn(storage, 'del');

    await Promise.all([outbox.ack(batch), outbox.ack(batch)]);
    expect(del).toHaveBeenCalledTimes(1);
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
    const firstBatch = await first.peek();
    const secondBatch = await second.peek();

    await second.ack(secondBatch);
    await first.ack(firstBatch);
    await first.append('later');

    expect(
      (await new PersistentOutbox<string>({ storage }).peek()).values,
    ).toEqual(['later']);
  });

  test('reads records appended by another live instance in storage order', async () => {
    const { storage } = createStorage();
    const first = new PersistentOutbox<string>({ storage });
    const second = new PersistentOutbox<string>({ storage });

    await first.append('first');
    await second.append('second');

    expect((await first.peek()).values).toEqual(['first', 'second']);
    expect((await second.peek()).values).toEqual(['first', 'second']);
  });

  test('clears records without reading or parsing their values', async () => {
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
    const range = spyOn(storage, 'range');

    await expect(outbox.clear()).resolves.toBeUndefined();
    expect(await outbox.size()).toBe(0);
    expect(records.size).toBe(0);
    expect(range).not.toHaveBeenCalled();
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
    expect(records.size).toBe(0);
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
    const del = spyOn(storage, 'del').mockImplementation(async (id) => {
      removals += 1;
      if (removals === 2) throw failure;
      await original(id);
    });

    await expect(outbox.ack(batch)).rejects.toBe(failure);
    expect(await outbox.size()).toBe(1);
    expect(records.size).toBe(1);
    del.mockImplementation(original);

    await expect(outbox.ack(batch)).resolves.toBeUndefined();
    expect(await outbox.size()).toBe(0);
    expect(records.size).toBe(0);
  });

  test('keeps old receipts harmless after clear and never reuses IDs', async () => {
    const { history, records, storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const batch = await outbox.peek();
    const oldId = history[0];

    await outbox.clear();
    await outbox.append(2);
    const newId = history[1];

    expect(oldId).toBeDefined();
    expect(newId).toBeDefined();
    expect(newId).not.toBe(oldId);
    expect(new Set(history).size).toBe(2);
    expect([...records.keys()]).toEqual([newId]);

    await outbox.ack(batch);
    await outbox.ack(batch);
    expect((await outbox.peek()).values).toEqual([2]);
    expect([...records.keys()]).toEqual([newId]);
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
    const append = spyOn(storage, 'append');

    await expect(outbox.append(Number.NaN)).rejects.toThrow('invalid');
    expect(append).not.toHaveBeenCalled();
    expect(await outbox.size()).toBe(0);

    const failure = new DOMException('Full', 'QuotaExceededError');
    append.mockImplementationOnce(() => {
      throw failure;
    });
    await expect(outbox.append(1)).rejects.toBe(failure);
    expect(await outbox.size()).toBe(0);
    expect(records.size).toBe(0);
  });

  test('rejects a non-string encoded value before accessing storage', async () => {
    const { storage } = createStorage();
    const append = spyOn(storage, 'append');
    const outbox = new PersistentOutbox<undefined>({ storage });

    await expect(outbox.append(undefined)).rejects.toThrow(
      'stringify must return a string',
    );
    expect(append).not.toHaveBeenCalled();
    expect(await outbox.size()).toBe(0);
  });

  test('throws or drops invalid restored records according to strict', async () => {
    const invalid = JSON.stringify('invalid');
    const strictStorage = createStorage([invalid]);

    await expect(
      new PersistentOutbox({
        storage: strictStorage.storage,
        parse: parseNumber,
      }).peek(),
    ).rejects.toThrow('invalid');
    expect(strictStorage.records.size).toBe(1);

    const looseStorage = createStorage([invalid]);
    const dropped = new PersistentOutbox({
      storage: looseStorage.storage,
      parse: parseNumber,
      strict: false,
    });
    expect((await dropped.peek()).values).toEqual([]);
    expect(looseStorage.records.size).toBe(0);
  });

  test('retries strict restoration after an invalid record is repaired', async () => {
    const { history, records, storage } = createStorage([
      JSON.stringify('invalid'),
    ]);
    const outbox = new PersistentOutbox({ storage, parse: parseNumber });

    await expect(outbox.peek()).rejects.toThrow('invalid');
    const [id] = history;
    if (id === undefined) throw new Error('missing test record');
    records.set(id, JSON.stringify(1));

    await expect(outbox.size()).resolves.toBe(1);
    expect((await outbox.peek()).values).toEqual([1]);
  });

  test('keeps a strict mixed page unchanged after parsing fails', async () => {
    const { history, records, storage } = createStorage([
      JSON.stringify(1),
      JSON.stringify('invalid'),
      JSON.stringify(3),
    ]);
    const del = spyOn(storage, 'del');
    const outbox = new PersistentOutbox({ storage, parse: parseNumber });

    await expect(outbox.peek(2)).rejects.toThrow('invalid');
    expect(del).not.toHaveBeenCalled();
    expect(records.size).toBe(3);

    const invalidId = history[1];
    if (invalidId === undefined) throw new Error('missing invalid record');
    records.set(invalidId, JSON.stringify(2));
    expect((await outbox.peek(2)).values).toEqual([1, 2]);
  });

  test('propagates and retries non-strict cleanup failures', async () => {
    const { records, storage } = createStorage([JSON.stringify('invalid')]);
    const failure = new DOMException('Denied', 'SecurityError');
    const original = storage.del.bind(storage);
    storage.del = () => Promise.reject(failure);
    const outbox = new PersistentOutbox({
      storage,
      parse: parseNumber,
      strict: false,
    });

    await expect(outbox.peek()).rejects.toBe(failure);
    storage.del = original;
    expect((await outbox.peek()).values).toEqual([]);
    expect(records.size).toBe(0);
  });

  test('retries non-strict cleanup after a partial failure', async () => {
    const { records, storage } = createStorage([
      JSON.stringify('first invalid'),
      JSON.stringify('second invalid'),
      JSON.stringify(3),
    ]);
    const failure = new DOMException('Denied', 'SecurityError');
    const original = storage.del.bind(storage);
    let removals = 0;
    const del = spyOn(storage, 'del').mockImplementation(async (id) => {
      removals += 1;
      if (removals === 2) throw failure;
      await original(id);
    });
    const outbox = new PersistentOutbox({
      storage,
      parse: parseNumber,
      strict: false,
    });

    await expect(outbox.peek(3)).rejects.toBe(failure);
    expect(records.size).toBe(2);
    del.mockImplementation(original);

    expect((await outbox.peek(3)).values).toEqual([3]);
    expect([...records.values()]).toEqual([JSON.stringify(3)]);
  });

  test('counts invalid records toward a limited non-strict page', async () => {
    const { history, records, storage } = createStorage([
      JSON.stringify(1),
      JSON.stringify('invalid'),
      JSON.stringify(3),
    ]);
    const size = spyOn(storage, 'size');
    const range = spyOn(storage, 'range');
    const del = spyOn(storage, 'del');
    const outbox = new PersistentOutbox({
      storage,
      parse: parseNumber,
      strict: false,
    });

    const batch = await outbox.peek(2);

    expect(batch.values).toEqual([1]);
    expect(size).not.toHaveBeenCalled();
    expect(range).toHaveBeenCalledTimes(1);
    expect(range).toHaveBeenCalledWith({ limit: 2 });
    expect(del).toHaveBeenCalledWith(history[1]);
    expect(records.size).toBe(2);

    await outbox.ack(batch);
    expect([...records.values()]).toEqual([JSON.stringify(3)]);
  });

  test('does not chase concurrent invalid appends beyond the selected page', async () => {
    const base = createStorage([JSON.stringify('invalid')]);
    const original = base.storage.range.bind(base.storage);
    const range = spyOn(base.storage, 'range').mockImplementation((options) => {
      base.append(JSON.stringify('concurrent invalid'));
      return original(options);
    });
    const outbox = new PersistentOutbox({
      storage: base.storage,
      parse: parseNumber,
      strict: false,
    });

    const batch = await outbox.peek(1);

    expect(batch.values).toEqual([]);
    expect(range).toHaveBeenCalledTimes(1);
    expect(await outbox.size()).toBe(1);
  });

  test('advances past a fully invalid page on the next peek', async () => {
    const { storage } = createStorage([
      JSON.stringify('invalid'),
      JSON.stringify(2),
    ]);
    const outbox = new PersistentOutbox({
      storage,
      parse: parseNumber,
      strict: false,
    });

    const empty = await outbox.peek(1);
    const next = await outbox.peek(1);

    expect(empty.values).toEqual([]);
    expect(next.values).toEqual([2]);
    await outbox.ack(empty);
    await outbox.ack(empty);
    expect((await outbox.peek(1)).values).toEqual([2]);
  });

  test('does not read a range for peek(0), validates limits, and freezes values', async () => {
    const { storage } = createStorage();
    const outbox = new PersistentOutbox<number>({ storage });
    await outbox.append(1);
    const range = spyOn(storage, 'range');

    const empty = await outbox.peek(0);
    expect(empty.values).toEqual([]);
    expect(Object.isFrozen(empty.values)).toBe(true);
    expect(range).not.toHaveBeenCalled();

    const batch = await outbox.peek();
    expect(Object.isFrozen(batch.values)).toBe(true);
    expect(range).toHaveBeenCalledTimes(1);
    await expect(outbox.peek(-1)).rejects.toThrow(RangeError);
    await expect(outbox.peek(0.5)).rejects.toThrow(RangeError);
    await expect(outbox.peek(Number.POSITIVE_INFINITY)).rejects.toThrow(
      RangeError,
    );
  });
});
