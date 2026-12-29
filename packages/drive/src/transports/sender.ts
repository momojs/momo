import type { DriveRequest, DriveTransport } from '../types.js';

/**
 * Drive transport 使用的 Fetch-compatible 请求函数。
 *
 * @param api 最终请求地址。
 * @param request 已编码的请求初始化项。
 * @returns Fetch Response。
 * @example
 * const fetcher: SendFetcher = (api, request) => fetch(api, request);
 */
export interface SendFetcher {
  (api: string, request: DriveRequest): Promise<Response>;
}

/**
 * 使用指定的 Fetch 实现创建最内层 transport。
 * 省略 fetcher 时在每次发送时读取全局 fetch。
 *
 * @param fetcher Fetch-compatible 请求函数。
 * @returns 发送 context.api 与 context.req 的 transport。
 * @example
 * const drive = new Drive({ transport: sender(expoFetch) });
 */
export function sender(fetcher?: SendFetcher): DriveTransport {
  return ({ api, req }) => (fetcher ?? fetch)(api, req);
}
