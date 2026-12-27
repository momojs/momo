import { eliminate, isFinite, singleton } from '@momots/core';

import { isSSR } from '../guard/is-ssr.js';
import { ctx } from './context.js';
import { toTextMetrics } from './core.js';

export type TruncatedParams = {
  /** 截断结果的最大宽度（像素）。默认不限制；NaN 也视为不限制。 */
  width?: number;
  /** CSS font 字符串，默认 `10px sans-serif`。 */
  font?: string;
  /** 中间省略符，默认 `...`，可以为空字符串。 */
  ellipsis?: string;
  /**
   * 尾部保留的字素数：数字表示固定数量，`{ min }` 表示均分时的最少数量。
   * 未指定时均分保留开头和结尾；空间不足时会减少尾部数量。
   */
  tail?: number | { min: number };
};

function toGraphemes(text: string): readonly string[] | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null;
  }
  const segmenter = singleton(
    Symbol.for('@momots/truncated-segmenter'),
    () => new Intl.Segmenter(undefined, { granularity: 'grapheme' }),
  );
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

/** 向下取整后限制在 `[0, limit]`；负数和非有限值按 0。 */
function toCount(value: number | undefined, limit: number): number {
  const whole = Math.floor(isFinite(value) ? value : 0);
  return Math.min(limit, Math.max(0, whole));
}

function toSuffixCount(
  kept: number,
  tail: TruncatedParams['tail'],
  length: number,
): number {
  const fixed = typeof tail === 'number';
  const target = toCount(fixed ? tail : tail?.min, length - 1);
  return Math.min(kept, fixed ? target : Math.max(Math.ceil(kept / 2), target));
}

function toCandidate(
  segments: readonly string[],
  kept: number,
  ellipsis: string,
  tail: TruncatedParams['tail'],
): string {
  const suffix = toSuffixCount(kept, tail, segments.length);
  return (
    segments.slice(0, kept - suffix).join('') +
    ellipsis +
    segments.slice(segments.length - suffix).join('')
  );
}

/**
 * 在 `[0, limit]` 中取满足 `fits` 的最大整数。
 *
 * `fits` 需要单调：某个值失败后，更大的整数也不会成功。
 * 不探测 0，调用方需保证保留 0 个字素可以接受。
 */
function retain(limit: number, fits: (kept: number) => boolean): number {
  let lo = 0;
  let hi = limit;
  while (lo < hi) {
    const kept = Math.ceil((lo + hi) / 2);
    if (fits(kept)) {
      lo = kept;
    } else {
      hi = kept - 1;
    }
  }
  return lo;
}

/**
 * 按像素宽度从中间截断文本，尽量均分保留开头和结尾。
 *
 * 使用原始 Canvas 测量值，不叠加经验补偿。字符数按字素簇计算，
 * 不拆分 emoji 或组合字符；保留数量向下取整，负数及非有限值按 0 处理。
 * 宽度限制优先于 tail；连省略符都放不下时返回空字符串。
 * 未限制宽度、原文能放下或无法测量时返回原文。
 *
 * @example
 * truncated('very-long-filename.txt', {
 *   width: 120,
 *   font: '16px Arial',
 *   tail: 4,
 * });
 *
 * @example
 * truncated('very-long-filename.txt', {
 *   width: 120,
 *   font: '16px Arial',
 *   tail: { min: 4 },
 * });
 */
export function truncated(text: string, params?: TruncatedParams): string {
  const { font = '10px sans-serif', tail, ellipsis = '...' } = params ?? {};
  const width = eliminate(params?.width, NaN, Infinity) ?? Infinity;
  if (text === '' || width === Infinity || isSSR() || ctx === null) {
    return text;
  }
  if (width <= 0) return '';

  const context = ctx;
  const fits = (value: string) =>
    toTextMetrics(value, font, context).width <= width;
  if (fits(text)) return text;
  if (!fits(ellipsis)) return '';

  const segments = toGraphemes(text);
  if (segments === null) return text;
  // 截断结果至少省略一个字素。
  const kept = retain(segments.length - 1, (count) =>
    fits(toCandidate(segments, count, ellipsis, tail)),
  );
  return toCandidate(segments, kept, ellipsis, tail);
}
