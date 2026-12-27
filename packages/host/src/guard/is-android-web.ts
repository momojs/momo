import { isAndroid } from './is-android.js';
import { isMiniprogram } from './is-miniprogram.js';
import { isWechat } from './is-wechat.js';

/**
 * 断言当前是否处于Android Web环境
 * @param {string} ua - 浏览器UA
 * @returns {boolean} 是否Android Web环境
 */
export const isAndroidWeb = (
  ua = globalThis.navigator?.userAgent.toLowerCase() ?? '',
) => {
  return isAndroid(ua) && !isWechat(ua) && !isMiniprogram(ua);
};
