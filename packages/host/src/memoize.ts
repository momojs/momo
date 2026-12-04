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

type MemoizeCommonOptions<TRes, TArgs extends unknown[]> = {
  /** 按计算键保存缓存记录的多键存储。 */
  storage: MomoStorage<MemoizeEntry<TRes>>;
  /**
   * handler 成功后，缓存写入或删除失败时是否拒绝本次调用。
   * 不影响缓存读取、key、TTL 计算或 handler 自身错误。
   * @default false
   */
  strict?: boolean;
  /** 缓存值 miss 时提前回源，并限制回源间隔 */
  cooldown?: MemoizeCooldown<TRes, TArgs>;
  /**
   * 缓存 TTL，单位为秒；非正数与 NaN 不缓存，Infinity 永不过期。
   * 回调在 handler 成功后执行，`elapsed` 是 handler 耗时毫秒数。
   */
  expired?: Realizable<number, [{ body: TRes; elapsed: number }]>;
};

type MemoizeKeyOption<TArgs extends unknown[]> = [TArgs['length']] extends [0]
  ? {
      /** 无参数 handler 可省略缓存键。 */
      key?: Realizable<string, TArgs>;
    }
  : {
      /** 有参数 handler 必须显式说明哪些参数决定缓存身份。 */
      key: Realizable<string, TArgs>;
    };

export type MemoizeOptions<
  TRes,
  TArgs extends unknown[] = [],
> = MemoizeCommonOptions<TRes, TArgs> & MemoizeKeyOption<TArgs>;

type AsyncHandler = (...args: never[]) => Promise<unknown>;

type Memoized<F extends AsyncHandler> = (
  ...args: Parameters<F>
) => Promise<Awaited<ReturnType<F>>>;

/**
 * 按计算键缓存异步 handler，并合并同一键上重叠的回源调用。
 *
 * 正 TTL 按秒缓存；`Infinity` 永不过期；非正数与 `NaN` 不缓存。
 * TTL 从 handler 完成时开始计算，缓存命中以内层 `until` 为准，异步写入
 * 耗时不会延长有效期。
 *
 * 有参数的 handler 必须显式提供 key；namespace 与逻辑 key 会以元组编码，
 * 避免二者边界不明确导致串缓存。同一 key 的重叠 miss 共享首个调用的 handler
 * 参数与结果；影响结果的参数必须进入 key。启用 cooldown 后，缓存不能满足参数
 * 但仍处于冷却期时，也会返回当前缓存。回源失败会保留仍有效的旧值并更新冷却
 * 起点；失败冷却只记录在当前 memoize 实例内，不会用旧快照改写共享存储。
 * singleflight 也只合并当前实例内的重叠调用；独立实例或外部写入共享存储时，
 * 缓存写入或删除按最后完成的提交生效。
 *
 * `strict` 只控制 handler 成功后的缓存提交失败。缓存读取、key、TTL
 * 计算与 handler 自身错误始终传播。非严格提交失败时仍返回 handler 结果，
 * 但旧缓存可能继续存在，直到后续提交成功或它自然过期。
 *
 * @param ns 缓存键命名空间。
 * @param handler 未命中时执行的异步回源函数。
 * @param options 缓存键、存储、TTL、冷却与写入错误策略。
 * @returns 共享同键回源调用的异步函数。
 * @example
 * const profile = memoize('profile', fetchProfile, {
 *   storage: cache,
 *   key: (id) => id,
 *   expired: 60,
 * });
 */
export function memoize<F extends AsyncHandler>(
  ns: string,
  handler: F,
  options: MemoizeOptions<Awaited<ReturnType<F>>, Parameters<F>>,
): Memoized<F> {
  type TArgs = Parameters<F>;
  type TRes = Awaited<ReturnType<F>>;
  const {
    key,
    storage,
    cooldown,
    strict = false,
    expired = 60 * 60 * 24,
  } = options;
  const invoke = handler as (...args: TArgs) => Promise<TRes>;

  /** 每个缓存键一个 flight，结束后移除 */
  const flights = new Map<string, Singleflight<TRes>>();
  /** 回源失败后的冷却起点；不写回旧缓存，避免覆盖其他实例的新值 */
  const failedAt = new Map<string, number>();

  const cooling = (k: string, entry: MemoizeEntry<TRes>) => {
    if (!cooldown) return false;
    const failure = failedAt.get(k);
    const active =
      Date.now() - Math.max(entry.at, failure ?? Number.NEGATIVE_INFINITY) <
      cooldown.duration * 1000;
    if (!active && failure !== undefined) failedAt.delete(k);
    return active;
  };

  const failure = (k: string) => {
    if (!cooldown) return;
    const now = Date.now();
    const duration = cooldown.duration * 1000;
    if (!(duration > 0)) {
      failedAt.delete(k);
      return;
    }
    if (Number.isFinite(duration)) {
      for (const [key, at] of failedAt) {
        if (now - at >= duration) failedAt.delete(key);
      }
    }
    failedAt.delete(k);
    failedAt.set(k, now);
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

  const run = async (k: string, args: TArgs): Promise<TRes> => {
    const entry = await read(k);
    // flight 开始前共享缓存可能已更新，必须基于最新值重新判断 miss。
    if (entry) {
      if (!cooldown) return entry.body;
      const miss = cooldown.miss(entry.body, ...args);
      const active = cooling(k, entry);
      if (!miss || active) return entry.body;
    }
    const start = Date.now();
    let body: TRes;
    try {
      body = await invoke(...args);
    } catch (error) {
      // 回源失败也进入当前实例的冷却，但不以旧快照覆盖共享存储。
      if (entry) failure(k);
      throw error;
    }
    failedAt.delete(k);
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

  return async (...args: TArgs): Promise<TRes> => {
    if (key === undefined && args.length > 0) {
      throw new TypeError(
        'Memoize key is required when the handler receives arguments',
      );
    }
    const logicalKey = key === undefined ? '' : realize(key, ...args);
    const k = JSON.stringify([ns, logicalKey]);
    if (cooldown) {
      const entry = await read(k);
      if (!entry) failedAt.delete(k);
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
