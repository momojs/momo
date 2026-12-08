import { isDefined } from 'remeda';

/** Drive 在宿主未提供取消原因时使用的回退错误。 */
export class DriveAbortError extends Error {
  override readonly name = 'DriveAbortError';

  constructor(message = 'The operation was aborted', options?: ErrorOptions) {
    super(message, options);
  }
}

/**
 * 按指定行为返回或抛出取消原因；宿主未提供原因时创建 Drive 回退错误。
 *
 * @param signal 待检查的 AbortSignal。
 * @param behavior `return` 返回原因，`throw` 在已取消时抛出原因。
 * @returns `return` 模式下返回取消原因；Signal 未取消时返回 undefined。
 * @example
 * const reason = aborted(signal);
 * aborted(signal, 'throw');
 */
export function aborted(
  signal: AbortSignal | null | undefined,
  behavior: 'throw',
): void;
export function aborted(
  signal?: AbortSignal | null,
  behavior?: 'return',
): unknown;
export function aborted(
  signal?: AbortSignal | null,
  behavior: 'throw' | 'return' = 'return',
): unknown {
  if (signal?.aborted) {
    const { reason } = signal;
    const cause = isDefined(reason) ? reason : new DriveAbortError();
    if (behavior === 'throw') throw cause;
    return cause;
  }
}
