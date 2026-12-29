import { clone } from '@momots/core/clone';

import type { DriveContext } from '../context.js';
import { isJsonData } from '../guard/is-json-data.js';

export function detach<T>(value: T): T {
  return isJsonData(value) ? clone(value) : value;
}

/** 复制响应元数据与普通解析结果；raw 与 stream 保留原引用。 */
export function snapshot<T>(
  res: DriveContext<T>['res'],
): DriveContext<T>['res'] {
  const { body, headers, ...rest } = res;
  return {
    ...rest,
    ...(body === undefined ? {} : { body: detach(body) }),
    ...(headers ? { headers: new Headers(headers) } : {}),
  };
}
