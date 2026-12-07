import type { Promisable } from 'type-fest';

/**
 * 已完成作用域隔离、可同步或异步访问的可枚举键值存储。
 *
 * 每个实例代表一个独立逻辑键空间。单键写入和删除不承诺跨键事务，
 * `keys` 返回已经物化的键快照；调用后的并发写入不必反映在该快照中。
 *
 * @typeParam T 存储值的类型。
 * @example
 * const values = new Map<string, number>();
 * const storage: MomoStorage<number> = {
 *   keys: (prefix = '') => [...values.keys()].filter((key) => key.startsWith(prefix)),
 *   get: (key) => values.get(key) ?? null,
 *   set: (key, value) => void values.set(key, value),
 *   del: (key) => void values.delete(key),
 * };
 */
export interface MomoStorage<T> {
  /**
   * 读取当前作用域内以字面量 `prefix` 开头的逻辑键。
   * @param prefix 可选的字面量前缀；省略或空字符串表示全部逻辑键。
   * @returns 保留完整前缀的只读快照或对应 Promise；键唯一且顺序无保证。
   */
  keys(prefix?: string): Promisable<readonly string[]>;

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
