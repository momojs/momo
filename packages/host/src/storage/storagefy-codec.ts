import type { Realizable } from '@momots/core';
import { realize } from '@momots/core';
import type { Promisable } from 'type-fest';

import { StoragefyModel } from './model.js';
import { isQuotaExceededError } from './shared.js';

/**
 * 使用可同步或异步编解码器读写同步 `Storage`。
 *
 * @example
 * ```ts
 * const cell = new StoragefyCodec<number>('count', {
 *   encode: async (value) => JSON.stringify(value),
 *   decode: async (value) => JSON.parse(value) as number,
 * });
 * await cell.set(1, 60);
 * await cell.get();
 * ```
 */
export class StoragefyCodec<T> extends StoragefyModel<string> {
  private decode: (value: string) => Promisable<T> = JSON.parse;

  private encode: (value: T) => Promisable<string> = JSON.stringify;

  /** 同一实例的写入与删除按调用顺序执行。 */
  private mutations: Promise<void> = Promise.resolve();

  /**
   * @param key 不含命名空间的键。
   * @param params.storage 底层 `Storage` 或其 resolver。
   * @param params.encode 写入前的编码函数，默认 `JSON.stringify`。
   * @param params.decode 读取后的解码函数，默认 `JSON.parse`。
   */
  constructor(
    key: string,
    params: {
      storage?: Realizable<Storage>;
      encode?: (value: T) => Promisable<string>;
      decode?: (value: string) => Promisable<T>;
    } = {},
  ) {
    super(key, params.storage);
    if (params.encode) this.encode = params.encode;
    if (params.decode) this.decode = params.decode;
  }

  /**
   * 读取并解码尚未过期的值。
   *
   * @returns 解码后的值；键不存在或已过期时返回 `null`。
   */
  public async get(): Promise<T | null> {
    const entry = this.read();
    if (entry === null || Date.now() > this.expiry(entry.record)) {
      return null;
    }
    const { value } = entry.record;
    if (typeof value !== 'string') {
      throw new TypeError('StoragefyCodec value must be encoded as a string');
    }
    return this.decode(value);
  }

  /**
   * 写入值，或根据已解码的当前值进行函数式更新。
   * 同一实例按调用顺序串行；跨实例或跨 realm 的 writer 不受协调。每次提交
   * 都是完整记录，但基于旧值的更新仍可能覆盖另一个 writer 的较新结果。
   *
   * @param arg 新值，或接收当前值的更新函数。
   * @param expires 过期时间，单位为秒；`undefined` 保留，`null` / `0` 清除。
   * @returns 写入完成后解决的 Promise。
   */
  public set(
    arg: Realizable<T, [T | null]>,
    expires?: number | null,
  ): Promise<void> {
    return this.mutate(() => this.write(arg, expires));
  }

  /**
   * 按调用顺序删除唯一物理记录。
   *
   * @returns 先前 mutation 完成并删除记录后解决的 Promise。
   * @example await cell.del();
   */
  override del(): Promise<void> {
    return this.mutate(() => super.del());
  }

  private mutate(operation: () => Promisable<void>): Promise<void> {
    const result = this.mutations.then(operation);
    this.mutations = result.catch(() => undefined);
    return result;
  }

  private async write(
    arg: Realizable<T, [T | null]>,
    expires?: number | null,
  ): Promise<void> {
    const previous = this.read();
    let old: T | null = null;
    if (previous !== null && Date.now() <= this.expiry(previous.record)) {
      const { value: encoded } = previous.record;
      if (typeof encoded !== 'string') {
        throw new TypeError('StoragefyCodec value must be encoded as a string');
      }
      old = await this.decode(encoded);
    }
    const value = await this.encode(realize(arg, old));
    if (typeof value !== 'string') {
      throw new TypeError('StoragefyCodec value must be encoded as a string');
    }

    try {
      this.commit(value, expires, previous);
    } catch (error) {
      if (isQuotaExceededError(error)) {
        console.error(`Storage quota exceeded for key "${this.key}"`);
      } else {
        console.error(`Failed to set storage key "${this.key}":`, error);
      }
      throw error;
    }
  }
}
