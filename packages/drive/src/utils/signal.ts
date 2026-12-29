import type { DriveContext } from '../context.js';

/** 将调用方的主动取消合并到本次请求的超时信号。 */
export function combined(
  context: DriveContext,
  controller: AbortController,
): AbortSignal {
  const { signal } = context.req;
  if (!signal) return controller.signal;
  return AbortSignal.any([signal, controller.signal]);
}
