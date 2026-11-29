/** `ascend` 的递归溯源选项。 */
export type AscendOptions = {
  /**
   * 最多检查的祖先数量，默认为 99。
   *
   * 调用方应根据数据结构估算足够且合理的深度。值过小可能在命中前停止；
   * 显式传入过大的值可能超过运行时调用栈限制。
   */
  depth?: number;
};

/**
 * 从目标值的上一级开始，递归查找第一个满足谓词的祖先。
 *
 * 不检查 `target` 本身。`depth` 表示最多检查的祖先数量：`0` 不调用
 * `preimage`，`1` 只检查直接上级。默认最多检查 99 层；调用方必须根据
 * 实际数据结构估算所需深度，避免深度不足或递归层数过大。
 *
 * @param target 开始溯源的目标值。
 * @param preimage 返回当前值的直接上级；返回 nullish 时提前结束。
 * @param predicate 判断祖先是否命中的谓词。
 * @param options 递归溯源选项。
 * @returns 第一个命中的祖先；达到根或深度上限时返回 `undefined`。
 * @throws {RangeError} `depth` 不是非负安全整数时抛出。
 * @example
 * const parents = new Map<string, string>([
 *   ['leaf', 'branch'],
 *   ['branch', 'root'],
 * ]);
 *
 * ascend(
 *   'leaf',
 *   (node) => parents.get(node),
 *   (node) => node === 'root',
 *   { depth: 2 },
 * ); // 'root'
 */
export function ascend<T>(
  target: T,
  preimage: (value: T) => T | null | undefined,
  predicate: (value: T) => boolean,
  { depth = 99 }: AscendOptions = {},
): T | undefined {
  if (Number.isSafeInteger(depth) && depth >= 0) {
    if (depth > 0) {
      const parent = preimage(target);
      if (parent !== null && parent !== undefined) {
        if (predicate(parent)) return parent;
        return ascend(parent, preimage, predicate, { depth: depth - 1 });
      }
    }
    return undefined;
  }
  throw new RangeError('Ascend depth must be a non-negative safe integer');
}
