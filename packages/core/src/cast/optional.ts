import type { UndefinedToOptional } from 'type-fest';

/**
 * 将值为 `T | undefined` 的字段视为 exact optional。
 *
 * 这是一个仅影响 TypeScript 类型系统的断言工具。`{ href: string | undefined }`
 * 会变成 `{ href?: string }`，从而可以赋给 `exactOptionalPropertyTypes` 下的
 * `{ href?: string }`。运行时返回同一个对象，不会删除值为 `undefined` 的键。
 *
 * 不要直接包住带有“本身包含 `undefined` 的必填字段”的整份对象，例如
 * `title: ReactNode`。这类字段也会被改成可选。优先只处理真正表示缺席的字段。
 *
 * @param value 需要按 exact optional 规则看待的值。
 * @returns 类型上把 `undefined` 联合字段改为可选后的同一个值。
 *
 * @example
 * ```ts
 * const props: { href?: string } = optional({
 *   href: undefined as string | undefined,
 * });
 * ```
 */
export const optional = <T>(value: T): UndefinedToOptional<T> => {
  return value as UndefinedToOptional<T>;
};
