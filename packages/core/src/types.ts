import type { AnyFunction, IsEqual, Simplify } from 'type-fest';

/**
 * 表示空值：`null` 或 `undefined`。
 */
export type Nil = undefined | null;

/**
 * 如果 `A` 可以赋值给 `B`，则保留 `A`；否则回退为 `B`。
 */
export type Cast<A, B> = A extends B ? A : B;

/**
 * 将对象类型中的指定字段变为可选。
 */
export type PartialPick<T, K extends keyof T> = {
  [P in K]?: T[P];
};

/**
 * 将对象类型中的指定字段变为必填。
 */
export type RequiredPick<T, K extends keyof T> = {
  [P in K]-?: T[P];
};

/**
 * 键可选的 Record 类型。
 */
export type PartialRecord<K extends PropertyKey, T> = {
  [P in K]?: T;
};

/**
 * 普通对象形状。
 */
export type PlainObject<T = unknown> = Record<PropertyKey, T>;

/**
 * 从对象类型中排除指定字段。
 */
export type OmitOf<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>;

/**
 * 普通值或返回普通值的可具体化形式。
 */
export type Realizable<T, Args extends unknown[] = []> =
  | T
  | ((...args: Args) => T);

/**
 * 直接值或基于旧值计算新值的更新函数。
 *
 * `prev` 可能为 `undefined`，以覆盖尚未初始化的状态。若状态始终有值，
 * 更新函数可以通过默认参数收窄该情况。
 */
export type Updater<T, Args extends unknown[] = []> =
  | T
  | ((prev?: T, ...args: Args) => T);

/**
 * 单个值或数组值。
 */
export type MaybeArray<Type> = Type | Type[] | readonly Type[];

/**
 * 根据 Remeda `isEmptyish` 运行时语义推导出的空值类型。
 *
 * 覆盖 `null`/`undefined`、空字符串、`length` 或 `size` 为 `0` 的对象、
 * 无自有可枚举键的普通对象，以及空 Map/Set、Date、RegExp、WeakMap、WeakSet 等。
 */
export type Emptyish<T> =
  | (T extends string ? '' : never)
  | (T extends null ? null : never)
  | (T extends undefined ? undefined : never)
  | (T extends object ? EmptyishObject<T> : never);

type EmptyishObject<T extends object> = T extends AnyFunction
  ? never
  :
      | (T extends { length: 0 } ? T : never)
      | (T extends { size: 0 } ? T : never)
      | (T extends readonly unknown[] ? EmptyishArray<T> : never)
      | (T extends ReadonlyMap<infer _K, infer V> ? EmptyishMap<T, V> : never)
      | (T extends ReadonlySet<infer V> ? EmptyishSet<T, V> : never)
      | (T extends Date ? T : never)
      | (T extends RegExp ? T : never)
      | (T extends WeakMap<WeakKey, unknown> ? T : never)
      | (T extends WeakSet<WeakKey> ? T : never)
      | EmptyishPlainObject<T>;

type EmptyishArray<T extends readonly unknown[]> = T extends readonly []
  ? T
  : never;

type EmptyishMap<T, V> = [V] extends [never] ? T : never;

type EmptyishSet<T, V> = [V] extends [never] ? T : never;

type EmptyishPlainObject<T extends object> = object extends T
  ? never
  : [keyof T] extends [never]
    ? T
    : never;

/**
 * 从类型中排除 emptyish 值。
 */
export type NonEmptyish<T> = Exclude<T, Emptyish<T>>;

/**
 * 从类型中排除 false 和 emptyish 值。
 */
export type NonFalseish<T> = Exclude<T, false | Emptyish<T>>;

/**
 * 可以转换为字符串的值。
 */
export type Stringifiable = {
  toString(): string;
};

/**
 * 由外部提供的一次性计时能力，不依赖具体宿主的计时器或句柄类型。
 *
 * @example
 * const timer: Timer = {
 *   schedule(callback, milliseconds) {
 *     const handle = setTimeout(callback, milliseconds);
 *     return () => clearTimeout(handle);
 *   },
 * };
 */
export interface Timer {
  /**
   * 延迟调度至多一次的异步回调，0 毫秒也不能同步执行。
   * @param callback 到期时执行的回调。
   * @param milliseconds 延迟时长，单位为毫秒。
   * @returns 幂等的取消函数；取消后不再执行尚未触发的回调。
   */
  schedule(callback: () => void, milliseconds: number): () => void;
}

/**
 * 将普通对象中可能为 `undefined` 的字段转为可选，并去掉值类型中的 `undefined`。
 *
 * 用于应对 `exactOptionalPropertyTypes: true`：该选项下 `{ href: string | undefined }`
 * 与 `{ href?: string }` 不等价。前者要求字段必须存在且值可为 `undefined`；后者允许字段缺失，
 * 但一旦存在则值必须是 `string`。因此 `"href" in props` 为真时，`props.href` 可收窄为 `string`。
 *
 * 仅可能为 `undefined` 的字段从结果中移除；`T | undefined` 变为可选的 `T`。
 * 不含 `undefined` 的字段保持必填。`T` 不是 {@link PlainObject} 时结果为 `never`。
 *
 * @typeParam T 待转换的对象类型。
 * @example
 * type Props = Optional<{
 *   href: string | undefined;
 *   title: string;
 *   unused: undefined;
 * }>;
 * // { href?: string; title: string }
 */
export type Optional<T> = T extends PlainObject
  ? Simplify<
      {
        [K in keyof T as undefined extends T[K] ? never : K]: T[K];
      } & {
        [K in keyof T as undefined extends T[K]
          ? IsEqual<T[K], undefined> extends true
            ? never
            : K
          : never]?: Exclude<T[K], undefined>;
      }
    >
  : never;
