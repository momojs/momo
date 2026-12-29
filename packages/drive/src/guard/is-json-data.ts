import { isArray, isPlainObject } from 'remeda';

export function isJsonData(data: unknown): boolean {
  return isArray(data) || isPlainObject(data);
}
