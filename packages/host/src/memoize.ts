import type { Realizable } from '@momots/core';
import { realize, Singleflight } from '@momots/core';
import type { Promisable } from 'type-fest';

import type { MomoStorage } from './storage/momo';

/** 缓存记录；`at` 是上次回源时间，`until` 是失效时刻（到达即失效，null 表示永不过期），均为毫秒时间戳 */
export type MemoizeEntry<TRes> = {
  body: TRes;
  at: number;
  until: number | null;
};

export type MemoizeCooldown<TRes, TArgs extends unknown[]> = {
  /** 单位：秒；距上次回源不足这段时间时，即使 miss 也返回当前缓存 */
  duration: number;
  /** 缓存值不能满足这次参数 */
  miss: (body: TRes, ...args: TArgs) => boolean;
};

/** 可由 `memoize` 包装的异步回源函数。 */
export type AsyncHandler = (...args: never[]) => Promise<unknown>;

/** `memoize` 的回源、完整缓存键、存储与缓存策略。 */
export interface MemoizeOptions<F extends AsyncHandler> {
  /** 未命中时执行的异步回源函数。 */
  handler: F;
  /** 完整缓存键，或根据 handler 参数计算完整缓存键。 */
  key: Realizable<string, Parameters<F>>;
  /** 按计算键保存缓存记录的多键存储。 */
  storage: MomoStorage<MemoizeEntry<Awaited<ReturnType<F>>>>;
  /**
   * handler 成功后，缓存写入或删除失败时是否拒绝本次调用。
   * 不影响缓存读取、key、TTL 计算或 handler 自身错误。
   * @default false
   */
  strict?: boolean;
  /** 缓存值 miss 时提前回源，并限制回源间隔 */
  cooldown?: MemoizeCooldown<Awaited<ReturnType<F>>, Parameters<F>>;
  /**
   * 缓存 TTL，单位为秒；非正数与 NaN 不缓存，Infinity 永不过期。
   * 回调在 handler 成功后执行，`elapsed` 是 handler 耗时毫秒数。
   */
  expired?: Realizable<
    number,
    [{ body: Awaited<ReturnType<F>>; elapsed: number }]
  >;
}

/** 保留原 handler 参数，并返回其 awaited 结果的缓存函数。 */
export type Memoized<F extends AsyncHandler> = (
  ...args: Parameters<F>
) => Promise<Awaited<ReturnType<F>>>;

/**
 * 按完整计算键缓存异步 handler，并合并当前实例内同一键上重叠的回源调用。
 *
 * 每次调用都会用 handler 参数计算 `key`，所得字符串原样作为 storage key。
 * 有效缓存直接返回其 body；缓存不存在、过期，或 cooldown 判定 miss 且冷却结束时
 * 执行 handler。singleflight 在回源前会重新读取缓存，并以最新值决定是否回源。
 *
 * 正 TTL 按秒缓存；`Infinity` 永不过期；非正数与 `NaN` 会尝试删除对应缓存。
 * TTL 从 handler 完成时开始计算，缓存命中以内层 `until` 为准，异步写入耗时
 * 不会延长有效期。
 *
 * 回源失败保留 storage 现状；存在有效旧值且启用 cooldown 时，会在当前实例记录
 * 失败时间，使冷却窗口内后续 miss 返回旧值。失败冷却和 singleflight 均不跨实例
 * 共享；独立实例或外部写入共享 storage 时，缓存提交按最后完成的操作生效。
 *
 * `strict` 只控制 handler 成功后的缓存提交失败。缓存读取、key、TTL 计算与
 * handler 自身错误始终传播。非严格提交失败时仍返回 handler 结果；删除失败时
 * 旧缓存可能继续存在。
 *
 * @param options 回源函数、完整缓存键、存储、TTL、冷却与写入错误策略。
 * @returns 共享同键回源调用的异步函数。
 */
export function memoize<F extends AsyncHandler>(
  options: MemoizeOptions<F>,
): Memoized<F> {
  type TArgs = Parameters<F>;
  type TRes = Awaited<ReturnType<F>>;
  const {
    key,
    handler,
    storage,
    cooldown,
    strict = false,
    expired = 60 * 60 * 24,
  } = options;
  const invoke = handler as (...args: TArgs) => Promise<TRes>;

  /** 每个缓存键一个 flight，结束后移除 */
  const flights = new Map<string, Singleflight<TRes>>();
  /** 回源失败后的冷却起点；不写回旧缓存，避免覆盖其他实例的新值 */
  const failures = new Map<string, number>();

  const cooling = (k: string, entry: MemoizeEntry<TRes>) => {
    if (!cooldown) return false;
    const failure = failures.get(k);
    const active =
      Date.now() - Math.max(entry.at, failure ?? Number.NEGATIVE_INFINITY) <
      cooldown.duration * 1000;
    if (!active && failure !== undefined) failures.delete(k);
    return active;
  };

  const failure = (k: string) => {
    if (!cooldown) return;
    const now = Date.now();
    const duration = cooldown.duration * 1000;
    if (!(duration > 0)) {
      failures.delete(k);
      return;
    }
    if (Number.isFinite(duration)) {
      for (const [key, at] of failures) {
        if (now - at >= duration) failures.delete(key);
      }
    }
    failures.delete(k);
    failures.set(k, now);
  };

  const read = async (k: string) => {
    const stored = await storage.get(k);
    return stored && (stored.until === null || Date.now() < stored.until)
      ? stored
      : null;
  };

  const commit = async (operation: () => Promisable<void>) => {
    try {
      await operation();
    } catch (error) {
      if (strict) throw error;
    }
  };

  const refresh = async (
    k: string,
    args: TArgs,
    hasFallback: boolean,
  ): Promise<TRes> => {
    const start = Date.now();
    let body: TRes;
    try {
      body = await invoke(...args);
    } catch (error) {
      // 有旧值可回退时，回源失败进入当前实例的冷却。
      if (hasFallback) failure(k);
      throw error;
    }
    failures.delete(k);
    const now = Date.now();
    const ttl = realize(expired, { body, elapsed: now - start });
    if (ttl > 0) {
      await commit(() =>
        storage.set(k, {
          body,
          at: now,
          until: ttl === Infinity ? null : now + ttl * 1000,
        }),
      );
    } else {
      await commit(() => storage.del(k));
    }
    return body;
  };

  const run = async (k: string, args: TArgs): Promise<TRes> => {
    const entry = await read(k);
    // flight 开始前共享缓存可能已更新，必须基于最新值重新判断 miss。
    if (entry) {
      if (!cooldown) return entry.body;
      const miss = cooldown.miss(entry.body, ...args);
      const active = cooling(k, entry);
      if (!miss || active) return entry.body;
    }
    return refresh(k, args, entry !== null);
  };

  return async (...args: TArgs): Promise<TRes> => {
    const k = realize(key, ...args);
    if (cooldown) {
      const entry = await read(k);
      if (!entry) failures.delete(k);
      // 能满足这次参数，或仍在冷却：直接用缓存，不等进行中的回源
      if (entry) {
        const miss = cooldown.miss(entry.body, ...args);
        const active = cooling(k, entry);
        if (!miss || active) return entry.body;
      }
    }
    if (!flights.has(k)) {
      flights.set(
        k, // 同一个 key 只有一个 flight
        new Singleflight(() => run(k, args).finally(() => flights.delete(k))),
      );
    }
    const flight = flights.get(k);
    if (!flight) throw new Error(`Flight not found for key: ${k}`);
    return flight.call();
  };
}
