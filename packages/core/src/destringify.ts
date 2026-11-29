import { isString } from 'remeda';
import type { JsonValue } from 'type-fest';

/** `destringify` 的行为选项。 */
export type DestringifyOptions = {
  /** 遇到无效字符串时是否抛出解析异常。 */
  readonly strict?: boolean;
};

/** 字符串输入可能反序列化得到的值。 */
export type DestringifiedValue = JsonValue | undefined;

/** 根据输入是否为字符串计算 `destringify` 的返回值。 */
export type Destringified<T> = T extends string ? DestringifiedValue : T;

/**
 * 将字符串反序列化为 JSON 值，并原样返回非字符串输入。
 *
 * 解析标准 JSON，并额外以不区分大小写的方式识别 `true`、`false`、
 * `null`、`undefined`、`NaN` 和正负 `Infinity`。非严格模式下，无效字符串
 * 返回 `null`；严格模式下会抛出解析异常。
 *
 * 显式传入类型参数时，返回值会被断言为该类型。类型参数只影响 TypeScript
 * 静态类型，不会校验解析结果的结构或值；`strict` 也只控制解析失败是否抛错。
 * 非严格模式下，无效字符串仍会返回 `null`，即使断言的类型不包含 `null`。
 * 处理不可信输入时，应省略类型参数，并自行收窄 `DestringifiedValue`。
 *
 * JSON 对象中的 `__proto__`、`constructor` 等键会被原样保留。本函数不提供
 * 原型污染防护；将结果传给对象赋值或深度合并前，应由调用方校验或移除危险键。
 *
 * @param value 待反序列化的值。
 * @param options 严格模式选项。
 * @returns 字符串的反序列化结果，或原始非字符串值。
 * @throws 严格模式下字符串无法解析时抛出异常。
 * @example
 * destringify('{"count":1}'); // { count: 1 }
 * destringify(1); // 1
 *
 * type Payload = { count: number };
 * destringify<Payload>('{"count":1}'); // 静态类型为 Payload
 */
export function destringify(
  value: string,
  options?: DestringifyOptions,
): DestringifiedValue;
/**
 * 将字符串反序列化，并把静态返回类型断言为 `T`。
 *
 * 此重载不会校验运行时结果是否符合 `T`。
 *
 * @typeParam T 调用方断言的返回类型。
 * @param value 待反序列化的字符串。
 * @param options 严格模式选项。
 * @returns 断言为 `T` 的反序列化结果。
 */
export function destringify<T>(
  value: string, //
  options?: DestringifyOptions,
): T;
export function destringify<const T>(
  value: T,
  options?: DestringifyOptions,
): Destringified<T>;

export function destringify(
  value: unknown,
  { strict = false }: DestringifyOptions = {},
): unknown {
  if (isString(value)) {
    const trimmed = value.trim();
    if (trimmed.length <= 9) {
      switch (trimmed.toLowerCase()) {
        case 'true': {
          return true;
        }
        case 'false': {
          return false;
        }
        case 'undefined': {
          return undefined;
        }
        case 'null': {
          return null;
        }
        case 'nan': {
          return Number.NaN;
        }
        case 'infinity': {
          return Number.POSITIVE_INFINITY;
        }
        case '-infinity': {
          return Number.NEGATIVE_INFINITY;
        }
      }
    }

    try {
      return JSON.parse(trimmed);
    } catch (error) {
      if (strict) {
        throw error;
      }
      return null;
    }
  }
  return value;
}
