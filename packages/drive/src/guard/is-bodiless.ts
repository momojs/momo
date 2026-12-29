const BODILESS_STATUSES = new Set([204, 205, 304]);

/** HEAD 请求与 204、205、304 响应没有正文，不依赖运行时是否暴露 response.body。 */
export function isBodiless(
  { status }: Response,
  method: string | undefined,
): boolean {
  return method?.toUpperCase() === 'HEAD' || BODILESS_STATUSES.has(status);
}
