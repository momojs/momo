/**
 * 判断字符串是否为非空十六进制字节串，可带 `0x` 前缀。
 *
 * @param val 待判断的字符串。
 * @returns 去掉可选前缀后由一个或多个完整字节组成时返回 `true`。
 * @example
 * isHexString('0xCAFE'); // true
 */
export function isHexString(val: string): boolean {
  return /^(?:0x)?(?:[0-9a-f]{2})+$/i.test(val);
}
