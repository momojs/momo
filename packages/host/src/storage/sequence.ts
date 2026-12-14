import type { Promisable } from 'type-fest';

/** {@link SequenceStorage.range} 返回的持久序列条目。 */
export interface SequenceStorageEntry<T> {
  /** storage 分配的稳定、不透明且在当前作用域生命周期内永不复用的 ID。 */
  readonly id: string;
  /** 已持久化的值。 */
  readonly value: T;
}

/** {@link SequenceStorage.range} 的有序读取范围。 */
export interface SequenceStorageRange {
  /**
   * 从该 ID 的序列位置之后开始读取，不包含该 ID。
   * 即使对应记录已经删除，该 ID 仍须可以表示原位置。
   */
  readonly after?: string;
  /**
   * 最大返回数量，须为非负安全整数；结果不得超过该值，`0` 返回空数组；
   * 省略表示读取 `after` 之后的全部记录。
   */
  readonly limit?: number | undefined;
}

/**
 * 已完成作用域隔离、可同步或异步访问的持久有序序列。
 *
 * storage 自己分配唯一 ID 并维护追加顺序。ID 在当前作用域生命周期内永不复用，
 * 删除或清空记录也不得重置其分配状态。每次 `range` 都按成功追加的顺序返回
 * 已经物化的快照，条目的序列位置严格递增；不同调用之间不承诺共享同一事务快照。
 *
 * @typeParam T 序列值的类型。
 * @example
 * const id = await storage.append('event');
 * const [entry] = await storage.range({ limit: 1 });
 * await storage.del(id);
 */
export interface SequenceStorage<T> {
  /**
   * 分配下一个 ID 并持久化值。
   *
   * 成功返回时 ID 与值都必须可见；失败可以消耗内部顺序，但不能暴露半条记录。
   * @param value 要追加的值。
   * @returns 本条记录稳定且永不复用的 ID，或对应 Promise。
   */
  append(value: T): Promisable<string>;

  /**
   * 按追加顺序读取记录。
   *
   * 返回 `after` 之后当前仍存在的最早记录，数量为 `limit` 与可用记录数中的
   * 较小值。`limit > 0` 时，仅当游标之后没有记录才可返回空数组。
   *
   * 返回的 ID 必须唯一，`after` 是 exclusive 游标，`limit` 是硬上限；
   * 非空结果的最后一个 ID 必须严格位于 `after` 之后。
   * @param options 可选的 exclusive 起点与数量上限。
   * @returns 已物化的有序条目快照或对应 Promise。
   */
  range(
    options?: SequenceStorageRange,
  ): Promisable<readonly SequenceStorageEntry<T>[]>;

  /**
   * 删除一条记录；ID 不存在时也应成功。
   * @param id 由当前 storage 分配的记录 ID。
   * @returns 删除完成后的值或 Promise。
   */
  del(id: string): Promisable<void>;

  /**
   * 读取当前记录数量。
   * @returns 当前记录数（非负安全整数）或对应 Promise。
   */
  size(): Promisable<number>;

  /**
   * 删除当前全部记录，但保留 ID 分配状态且不得复用历史 ID。
   * @returns 清空完成后的值或 Promise。
   */
  clear(): Promisable<void>;
}
