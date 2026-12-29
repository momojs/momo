import { optional } from '@momots/core';

import type { DriveContextSnap, DriveRequest } from './types.js';
import { parseCharset, parsePath, parseType, parseUrl } from './utils/parse.js';
import { detach, snapshot } from './utils/snapshot.js';

export class DriveContext<T = unknown> {
  public api: string;

  public req: DriveRequest;

  public data: object | undefined;

  public query: URLSearchParams | undefined;

  /** 显式 JSON 通道；undefined 表示不使用。 */
  public json: unknown;

  public res: {
    type?: string;
    /** Content-Type 声明的字符集。默认解析器按 UTF-8 读取文本和 JSON。 */
    charset?: string;
    raw?: Response;
    headers?: Headers;
    status?: number;
    stream?: ReadableStream<Uint8Array>;
    body?: T;
  } = {};

  /** 按当前 api 解析的绝对 URL；相对地址返回 null。每次读取都会重新解析。 */
  public get url(): URL | null {
    return parseUrl(this.api);
  }

  /** 当前 api 的路径部分，不含查询与片段。 */
  public get path(): string {
    return parsePath(this.api, this.url);
  }

  constructor(
    api: string,
    params?: RequestInit & {
      id?: string;
      data?: object;
      query?: URLSearchParams;
      json?: unknown;
    },
  ) {
    const {
      id,
      data,
      query,
      json,
      headers,
      ...rest //
    } = params ?? {};

    this.api = api;
    this.data = data;
    this.query = query;
    this.json = json;
    this.req = optional({
      id,
      ...rest,
      headers: new Headers(headers),
    });
  }

  /**
   * 用本次响应的状态、响应头和内容类型更新元数据，不读取正文。
   *
   * @param response 当前请求或重试得到的响应。
   * @returns 无返回值，结果写入 res。
   * @example
   * context.decode(response);
   */
  public decode = (response: Response) => {
    const { res } = this;
    const { headers, status } = response;
    const value = headers.get('Content-Type');
    const type = value ? parseType(value) : 'txt';
    const charset = value ? parseCharset(value) : undefined;

    res.status = status;
    res.headers = headers;
    if (type === undefined) delete res.type;
    else res.type = type;
    if (charset === undefined) delete res.charset;
    else res.charset = charset;
  };

  public toSnap = (): DriveContextSnap<T> => {
    const { api, url, path, req, data, query, json, res } = this;
    const { headers, ...rest } = req;

    return {
      api,
      url,
      path,
      res: snapshot(res),
      data: detach(data),
      json: detach(json),
      query: query ? new URLSearchParams(query) : undefined,
      req: {
        ...rest,
        headers: new Headers(headers),
      },
    };
  };
}
