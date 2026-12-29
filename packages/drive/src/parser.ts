import { isFunction } from 'remeda';

import type { DriveContext } from './context.js';
import { isBodiless } from './guard/is-bodiless.js';
import type { DriveReceiver } from './types.js';
import { discard } from './utils/discard.js';
import { essence, isJsonMime } from './utils/headers.js';

function length(headers: Headers): number | undefined {
  // Fetch 可能已解压正文，编码后的长度不能与已读取的字节数比较。
  const encoding = headers.get('Content-Encoding')?.trim().toLowerCase();
  const value = headers.get('Content-Length')?.trim() ?? '';
  const total = Number(value);
  const identity = !encoding || encoding === 'identity';
  const valid = /^\d+$/.test(value) && Number.isSafeInteger(total);
  return identity && valid ? total : undefined;
}

/** 声明长度与已读字节一致时才采用：未结束时不超过声明值，结束时恰好相等。 */
function declaredTotal(
  loaded: number,
  total: number | undefined,
  done: boolean,
): number | undefined {
  const consistent =
    total !== undefined && (done ? loaded === total : loaded <= total);
  return consistent ? total : undefined;
}

/** 结束时为 100；声明长度为 0 且未结束时无法计算。 */
function percentage(
  loaded: number,
  total: number | undefined,
  done: boolean,
): number | undefined {
  if (total !== undefined && (done || total > 0)) {
    return done ? 100 : (100 * loaded) / total;
  }
  return undefined;
}

function monitored<T>(
  body: ReadableStream<Uint8Array>,
  context: DriveContext<T>,
  receiver: DriveReceiver<T>,
  total?: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let loaded = 0;
  let settled = false;

  const notify = (done: boolean, value?: Uint8Array) => {
    const expected = declaredTotal(loaded, total, done);
    const current = percentage(loaded, expected, done);
    receiver({
      loaded,
      done,
      context,
      ...(expected === undefined ? {} : { total: expected }),
      ...(current === undefined ? {} : { percentage: current }),
      ...(value === undefined ? {} : { value }),
    });
  };

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        let result: Awaited<ReturnType<typeof reader.read>>;
        try {
          result = await reader.read();
        } catch (error) {
          if (settled) return;
          settled = true;
          reader.releaseLock();
          controller.error(error);
          return;
        }

        if (settled) return;
        const { done, value } = result;
        if (!done) loaded += value.byteLength;

        try {
          notify(done, value);
          // receiver 可能同步调用下游 reader.cancel()，此时由 cancel 负责释放上游锁。
          if (settled) return;
          if (done) {
            controller.close();
            settled = true;
            reader.releaseLock();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          if (settled) return;
          settled = true;
          controller.error(error);
          if (!done) void reader.cancel(error).catch(() => undefined);
          reader.releaseLock();
        }
      },
      async cancel(reason) {
        if (settled) return;
        settled = true;
        try {
          await reader.cancel(reason);
        } finally {
          reader.releaseLock();
        }
      },
    },
    { highWaterMark: 0 },
  );
}

type BodyReader = 'none' | 'stream' | 'blob' | 'json' | 'text' | 'raw';

function selector(
  response: Response,
  method: string | undefined,
  hasReceiver: boolean,
): BodyReader {
  const { ok, headers } = response;
  if (isBodiless(response, method)) return 'none';
  if (ok && hasReceiver) return 'stream';
  if (essence(headers.get('Content-Disposition')) === 'attachment') {
    return 'blob';
  }

  const type = essence(headers.get('Content-Type'));
  if (isJsonMime(type)) return 'json';

  // 仅缓冲明确支持的文本类型，避免读尽事件流或破坏未知二进制正文。
  switch (type) {
    case '':
    case 'text/plain':
    case 'text/css':
    case 'text/html':
    case 'text/xml':
    case 'application/xml':
    case 'text/javascript':
    case 'application/javascript':
      return 'text';
    default:
      return 'raw';
  }
}

/**
 * 按请求方法、响应状态和媒体类型选择读取方式的默认解析器。
 * 单独解析 HEAD 响应时，请在 context.req.method 中提供请求方法。
 * 文本和 JSON 通过 Response.text() 按 UTF-8 解码。
 * JSON 正文为空或仅含空白时，res.body 保持 undefined。字面量 null 解析为 null。
 * HEAD、204、205、304 响应的正文会被取消；未识别的媒体类型保留原始正文。
 *
 * @param response 待解析的响应。
 * @param context 写入响应元数据和解析结果的上下文。
 * @param extra 可选的下载进度回调。
 * @returns 无返回值，结果写入 context.res。
 * @example
 * const context = new DriveContext(url, { method: 'HEAD' });
 * await parser(response, context);
 */
export async function parser<T>(
  response: Response,
  context: DriveContext<T>,
  { receiver }: { receiver?: DriveReceiver<T> } = {},
): Promise<void> {
  context.decode(response);
  const { res, req } = context;

  switch (selector(response, req.method, isFunction(receiver))) {
    case 'stream': {
      const { body, headers } = response;
      if (!body || !receiver) {
        throw new TypeError('Drive receiver requires a readable response body');
      }
      res.stream = monitored(body, context, receiver, length(headers));
      return;
    }
    case 'blob':
      res.body = (await response.blob()) as T;
      return;
    case 'json': {
      const text = await response.text();
      if (text.trim().length > 0) res.body = JSON.parse(text) as T;
      return;
    }
    case 'text':
      res.body = (await response.text()) as T;
      return;
    case 'none':
      discard(response.body);
      return;
    case 'raw':
      return;
  }
}
