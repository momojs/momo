import { realize } from '@momots/core';
import { isReadableStream } from '@momots/host/guard/is-readable-stream';
import { forEach, keys } from 'remeda';

import type { DriveContext } from '../context.js';
import { aborted } from '../error.js';
import type {
  DriveContextSnap,
  DriveRepeatPolicy,
  DriveTransport,
} from '../types.js';
import { discard } from '../utils/discard.js';
import { sender } from './sender.js';

/** 原地清空上一轮的响应字段，保持中间件持有的 res 引用有效。 */
function vacate({ res }: DriveContext): void {
  forEach(keys(res), (key) => {
    delete res[key];
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(aborted(signal));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(aborted(signal));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** 流式请求体只能发送一次；重发前仍是同一个流时无法重放。 */
function assertReplayable(context: DriveContext, sent: unknown): void {
  if (isReadableStream(sent) && context.req.body === sent) {
    throw new TypeError(
      'Drive repeat cannot replay a ReadableStream body; supply a fresh body in effect',
    );
  }
}

async function judge(
  { delay, effect, eligible }: DriveRepeatPolicy,
  context: DriveContext,
  snap: DriveContextSnap,
  attempt: number,
  sent: unknown,
): Promise<number | undefined> {
  const retry = await eligible?.(attempt, snap);
  aborted(context.req.signal, 'throw');
  if (retry === true) {
    await effect?.(attempt, context);
    aborted(context.req.signal, 'throw');
    assertReplayable(context, sent);
    return realize(delay, attempt, snap) ?? 0;
  }
  return undefined;
}

/**
 * 判断是否继续发送；继续时返回等待毫秒数，停止时返回 undefined。
 * effect 可能向 res 写入 body 或 stream，每次检查前先清除上一轮的结果。
 * 任何一步失败都会取消当前响应正文与 effect 写入的流。
 */
async function decide(
  policy: DriveRepeatPolicy,
  context: DriveContext,
  response: Response,
  attempt: number,
  sent: unknown,
): Promise<number | undefined> {
  try {
    vacate(context);
    context.res.raw = response;
    context.decode(response);
    aborted(context.req.signal, 'throw');
    return await judge(policy, context, context.toSnap(), attempt, sent);
  } catch (error) {
    discard(context.res.stream, error);
    discard(response.body, error);
    throw error;
  }
}

/**
 * 按策略重复调用内层 transport。继续发送前清空上一轮写入的 context.res。
 * 重发前请求体仍是已发送过的 ReadableStream 时拒绝，可在 effect 中换上新的请求体。
 *
 * @param policy 继续条件、等待时间与继续前的副作用。
 * @param transport 内层 transport，默认 sender()。
 * @returns 返回最后一次响应的 transport。
 * @example
 * const drive = new Drive({
 *   transport: repeat({
 *     eligible: (attempt, { res }) => res.status === 503 && attempt < 3,
 *     delay: (attempt) => attempt * 200,
 *   }),
 * });
 */
export function repeat(
  policy: DriveRepeatPolicy = {},
  transport: DriveTransport = sender(),
): DriveTransport {
  const send = async (
    context: DriveContext,
    attempt: number,
  ): Promise<Response> => {
    const sent = context.req.body;
    const response = await transport(context);
    const wait = policy.eligible
      ? await decide(policy, context, response, attempt, sent)
      : undefined;

    if (wait !== undefined) {
      discard(context.res.stream);
      discard(response.body);
      vacate(context);
      await sleep(wait, context.req.signal ?? undefined);
      return send(context, attempt + 1);
    }
    return response;
  };

  return (context) => send(context, 1);
}
