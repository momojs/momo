/**
 * 将 Blob 读取为字节数组。
 */
export async function blobToBytes(
  blob: Blob,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}
