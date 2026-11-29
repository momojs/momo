import { isNumber } from 'remeda';
import type { Tagged } from 'type-fest';

import type { FiniteNumber } from './isFinite.js';
import { isFinite } from './isFinite.js';

/** 位于 JavaScript 安全整数数值范围内的有限数；允许小数。 */
export type SafeFinite = Tagged<FiniteNumber, 'SafeFinite'>;

/**
 * 判断目标值是否为指定闭区间内的安全有限数，不进行类型转换。
 *
 * 接受安全整数数值范围内的整数和小数；拒绝 NaN、正负无穷、超出
 * `Number.MIN_SAFE_INTEGER` 至 `Number.MAX_SAFE_INTEGER` 的数值及非数值类型。
 * 自定义边界不会扩大该安全范围。省略边界选项时收窄为 `SafeFinite`；
 * 传入选项时只返回 boolean，因为安全有限数也可能位于指定区间之外。
 *
 * @param data 待判断的值。
 * @param options 可选的包含式上下界，默认使用完整安全数值范围。
 * @returns 值为安全有限数且处于闭区间内时返回 true。
 * @example
 * isSafeFinite(0.08, { min: 0 }); // true
 * isSafeFinite(Number.MAX_SAFE_INTEGER + 1); // false
 * isSafeFinite('0.08'); // false
 */
export function isSafeFinite(
  data: unknown,
  options: undefined,
): data is SafeFinite;
export function isSafeFinite(
  data: unknown,
  options: { min?: number; max?: number } | undefined,
): boolean;
export function isSafeFinite(data: unknown): data is SafeFinite;
export function isSafeFinite(
  data: unknown,
  {
    min = Number.MIN_SAFE_INTEGER,
    max = Number.MAX_SAFE_INTEGER,
  }: { min?: number; max?: number } = {},
): boolean {
  return (
    isFinite(data) &&
    isNumber(min) &&
    isNumber(max) &&
    data >= Number.MIN_SAFE_INTEGER &&
    data <= Number.MAX_SAFE_INTEGER &&
    data >= min &&
    data <= max
  );
}
