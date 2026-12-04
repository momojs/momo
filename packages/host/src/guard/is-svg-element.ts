/**
 * 断言目标值是否为 SVGElement 对象
 */
export const isSVGElement = (target: unknown): target is SVGElement => {
  return typeof SVGElement !== 'undefined' && target instanceof SVGElement;
};
