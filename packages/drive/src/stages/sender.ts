import type { DriveRequest, DriveStageSend } from '../types';

/**
 * Drive 发送阶段使用的 Fetch-compatible 请求函数。
 *
 * @param api 最终请求地址。
 * @param request 已由 prepare 阶段编码的请求初始化项。
 * @returns Fetch Response。
 * @example
 * const fetcher: SendFetcher = (api, request) => fetch(api, request);
 */
export interface SendFetcher {
  (api: string, request: DriveRequest): Promise<Response>;
}

/**
 * 使用指定的 Fetch 实现创建发送阶段。
 *
 * @param fetcher Fetch-compatible 请求函数。
 * @returns Drive 发送阶段。
 * @example
 * const drive = new Drive({
 *   stages: { send: sender(fetch) },
 * });
 */
export function sender(
  fetcher: SendFetcher = globalThis.fetch,
): DriveStageSend {
  return () => async (ctx, next) => {
    const response = await fetcher(ctx.api, ctx.req);
    ctx.res.raw = response;
    ctx.decode(response);
    await next();
  };
}
