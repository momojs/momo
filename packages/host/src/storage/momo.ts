import type { Promisable } from 'type-fest';

/** {@link MomoStorage.entries} 返回的只读键值条目。 */
export type MomoStorageEntry<T> = readonly [key: string, value: T];

/**
 * 已完成作用域隔离、可同步或异步访问的可枚举键值存储。
 *
 * 每个实例代表一个独立逻辑键空间。单键写入和删除不承诺跨键事务，
 * `entries` 返回调用时已经物化的快照，且不保证条目顺序。
 *
 * @typeParam T 存储值的类型。
 * @example
 * const values = new Map<string, number>();
 * const storage: MomoStorage<number> = {
 *   entries: () => [...values.entries()],
 *   get: (key) => values.get(key) ?? null,
 *   set: (key, value) => void values.set(key, value),
 *   del: (key) => void values.delete(key),
 * };
 */
export interface MomoStorage<T> {
  /**
   * 读取当前作用域内的全部键值条目。
   * @returns 已物化的只读快照或对应 Promise；顺序无保证，同一快照内的键唯一。
   */
  entries(): Promisable<readonly MomoStorageEntry<T>[]>;

  /**
   * 读取单个键。
   * @param key 当前作用域内的逻辑键。
   * @returns 对应的值、键不存在时的 `null`，或对应 Promise。
   */
  get(key: string): Promisable<T | null>;

  /**
   * 写入单个键。
   * @param key 当前作用域内的逻辑键。
   * @param value 要写入的值。
   * @returns 写入完成后的值或 Promise。
   */
  set(key: string, value: T): Promisable<void>;

  /**
   * 删除单个键；键不存在时也应成功。
   * @param key 当前作用域内的逻辑键。
   * @returns 删除完成后的值或 Promise。
   */
  del(key: string): Promisable<void>;
}
