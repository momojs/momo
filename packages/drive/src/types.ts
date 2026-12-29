import type { Realizable } from '@momots/core';

import type { DriveContext } from './context.js';

/**
 * 上下文快照。普通数据与响应元数据为副本；res.raw 与 res.stream 保留原引用，
 * 需要读取正文而不消费原响应时，请自行 clone() 并消费完克隆。
 */
export type DriveContextSnap<T = unknown> = Pick<
  DriveContext<T>,
  'api' | 'url' | 'path' | 'req' | 'res' | 'data' | 'query' | 'json'
>;

/** repeat 的继续策略。 */
export interface DriveRepeatPolicy<T = unknown> {
  /** 是否继续发送；快照包含当前响应的元数据。 */
  eligible?: (
    attempt: number,
    context: DriveContextSnap<T>,
  ) => boolean | Promise<boolean>;

  /** 下一次发送前等待多久；与 eligible 接收同一份快照。 */
  delay?: Realizable<number, [number, DriveContextSnap<T>]>;

  /** 继续发送前执行的副作用。 */
  effect?: (attempt: number, context: DriveContext<T>) => void | Promise<void>;
}

export type DrivePredicate = (snap: DriveContextSnap) => boolean;

/** 中间件匹配模式：路径通配字符串，或基于上下文快照的谓词。 */
export type DrivePattern = string | DrivePredicate;

export type DriveNext = () => Promise<void>;

export type DriveMiddleware<T = unknown> = (
  context: DriveContext<T>,
  next: DriveNext,
) => void | Promise<void>;

/** 注册到 Drive 上的中间件条目：匹配模式 + 中间件。 */
export type DriveMiddlewareEntry<T = unknown> = [
  DrivePattern,
  DriveMiddleware<T>,
];

/**
 * 默认解析器在消费响应流时同步通知下载进度，忽略回调返回值。
 * 流已锁定时，请通过持锁的 reader 或请求的 AbortController 取消下载。
 *
 * @param params 当前进度、上下文和可选的数据块。
 * @returns 无返回值。
 * @example
 * const controller = new AbortController();
 * const receiver: DriveReceiver<unknown> = ({ loaded, done }) => {
 *   if (!done && loaded > limit) controller.abort();
 * };
 * const { res } = await drive.request({ api, signal: controller.signal, receiver });
 * if (res.stream) await res.stream.pipeTo(destination);
 */
export interface DriveReceiver<T> {
  (params: {
    loaded: number;
    total?: number;
    done: boolean;
    percentage?: number;
    context: DriveContext<T>;
    value?: Uint8Array;
  }): void;
}

/** 响应解析函数 */
export interface DriveBodyParse<T> {
  (
    response: Response,
    context: DriveContext<T>,
    extra?: {
      receiver?: DriveReceiver<T>;
    },
  ): Promise<void>;
}

/** 实例级响应解析器：对任意响应类型 T 成立。 */
export type DriveParser = <T>(
  ...args: Parameters<DriveBodyParse<T>>
) => Promise<void>;

/**
 * 发送一次请求并返回 Response。
 * 装饰器接收内层 transport，可在调用前后读写上下文，例如重试或附加 CSRF token。
 *
 * @param context 已完成编码的请求上下文；transport 可以替换 context.api 或 context.req。
 * @returns 本次发送得到的 Response。
 * @example
 * const transport: DriveTransport = ({ api, req }) => fetch(api, req);
 * const drive = new Drive({ transport: repeat(policy, transport) });
 */
export interface DriveTransport {
  (context: DriveContext): Promise<Response>;
}

/** 请求体序列化函数 */
export interface DriveDataStringify {
  (
    value: unknown,
    replacer?: (this: unknown, key: string, value: unknown) => unknown,
    space?: string | number,
  ): string;
}

/** prepare 阶段中间件工厂：在请求编码后设置 timeout 等发送前约束。 */
export type DriveStagePrepare = <T>(options: {
  timeout?: number;
}) => DriveMiddleware<T>;

/** send 阶段中间件工厂：调用 transport 并写入响应元数据。 */
export type DriveStageSend = <T>(options: {
  transport: DriveTransport;
}) => DriveMiddleware<T>;

