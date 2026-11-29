import type { CamelCase, CamelCasedPropertiesDeep, Primitive } from 'type-fest';

import type { Callable } from '../types.js';

type Constructor = abstract new (...args: never[]) => unknown;
type FunctionLike = Callable | Constructor;
type NonRecursive =
  | Primitive
  | void
  | Date
  | RegExp
  | FunctionLike
  | Promise<unknown>;

/**
 * 与浅层键转换的运行时分支保持一致的返回类型。
 *
 * 结构明确为字符串记录的值使用精确转换类型；无法在类型层确认是否为普通
 * 对象的值保留原类型分支，以覆盖类实例等运行时原样返回的对象。
 */
export type CasedPropertiesResult<Value, Cased> = Value extends
  | FunctionLike
  | readonly unknown[]
  ? Value
  : Value extends Record<string, unknown>
    ? Cased
    : Value | Cased;

/** 与 `toCamelCasedPropertiesDeep` 运行时分支一致的递归转换结果。 */
export type CamelCasedPropertiesDeepResult<Value> = Value extends NonRecursive
  ? Value
  : Value extends readonly unknown[]
    ? { [Index in keyof Value]: CamelCasedPropertiesDeepResult<Value[Index]> }
    : Value extends Set<infer Item>
      ? Set<CamelCasedPropertiesDeepResult<Item>>
      : Value extends Record<string, unknown>
        ? {
            [Key in keyof Value as CamelCase<Key>]: CamelCasedPropertiesDeepResult<
              Value[Key]
            >;
          }
        : Value extends object
          ? Value | CamelCasedPropertiesDeep<Value>
          : Value;
