import { filter, isString, map, pipe } from 'remeda';
import wcmatch from 'wildcard-match';

import type {
  DriveContextSnap,
  DriveMiddleware,
  DriveMiddlewareEntry,
} from '../types.js';

export const isMatch = (path: string, pattern: string): boolean => {
  if (pattern === '*') return true;
  if (pattern.startsWith('!')) {
    return !wcmatch(pattern.slice(1))(path);
  }
  return wcmatch(pattern)(path);
};

/**
 * 按注册顺序筛选命中的中间件。谓词共享同一份按需生成的快照。
 */
export function filtering<T>(
  path: string,
  entries: DriveMiddlewareEntry<T>[],
  snapshot: () => DriveContextSnap<T>,
): DriveMiddleware<T>[] {
  return pipe(
    entries,
    filter(([pattern]) =>
      isString(pattern) ? isMatch(path, pattern) : pattern(snapshot()),
    ),
    map(([, middleware]) => middleware),
  );
}
