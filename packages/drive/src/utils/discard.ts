/** 尽力取消不再交给调用方的流。部分读取后释放锁的流仍可取消。 */
export function discard(
  stream: ReadableStream<Uint8Array> | null | undefined,
  reason?: unknown,
): void {
  if (stream && !stream.locked) {
    // 克隆响应的另一个分支可能仍在读取，不等待取消完成。
    void stream.cancel(reason).catch(() => undefined);
  }
}