/** receive 阶段中间件工厂：解析响应体。 */
export type DriveStageReceive = <T>(options: {
  parse: DriveBodyParse<T>;
  receiver?: DriveReceiver<T>;
}) => DriveMiddleware<T>;

/** Drive 参数：中间件条目数组速写，或完整配置对象。 */
export type DriveParams = {
  /** 注册的中间件条目（带匹配模式）。 */
  middlewares?: DriveMiddlewareEntry[];
  /** 唯一标识生成器。 */
  stamp?: () => string;
  /** 响应解析器。 */
  parser?: DriveParser;
  /** JSON 序列化函数，默认 JSON.stringify。 */
  stringifier?: DriveDataStringify;
  /** 发送实现，默认 sender()。 */
  transport?: DriveTransport;
  /** 请求阶段实现。 */
  stages?: {
    send?: DriveStageSend;
    prepare?: DriveStagePrepare;
    receive?: DriveStageReceive;
  };
};

/** Drive 构造参数 */
export type DriveConstructorParams = DriveMiddlewareEntry[] | DriveParams;

/** 单次请求的扩展选项。 */
export type ExtraOptions<T> = {
  /** 默认 prepare 在编码后向 req.signal 合并超时取消；自定义扩展需自行观察 signal。 */
  timeout?: number;
  /** 单次请求的扩展中间件。 */
  middlewares?: DriveMiddleware<T>[];
  /** 响应解析器。 */
  parser?: DriveBodyParse<T>;
  /** 下载进度回调。 */
  receiver?: DriveReceiver<T>;
} & Pick<DriveParams, 'stringifier' | 'transport' | 'stages'>;

export type DriveRequest = {
  id?: string;
  headers: Headers;
} & Omit<RequestInit, 'headers'>;

/** 新请求 API 中显式区分 JSON 与原生 Fetch body；json 必须可序列化为字符串。 */
export type DrivePayload =
  | {
      json: unknown;
      body?: null | undefined;
    }
  | ({ json?: undefined } & Pick<RequestInit, 'body'>);

/** `RequestInit` 与扩展选项的合并体，作为请求初始化项。 */
export type DriveInit<T> = Omit<RequestInit, 'body'> &
  ExtraOptions<T> &
  DrivePayload & {
    query?: URLSearchParams;
  };

/** 单次请求的完整选项对象形态。 */
export type DriveOpts<T> = DriveInit<T> & {
  api: string;
  /** 自动通道：URLSearchParams 作为 query，其余支持值按请求体编码。 */
  data?: object;
};

/** 位置式 HTTP helper 的初始化项；method 由 helper 名称决定。 */
export type DriveMethodInit<T> = DriveInit<T> & {
  method?: never;
  receiver?: never;
};

/** 对象式 HTTP helper 的参数；method 由 helper 名称决定。 */
export type DriveMethodOptions<T> = DriveOpts<T> & {
  method?: never;
  receiver?: never;
};

/** 首个参数：请求地址或对象式完整选项。 */
export type DriveTarget<T> = string | DriveMethodOptions<T>;

/** 请求完成后的响应对象（`send` + `receive` 阶段已写入）。 */
export type DriveFetchedResponse<T> = {
  type?: string;
  /** Content-Type 声明的字符集。默认解析器按 UTF-8 读取文本和 JSON。 */
  charset?: string;
  raw: Response;
  headers: Headers;
  status: number;
  stream?: ReadableStream<Uint8Array>;
  body?: T;
};

/**
 * fetch 完成后的上下文。
 * `res.raw` / `status` / `headers` 已就绪；`body` 视 parser 分支可能为 `undefined`（如流式 `receiver`）。
 */
export type DriveFetchedContext<T> = DriveContext<T> & {
  res: DriveFetchedResponse<T>;
};

export interface DriveMethod {
  /** 对象式调用，可显式传入 query/json/body。 */
  <T>(options: DriveMethodOptions<T>): Promise<T>;

  /** 位置式调用，data 使用自动 query/body 编码规则。 */
  <T>(api: string, data?: object, init?: DriveMethodInit<T>): Promise<T>;
}

export type DriveHttpMethod =
  | 'GET'
  | 'PUT'
  | 'POST'
  | 'HEAD'
  | 'PATCH'
  | 'DELETE'
  | 'OPTIONS';

export type DriveHttp = Record<Lowercase<DriveHttpMethod>, DriveMethod>;
