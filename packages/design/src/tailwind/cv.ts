import { isCSSStyleRule } from '@momots/host';
import type { Target } from 'motion/react';
import { isEmptyish, isNot, pipe, toCamelCase } from 'remeda';

// ── CSS class → motion Target ───────────────────────────────────────────────

type RuleSource = CSSStyleSheet | (CSSRule & { cssRules?: CSSRuleList });

/** Target 合并：后者覆盖前者（monoid）。 */
const append = (left: Target, right: Target): Target => ({
  ...left,
  ...right,
});

/**
 * @description 获取 CSSRuleList
 * @param source - CSSStyleSheet or CSSRule with cssRules
 * @param href - href of the sheet
 * @returns CSSRuleList or undefined
 */
const rulesOf = (
  source: RuleSource,
  href: string | null = null,
): CSSRuleList | undefined => {
  if (!('cssRules' in source)) return;
  try {
    return source.cssRules;
  } catch (error) {
    console.warn(
      `TailwindCSS: Failed to read styles from sheets@${href ?? 'inline'}\n`,
      error,
    );
  }
};

const isSameOriginSheet = (sheet: CSSStyleSheet): boolean =>
  !sheet.href || new URL(sheet.href, location.href).origin === location.origin;

// A longer CSS identifier may continue with an escape or a non-ASCII character.
const matches = (selector: string, prefix: string) =>
  selector.startsWith(prefix) &&
  !/[\w\-\\\u0080-\uFFFF]/.test(selector.charAt(prefix.length));

/**
 * @description 扁平化 CSSRuleList
 * @param rules - CSSRuleList
 * @param href - href of the sheet
 * @returns CSSStyleRule[]
 */
const flatten = (
  rules: CSSRuleList,
  href: string | null = null,
): CSSStyleRule[] =>
  Array.from(rules).flatMap((rule) => {
    const nested = rulesOf(rule, href);
    const nestedRules = nested ? flatten(nested, href) : [];
    return isCSSStyleRule(rule) ? [...nestedRules, rule] : nestedRules;
  });

const toSelectors = (className: string): string[] =>
  className
    .split(/\s+/)
    .filter(isNot(isEmptyish))
    .map((name) => `.${CSS.escape(name)}`);

/**
 * @description 获取样式规则
 * @param selectors - escaped class selectors
 * @param sheets - style sheets
 * @param debug - debug mode
 * @returns CSSStyleRule[]
 */
const toRules = (
  selectors: readonly string[],
  sheets: StyleSheetList,
  debug = false,
): CSSStyleRule[] =>
  Array.from(sheets)
    .filter(isSameOriginSheet)
    .flatMap((sheet) => {
      const rules = rulesOf(sheet, sheet.href);
      if (debug) console.log(sheet.href, rules);
      if (!rules) return [];
      return flatten(rules, sheet.href).filter(({ selectorText }) =>
        selectors.some((selector) => matches(selectorText, selector)),
      );
    });

/**
 * @description 获取 motion target from CSSStyleDeclaration
 * @param style - CSSStyleDeclaration
 * @param resolved - resolved CSSStyleDeclaration
 * @returns Target
 */
const toTarget = (
  style: CSSStyleDeclaration,
  resolved?: CSSStyleDeclaration,
): Target =>
  Array.from(style).reduce<Target>((target, property) => {
    if (!(property in style)) return target;
    const key = property as keyof CSSStyleDeclaration;
    return append(target, {
      [toCamelCase(String(property))]: (resolved ?? style)[key],
    } as Target);
  }, {});

const reduceRules = (
  rules: CSSStyleRule[],
  resolved?: CSSStyleDeclaration,
): Target =>
  rules.reduce(
    (target, { style }) => append(target, toTarget(style, resolved)),
    {} as Target,
  );

const resolveRules = (
  rules: CSSStyleRule[],
  className: string,
  parent?: Element,
): Target => {
  if (!parent) return reduceRules(rules);
  const { ownerDocument: doc } = parent;
  const probe = doc.createElement('div');
  probe.className = className;
  probe.style.position = 'fixed';
  parent.append(probe);
  try {
    return reduceRules(rules, getComputedStyle(probe));
  } finally {
    probe.remove();
  }
};

/**
 * 将 Tailwind 类名解析为 Motion 的动画目标。
 * @param className 空格分隔的类名。
 * @param cover 优先于样式规则的目标属性。
 * @param options 在指定样式表中查找规则，传入 parent 时在其下读取计算样式。
 * @returns 合并后的动画目标。
 * @example
 * toVariant('w-1/2 opacity-50', { opacity: 1 }, { parent: document.body });
 */
export const toVariant = (
  className: string,
  cover: Target = {},
  {
    parent,
    sheets = document.styleSheets,
    debug = false,
  }: {
    parent?: Element;
    sheets?: StyleSheetList;
    debug?: boolean;
  } = {},
): Target =>
  pipe(
    toSelectors(className),
    (selectors) => toRules(selectors, sheets, debug),
    (rules) => resolveRules(rules, className, parent),
    (target) => append(target, cover),
  );
