const POLYNOMIAL = 0x07;

const CRC8_TABLE = Uint8Array.from({ length: 256 }, (_, byte) => {
  let checksum = byte;
  for (let bit = 0; bit < 8; bit++) {
    checksum =
      checksum & 0x80
        ? ((checksum << 1) ^ POLYNOMIAL) & 0xff
        : (checksum << 1) & 0xff;
  }
  return checksum;
});

/**
 * 计算字节序列的 CRC-8/SMBUS 校验值。
 *
 * 使用多项式 `0x07`，不反射输入与输出，且不执行最终异或。函数不会修改输入。
 * 字符串等宿主数据应由调用方先按协议编码为字节，避免在校验函数中隐含编码语义。
 *
 * @param input 待校验的字节序列。
 * @param initial 初始校验值，必须是 0 到 255 之间的整数，默认为 0。
 * @returns 0 到 255 之间的 CRC-8 校验值。
 * @throws {RangeError} `initial` 不是合法字节时抛出。
 * @example
 * ```ts
 * const input = new TextEncoder().encode('123456789');
 * crc8(input); // 0xf4
 * ```
 */
export function crc8(input: Uint8Array<ArrayBufferLike>, initial = 0): number {
  if (!Number.isInteger(initial) || initial < 0 || initial > 0xff) {
    throw new RangeError(
      'CRC-8 initial value must be an integer from 0 to 255',
    );
  }

  let checksum = initial;
  for (const byte of input) checksum = CRC8_TABLE[checksum ^ byte]!;
  return checksum;
}
