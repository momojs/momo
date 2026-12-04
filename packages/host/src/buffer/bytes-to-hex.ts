/**
 * 将字节数组编码为十六进制字符串。
 */
export function bytesToHex(buffer: Uint8Array<ArrayBufferLike>): string {
  const bytes = Array.from(buffer);
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}
