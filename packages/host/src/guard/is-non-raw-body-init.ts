import { isBlob } from './is-blob.js';
import { isBufferSource } from './is-buffer-source.js';
import { isFormData } from './is-form-data.js';
import { isReadableStream } from './is-readable-stream.js';

/**
 * 断言目标值是否为非原始的BodyInit对象
 */
export function isNonRawBodyInit(
  data: unknown,
): data is Exclude<BodyInit, string | URLSearchParams> {
  return (
    isBlob(data) ||
    isFormData(data) ||
    isBufferSource(data) ||
    isReadableStream(data)
  );
}
