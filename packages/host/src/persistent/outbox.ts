import { isSafeInteger } from '@momots/core';
import { nanoid } from 'nanoid';
import { isString } from 'remeda';
import type { Promisable } from 'type-fest';

import type { MomoStorage } from '../storage/momo';

interface Entry {
  readonly id: string;
  readonly raw: string;
  readonly order: bigint;
}

declare const outboxBatch: unique symbol;

const record = {
  parse(id: string, raw: string): Entry | undefined {
    const separator = id.indexOf(':');
    if (separator < 1 || separator === id.length - 1) return undefined;
    const order = id.slice(0, separator);
    if (!/^\d+$/.test(order)) return undefined;
    return { id, raw, order: BigInt(order) };
  },
  compare(a: Entry, b: Entry): number {
    if (a.order < b.order) return -1;
    if (a.order > b.order) return 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  },
  next(previous: bigint): bigint {
    const now = BigInt(Date.now());
    return now > previous ? now : previous + 1n;
  },
  id(order: bigint): string {
    return `${order}:${nanoid()}`;
  },
};

/** {@link PersistentOutbox.peek} 返回的不透明确认回执。 */
export interface OutboxBatch<T> {
  /** 阻止调用方自行构造确认回执。 */
  readonly [outboxBatch]: never;
  /** 本批按先进先出顺序捕获的值。 */
  readonly values: readonly T[];
}

/** 持久化发件箱的构造选项。 */
export interface PersistentOutboxOptions<T> {
  /** 已经完成作用域隔离的固定存储实例。 */
  storage: MomoStorage<string>;
  /**
   * 恢复记录未能通过 `parse` 时是否拒绝初始化。默认 `true`。
   * `false` 会删除无效记录并继续恢复；存储读写错误始终传播。
   */
  strict?: boolean;
  /** 读取已存储的值。默认 `JSON.parse`。抛错即拒绝无效数据。 */
  parse?: (raw: string) => T;
  /** 将值序列化后写入 storage。默认 `JSON.stringify`。 */
  stringify?: (value: T) => string | undefined;
}

/**
 * 由逐记录 {@link MomoStorage} 支撑的持久化发件箱，投递语义为至少一次。
 *
 * 构造不会访问存储；首次操作会恢复当前记录快照。恢复失败会拒绝当前操作，
 * 下一操作重新恢复；成功后复用本地快照。所有读取和修改都按调用顺序执行。
 * 追加时先编码再解码，因此返回值与之后恢复得到的是同一份规范化快照。
 * `peek` 把记录 ID 收进不透明回执，`ack` 只删除这些记录；重复确认或乱序
 * 确认都是安全的。
 *
 * 多个实例可以追加而不会整队互相覆盖。它们不认领记录，也不同步实时视图，
 * 因此可能投递同一个值，且恢复顺序可能与跨实例追加时间不同。
 * storage 与编解码函数不应回调并等待同一个 Outbox，否则会形成操作队列循环等待。
 *
 * @example
 * const outbox = new PersistentOutbox<Event>({ storage });
 * await outbox.append(event);
 * const batch = await outbox.peek(20);
 * await send(batch.values);
 * await outbox.ack(batch);
 */
export class PersistentOutbox<T> {
  /** 为 true 时，无效恢复记录会中断初始化。 */
  private readonly strict: boolean;

  /** 已经完成作用域隔离的固定存储实例。 */
  private readonly storage: MomoStorage<string>;

  /** 本实例签发的批次；`null` 表示已经确认。 */
  private readonly receipts = new WeakMap<
    OutboxBatch<T>,
    readonly string[] | null
  >();

  /** 把存储原文解码为值。抛错即拒绝该记录。 */
  private readonly parse: (raw: string) => T;

  /** 把值编码为存储原文。 */
  private readonly stringify: (value: T) => string | undefined;

  /** 首次操作创建的恢复任务；失败后清空，以便下一操作重试。 */
  private initialized?: Promise<void>;

  /** 所有操作共用的调用顺序队列。 */
  private pending: Promise<void> = Promise.resolve();

  /** 本实例的记录顺序水位。 */
  private order = 0n;

  /** 本实例可见的已提交记录，按 `(order, id)` 升序。 */
  private entries: Entry[] = [];

