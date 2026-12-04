import { destringify, isSafeFinite } from '@momots/core';
import { isDefined, isPlainObject } from 'remeda';

const isTTL = (value: unknown): value is number => {
  return isSafeFinite(value) && value > 0;
};

const freeze = <T>(value: T): Readonly<T> => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

export const isQuotaExceededError = (error: unknown): boolean => {
  return error instanceof DOMException && error.name === 'QuotaExceededError';
};

export type StorageRecord<T = unknown> = Readonly<{
  value: T;
  version: 1;
  utime: number;
  ttl: number | null;
}>;

export const make = <T = unknown>({
  ttl,
  prev,
  value,
}: {
  /** 存储的值 */
  value: T;
  /** TTL 秒数；`undefined` 继承，`null` / `0` 清除。 */
  ttl?: number | null;
  /** 旧记录 */
  prev?: StorageRecord<T>;
}): StorageRecord<T> => {
  const utime = Date.now();
  return {
    utime,
    value,
    version: 1,
    ttl: (() => {
      if (ttl === null || ttl === 0) return null;
      if (ttl === undefined) return prev?.ttl ?? null;
      return isTTL(ttl) ? ttl : (prev?.ttl ?? null);
    })(),
  };
};

export const pack = (record: StorageRecord): string => {
  return JSON.stringify(record);
};

export const unpack = <T = unknown>(raw: string): StorageRecord<T> => {
  const parsed = destringify(raw, { strict: true });
  if (
    isPlainObject(parsed) &&
    parsed.version === 1 &&
    isDefined(parsed?.value) &&
    isSafeFinite(parsed.utime, { min: 0 }) &&
    (parsed.ttl === null || isTTL(parsed.ttl))
  ) {
    return freeze({
      version: 1,
      ttl: parsed.ttl,
      utime: parsed.utime,
      value: parsed.value,
    }) as StorageRecord<T>;
  }
  throw new TypeError('Storagefy record is invalid');
};
