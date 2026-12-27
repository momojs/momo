import { isSafeInteger } from '@momots/core';
import { isString } from 'remeda';
import type { Promisable } from 'type-fest';

import type { SequenceStorage } from '../storage/sequence.js';

interface RecordValue<T> {
  readonly id: string;
  readonly value: T;
}

declare const outboxBatch: unique symbol;

/** {@link PersistentOutbox} 签发的不透明批次回执。 */
export interface OutboxBatch<T> {
  /** 回执仅由 {@link PersistentOutbox} 签发。 */
  readonly [outboxBatch]: never;
  /** 批次中的值保持先进先出顺序。 */
  readonly values: readonly T[];
}

/** 持久化发件箱的构造选项。 */
export interface PersistentOutboxOptions<T> {
  /** storage 是记录、追加顺序与 ID 的唯一持久化来源。 */
  storage: SequenceStorage<string>;
  /**
   * 无效记录策略，默认值为 `true`。
   * `true` 拒绝包含无效记录的读取；`false` 删除本页无效记录并返回其余值。
   * 无效记录占用 `limit`，存储错误始终向调用方传播。
   */
  strict?: boolean;
  /** storage 原文解码器，默认值为 `JSON.parse`；抛错表示记录无效。 */
  parse?: (raw: string) => T;
  /** storage 原文编码器，默认值为 `JSON.stringify`。 */
  stringify?: (value: T) => string | undefined;
}

/**
 * 以 {@link SequenceStorage} 为唯一事实来源的至少一次投递发件箱。
 *
 * storage scope 专属于使用同一套编解码协议的 Outbox，并提供稳定、永不复用的
 * 不透明 ID。本类不迁移与当前 `parse` 不兼容的历史格式。
 * 实例操作按调用顺序串行，构造阶段不访问 storage。
 * `append` 的返回值是当前编解码协议的规范化快照。
 *
 * `peek` 的回执精确关联本批记录 ID，`ack` 仅确认这些记录。
 * 重复确认、乱序确认和清空后的旧确认均不影响后来追加的记录。
 * 多个实例不认领记录，同一个值可能被重复投递。
 *
 * storage 与编解码函数不得重入等待同一 Outbox。
 *
 * @example
 * const outbox = new PersistentOutbox<Event>({ storage });
 * await outbox.append(event);
 * const batch = await outbox.peek(20);
 * await send(batch.values);
 * await outbox.ack(batch);
 */
export class PersistentOutbox<T> {
  /** 无效记录策略。 */
  private readonly strict: boolean;

  /** 记录、追加顺序与 ID 的唯一持久化来源。 */
  private readonly storage: SequenceStorage<string>;

  /** 当前实例签发的批次状态；`null` 表示已确认。 */
  private readonly receipts = new WeakMap<
    OutboxBatch<T>,
    readonly string[] | null
  >();

  /** storage 原文解码器。 */
  private readonly parse: (raw: string) => T;

  /** storage 原文编码器。 */
  private readonly stringify: (value: T) => string | undefined;

  /** 实例操作的串行化状态。 */
  private pending: Promise<void> = Promise.resolve();

  /**
   * PersistentOutbox 实例在构造阶段不访问 storage。
   * @param options 固定的 storage、编解码协议与无效记录策略。
   * @returns 一个新的持久化发件箱实例。
   */
  constructor({
    storage,
    strict = true,
    parse = JSON.parse,
    stringify = JSON.stringify,
  }: PersistentOutboxOptions<T>) {
    this.strict = strict;
    this.storage = storage;
    this.stringify = stringify;
    this.parse = parse;
  }

  /**
   * 当前记录数量来自 storage，且不触发记录值读取或解析。
   * @returns 当前记录数的 Promise。
   * @example await outbox.size();
   */
  size(): Promise<number> {
    return this.enqueue(() => this.storage.size());
  }

  /**
   * 新记录位于序列末尾，且符合当前编解码协议。
   * @param value 新记录的值。
   * @returns 当前编解码协议规范化值的 Promise。
   * @throws 编码、解码或 storage 错误会拒绝返回的 Promise。
   * @example await outbox.append({ type: 'view' });
   */
  async append(value: T): Promise<T> {
    const raw = this.stringify(value);
    if (!isString(raw)) {
      throw new TypeError('PersistentOutbox stringify must return a string');
    }
    const snapshot = this.parse(raw);

    return this.enqueue(async () => {
      await this.storage.append(raw);
      return snapshot;
    });
  }

  /**
   * 批次对应最早至多 `limit` 条原始记录及其确认回执。
   * @param limit 原始记录数量上限；默认全部当前记录。
   * @returns 当前实例签发的冻结批次的 Promise；非严格批次可能少于 `limit`。
   * @example const batch = await outbox.peek(20);
   */
  async peek(limit?: number): Promise<OutboxBatch<T>> {
    if (limit !== undefined && !isSafeInteger(limit, { min: 0 })) {
      throw new RangeError(
        'PersistentOutbox limit must be a non-negative safe integer',
      );
    }

    return this.enqueue(async () => {
      const records = await this.readRecords(limit);
      const batch = Object.freeze({
        values: Object.freeze(records.map(({ value }) => value)),
      }) as OutboxBatch<T>;
      this.receipts.set(batch, Object.freeze(records.map(({ id }) => id)));
      return batch;
    });
  }

  /**
   * 批次确认具有幂等性，且只影响回执关联的记录。
   * @param batch 当前实例签发的批次回执。
   * @returns 批次确认状态的 Promise。
   * @throws 外部回执或 storage 错误会拒绝返回的 Promise。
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
   * 当前全部记录被删除，历史 ID 保持不可复用。
   * @returns storage 清空状态的 Promise。
   * @example await outbox.clear();
   */
  clear(): Promise<void> {
    return this.enqueue(() => this.storage.clear());
  }

  private enqueue<R>(operation: () => Promisable<R>): Promise<R> {
    const result = this.pending.then(operation);
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async readRecords(
    limit?: number,
  ): Promise<readonly RecordValue<T>[]> {
    if (limit === 0) return [];

    const records: RecordValue<T>[] = [];

    for (const { id, value: raw } of await this.storage.range({ limit })) {
      try {
        records.push({ id, value: this.parse(raw) });
      } catch (error) {
        if (this.strict) throw error;
        await this.storage.del(id);
      }
    }

    return records;
  }

  private async remove(ids: readonly string[]): Promise<void> {
    for (const id of new Set(ids)) await this.storage.del(id);
  }
}
