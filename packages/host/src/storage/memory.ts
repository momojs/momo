import { singleton } from '@momots/core';

export class MemoryStorage implements Storage {
  public readonly store = new Map<string, string>();

  getItem(key: string) {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.store.set(key, value);
  }

  removeItem(key: string) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }

  key(index: number) {
    if (index < 0) return null;
    if (index >= this.store.size) return null;
    const keys = this.store.keys();
    let i = 0;
    for (const key of keys) {
      if (i++ === index) return key;
    }
    return null;
  }

  get length() {
    return this.store.size;
  }
}

export const memory = singleton(
  Symbol.for('@momots/host/memory'),
  () => new MemoryStorage(), //
);

/**
 * Check whether a value is an instance of this module's MemoryStorage.
 * @param val - Value to check.
 * @returns True for instances of MemoryStorage.
 * @example isMemoryStorage(new MemoryStorage()) // true
 */
export const isMemoryStorage = (val: unknown): val is MemoryStorage => {
  return val instanceof MemoryStorage;
};
