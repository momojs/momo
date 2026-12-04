/**
 * 判断字符串是否为 CSS 十六进制颜色字面量。
 *
 * @param val 待判断的字符串。
 * @returns 字符串符合 `#RGB`、`#RGBA`、`#RRGGBB` 或 `#RRGGBBAA` 时返回 `true`。
 * @example
 * isHexColorString('#0f08'); // true
 */
export function isHexColorString(val: string): boolean {
  return /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})$/.test(
    val,
  );
}
