import type { Realizable } from '@momots/core';
import { realize } from '@momots/core';
import { optional } from '@momots/core/cast/optional';
import { isDefined } from 'remeda';

import { memory } from './memory';
import type { StorageRecord } from './shared';
import { make, pack, unpack } from './shared';
import { dispatch, subscribe } from './subscriber';

type StorageEntry<T> = Readonly<{
  raw: string;
  record: StorageRecord<T>;
}>;

/**
 * `Storagefy` / `StoragefyCodec` 共享的单记录基础设施。
 *
 * 每个逻辑键只对应一个物理键；值、TTL 与更新时间一起编码进同一条记录。
 * 子类负责业务值的解码与更新，Model 只负责记录读写、过期判断和订阅。
 *
 * @example
 * ```ts
 * class Cell extends StoragefyModel<number> {
 *   get() { return this.read()?.record.value ?? null; }
 * }
 * ```
 */
export abstract class StoragefyModel<T> {
  static resolve = (storage?: Realizable<Storage>): Storage => {
    if (storage) return realize(storage);
    return globalThis.localStorage ?? memory;
  };

  /** 当前物理记录的缓存；相同原文复用同一份已冻结记录。 */
  private entry: StorageEntry<T> | undefined;

  /** 延迟解析并固定在实例生命周期内的底层 Storage。 */
  private cache?: Storage;

  /** 底层 Storage 或其 resolver。 */
  private readonly target: Realizable<Storage> | undefined;

  /** 带命名空间的唯一物理键。 */
  readonly key: string;

  /**
   * @param key 不含命名空间的逻辑键。
   * @param storage 底层 `Storage` 或其 resolver；缺省时回退 localStorage / 内存。
   * @param namespace 物理键前缀，默认 `Storagefy`。
   */
  constructor(
    key: string,
    storage?: Realizable<Storage>,
    namespace = 'Storagefy',
  ) {
    this.key = `${namespace}:${key}`;
    this.target = storage;
  }

  /** 当前实例固定使用的底层 Storage。 */
  get storage(): Storage {
    if (isDefined(this.cache)) return this.cache;
    const storage = StoragefyModel.resolve(this.target);
    this.cache = storage;
    return storage;
  }

  /** 读取当前物理原文，不解析记录。 */
  protected get raw(): string | null {
    return this.storage.getItem(this.key);
  }

  /** 解析一次已经读取的物理原文，并复用相同原文的缓存。 */
  protected restore(raw: string | null): StorageEntry<T> | null {
    if (raw === null) {
      this.entry = undefined;
      return null;
    }
    if (this.entry?.raw === raw) return this.entry;

    const entry = Object.freeze({ raw, record: unpack<T>(raw) });
    this.entry = entry;
    return entry;
  }

  /**
   * 读取并解析当前完整记录。
   *
   * 同一存储原文复用缓存，外部写入改变原文后重新解析。
   */
  protected read(): StorageEntry<T> | null {
    return this.restore(this.raw);
  }

  /**
   * 基于同一次旧记录读取提交新的完整记录。
   *
   * `undefined` 保留旧 TTL，`null` / `0` 清除，正有限数覆盖。
   * 写入成功后先更新缓存，再派发与真实物理原文一致的事件。
   */
  protected commit(
    value: T,
    expires: number | null | undefined,
    previous: StorageEntry<T> | null,
  ): StorageEntry<T> {
    const record = make({
      value,
      ...optional({
        ttl: expires,
        prev: previous?.record,
      }),
    });
    const raw = pack(record);
    const current = Object.freeze({ raw, record: unpack<T>(raw) });

    this.storage.setItem(this.key, raw);
    this.entry = current;
    this.dispatch(raw, previous?.raw ?? null);
    return current;
  }

  /** 根据记录计算绝对失效时刻；`null` TTL 表示永不过期。 */
  protected expiry({ ttl, utime }: StorageRecord<T>): number {
    return ttl === null ? Number.POSITIVE_INFINITY : ttl * 1000 + utime;
  }

  /** 当前记录的绝对失效时刻；记录不存在或永不过期时为 Infinity。 */
  get expired(): number {
    const entry = this.read();
    return entry === null
      ? Number.POSITIVE_INFINITY
      : this.expiry(entry.record);
  }

  /** 当前记录是否已经过期。 */
  get isExpired(): boolean {
    return Date.now() > this.expired;
  }

  /** 派发与当前物理键对应的 StorageEvent 和实例内订阅通知。 */
  protected dispatch = (
    newValue: string | null = null,
    oldValue: string | null = null,
    type: StorageEvent['type'] = 'storage',
  ): void => {
    dispatch(this.key, newValue, oldValue, this.storage, type);
  };

  /** 订阅唯一物理键的同实例与跨文档变化。 */
  subscribe(listener: () => void): () => void {
    return subscribe(this.key, this.storage, listener);
  }

  /** 删除一次已经读取的物理原文，并在成功后更新缓存和派发通知。 */
  protected remove(raw: string | null): void {
    this.storage.removeItem(this.key);
    this.entry = undefined;
    if (raw !== null) this.dispatch(null, raw);
  }

  /** 删除唯一物理记录；损坏的记录也可以直接删除。 */
  del(): void {
    this.remove(this.raw);
  }
}
