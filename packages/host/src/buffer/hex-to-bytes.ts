import { isHexString } from '../guard/index.js';

/**
 * 将十六进制字符串解码为字节数组，可带 `0x` 前缀。
 *
 * @throws 当字符串长度不是偶数，或包含非十六进制字符时抛出错误。
 */
export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const value = /^0x/i.test(hex) ? hex.slice(2) : hex;
  if (isHexString(hex)) {
    return new Uint8Array(
      (value.match(/.{2}/g) ?? []).map((byte) => parseInt(byte, 16)),
    );
  }
  throw new TypeError('Invalid hex string');
}
