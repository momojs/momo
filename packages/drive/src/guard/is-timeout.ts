import { isNumber } from 'remeda';

export function isTimeout(ms: number | undefined): ms is number {
  return isNumber(ms) && Number.isFinite(ms) && ms >= 0;
}
