import type { Realizable } from '@momots/core';
import { cardinality, realize } from '@momots/core';
import type { ReadonlyDeep } from 'type-fest';

import { StoragefyModel } from './model.js';
import { isQuotaExceededError } from './shared.js';
import { dispatch } from './subscriber.js';

const namespace = 'Storagefy' as const;

const store = {
  ns: namespace,
  keys: (storage: Storage) => {
    const { length } = storage;
    const prefix = `${store.ns}:`;
    const array = Array.from({ length }, (_, index) => storage.key(index));
    return array.filter(
      (key): key is string => key?.startsWith(prefix) ?? false,
    );
  },
  usage: (storage: Storage) => {
    const total = store.keys(storage).reduce((acc, key) => {
      const value = storage.getItem(key) ?? '';
      return acc + cardinality(value);
    }, 0);
    return total / 1024; // KB
  },
  clear: (storage: Storage) => {
    const entries = store.keys(storage).map((key) => ({
      key,
      oldValue: storage.getItem(key),
    }));
    const removed: typeof entries = [];
    try {
      for (const entry of entries) {
        storage.removeItem(entry.key);
        removed.push(entry);
      }
    } finally {
      for (const { key, oldValue } of removed) {
        dispatch(key, null, oldValue, storage);
      }
    }
  },
};

export class Storagefy<T> extends StoragefyModel<T> {
  static readonly namespace: typeof namespace = namespace;

  static keys(storage: Storage = StoragefyModel.resolve()) {
    return store.keys(storage);
  }

  static usage(storage: Storage = StoragefyModel.resolve()) {
    return store.usage(storage);
  }

  /**
   * 删除当前命名空间的全部物理记录。
   *
   * 多条记录组成的批量操作不原子；失败前已经成功删除的记录不会恢复，
   * 并会在退出前派发对应通知。成功时会在全部删除完成后统一通知。
   *
   * @param storage 要清理的底层存储。
   * @example Storagefy.clear(localStorage);
   */
  static clear(storage: Storage = StoragefyModel.resolve()) {
    store.clear(storage);
  }

  constructor(key: string, storage?: Realizable<Storage>) {
    super(key, storage, Storagefy.namespace);
  }

  /**
   * 写入值，或根据已解码的当前值进行函数式更新。
   * 同键跨 realm 的并发 writer 不受协调；每次提交都是完整记录，但基于旧值的
   * 更新仍可能覆盖另一个 writer 的较新结果。
   *
   * @param arg 新值，或接收深度只读当前值的更新函数。
   * @param expires 过期时间，单位为秒；`undefined` 保留，`null` / `0` 清除。
   */
  public set(
    arg: Realizable<T, [ReadonlyDeep<T> | null]>,
    expires?: number | null,
  ) {
    const previous = this.read();
    const old: ReadonlyDeep<T> | null =
      previous === null || Date.now() > this.expiry(previous.record)
        ? null
        : (previous.record.value as ReadonlyDeep<T>);
    const next = realize(arg, old);

    try {
      this.commit(next, expires, previous);
    } catch (error) {
      if (isQuotaExceededError(error)) {
        console.error(`Storage quota exceeded for key "${this.key}"`);
      } else {
        console.error(`Failed to set storage key "${this.key}":`, error);
      }
      throw error;
    }
  }

  /**
   * 更新现有值的过期时间，不改变存储值。
   *
   * 键不存在、已过期或内容无法解析时不写入新条目。
   *
   * @param arg 过期秒数，或接收深度只读当前值并返回过期秒数的函数。
   */
  public expire(arg: Realizable<number, [ReadonlyDeep<T> | null]>) {
    const raw = this.raw;
    if (raw === null) return;
    let previous;
    try {
      previous = this.restore(raw);
    } catch {
      return;
    }
    if (previous === null || Date.now() > this.expiry(previous.record)) {
      return;
    }
    const { value } = previous.record;
    this.commit(value, realize(arg, value as ReadonlyDeep<T>), previous);
  }

  public prune() {
    const raw = this.raw;
    if (raw === null) return;
    try {
      const entry = this.restore(raw);
      if (entry && Date.now() <= this.expiry(entry.record)) {
        return;
      }
    } catch {
      // 损坏的 canonical record 也应被清理。
    }
    this.remove(raw);
  }

  /**
   * 读取尚未过期的 JSON 值。
   *
   * 对象和数组会递归冻结；相同存储原文返回同一个不可变缓存引用。
   *
   * @returns 解码后的不可变值；键不存在或已过期时返回 `null`。
   * @example new Storagefy<{ count: number }>('state').get();
   */
  public get(): ReadonlyDeep<T> | null {
    const entry = this.read();
    if (entry === null || Date.now() > this.expiry(entry.record)) {
      return null;
    }
    return entry.record.value as ReadonlyDeep<T>;
  }
}
