export type Next = () => Promise<void>;

export type Middleware<T> = (context: T, next: Next) => void | Promise<void>;

/**
 * 按洋葱模型组合中间件，行为与 koa-compose 一致：
 * 中间件同步抛出的错误转为 rejected Promise，重复调用 next() 会被拒绝。
 */
export function compose<T>(
  middlewares: Middleware<T>[],
): (context: T, next?: Next) => Promise<void> {
  return function (context: T, next?: Next) {
    let offset = -1;

    function dispatch(index: number): Promise<void> {
      if (index <= offset) {
        return Promise.reject(new Error('next() called multiple times'));
      }

      offset = index;
      const middleware = middlewares[index];

      try {
        if (index === middlewares.length) return Promise.resolve(next?.());
        if (!middleware) return Promise.resolve();
        return Promise.resolve(
          middleware(context, dispatch.bind(null, index + 1)),
        );
      } catch (error) {
        return Promise.reject(error);
      }
    }

    return dispatch(0);
  };
}