  /**
   * 创建尚未访问存储的发件箱。
   * @param options 已完成作用域隔离的 storage、序列化函数和恢复策略。
   * @returns 新的发件箱实例。
   */
  constructor({
    storage,
    strict = true,
    stringify = JSON.stringify,
    parse = JSON.parse,
  }: PersistentOutboxOptions<T>) {
    this.strict = strict;
    this.storage = storage;
    this.stringify = stringify;
    this.parse = parse;
  }

  /**
   * 读取本实例当前可见的已提交记录数。
   * @returns 按调用顺序求值的记录数。
   * @example await outbox.size();
   */
  size(): Promise<number> {
    return this.enqueue(() => this.entries.length);
  }

  /**
   * 编码、持久化并追加一个规范化值。
   * @param value 要序列化并追加的值。
   * @returns storage 接纳记录后得到的规范化解码快照。
   * @throws 编码、解码或写入 storage 失败时拒绝。
   * @example await outbox.append({ type: 'view' });
   */
  async append(value: T): Promise<T> {
    const raw = this.stringify(value);
    if (!isString(raw)) {
      throw new TypeError('PersistentOutbox stringify must return a string');
    }
    const snapshot = this.parse(raw);

    return this.enqueue(async () => {
      const order = record.next(this.order);
      const id = record.id(order);
      await this.storage.set(id, raw);
      this.order = order;
      this.entries.push({ id, raw, order });
      return snapshot;
    });
  }

  /**
   * 捕获至多 `limit` 条可见记录及其确认回执。
   * @param limit 值的数量上限；默认全部可见记录。
   * @returns 属于本实例的批次，值数组按先进先出冻结。
   * @example const batch = await outbox.peek(20);
   */
  async peek(limit?: number): Promise<OutboxBatch<T>> {
    if (limit !== undefined && !isSafeInteger(limit, { min: 0 })) {
      throw new RangeError(
        'PersistentOutbox limit must be a non-negative safe integer',
      );
    }

    return this.enqueue(() => {
      const selected = this.entries.slice(0, limit ?? this.entries.length);
      const batch = Object.freeze({
        values: Object.freeze(selected.map(({ raw }) => this.parse(raw))),
      }) as OutboxBatch<T>;
      this.receipts.set(batch, Object.freeze(selected.map(({ id }) => id)));
      return batch;
    });
  }

  /**
   * 幂等删除先前某次 `peek` 精确捕获的记录。
   * @param batch 由本发件箱实例创建的批次回执。
   * @returns 全部记录删除并提交本地状态后兑现的 Promise。
   * @throws 回执属于另一个发件箱，或 storage 删除失败时拒绝。
   * @example await outbox.ack(batch);
   */
  ack(batch: OutboxBatch<T>): Promise<void> {
    return this.enqueue(async () => {
      const ids = this.receipts.get(batch);
      if (ids === undefined) {
        throw new TypeError('PersistentOutbox batch belongs to another outbox');
      }
      if (ids === null) return;

      await this.remove(ids);
      this.receipts.set(batch, null);
    });
  }

  /**
   * 删除本实例当前可见的全部记录。
   *
   * 只存在于另一个存活实例中的记录保持不动。
   * @returns 全部可见记录删除并提交本地状态后兑现的 Promise。
   * @example await outbox.clear();
   */
  clear(): Promise<void> {
    return this.enqueue(() => {
      return this.remove(this.entries.map(({ id }) => id));
    });
  }

  private enqueue<R>(operation: () => Promisable<R>): Promise<R> {
    const result = this.pending.then(() => this.initialize()).then(operation);
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private initialize(): Promise<void> {
    this.initialized ??= this.restore().catch((error) => {
      this.initialized = undefined;
      throw error;
    });
    return this.initialized;
  }

  private async remove(ids: readonly string[]): Promise<void> {
    const removed = new Set(ids);
    for (const id of removed) await this.storage.del(id);
    this.entries = this.entries.filter(({ id }) => !removed.has(id));
  }

  private async restore(): Promise<void> {
    const entries: Entry[] = [];
    const invalid: string[] = [];

    for (const [id, raw] of await this.storage.entries()) {
      const entry = record.parse(id, raw);
      if (!entry) continue;
      try {
        this.parse(raw);
        entries.push(entry);
      } catch (error) {
        if (this.strict) throw error;
        invalid.push(id);
      }
    }

    for (const id of invalid) await this.storage.del(id);
    entries.sort(record.compare);
    this.entries = entries;
    this.order = entries.at(-1)?.order ?? 0n;
  }
}
