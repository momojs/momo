import { hexidBy } from './hexid-by.js';

/**
 * 使用 Web Crypto 生成指定长度的小写十六进制随机 ID。
 * 每个字符包含 4 bit 随机性；默认 32 位包含 128 bit 随机性。
 * @param size 字符数，默认为 32；支持 1～256 的整数。
 * @returns 指定长度的随机 ID，字符范围为 0-9、a-f。
 * @throws {RangeError} 长度不是整数或超出范围。
 * @throws Web Crypto 不可用或随机数生成失败时，直接抛出异常。
 * @example const eventId = hexid();
 * @example const localId = hexid(12);
 */
export const hexid = hexidBy({
  randomizer: (bytes) => globalThis.crypto.getRandomValues(bytes),
});
