/** 取 Content-Type 或 Content-Disposition 的主值，忽略参数与大小写。 */
export function essence(value: string | null): string {
  return value?.split(';', 1)[0].trim().toLowerCase() ?? '';
}

/** 判断规范化后的媒体类型是否为 JSON。 */
export function isJsonMime(essence: string): boolean {
  return essence === 'application/json' || essence.endsWith('+json');
}
