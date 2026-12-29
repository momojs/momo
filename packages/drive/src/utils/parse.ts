import { default as mime } from 'mime';
import { isDefined } from 'remeda';

import { essence, isJsonMime } from './headers.js';

function split(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;

  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (escaped) {
      escaped = false;
    } else if (quoted && char === '\\') {
      escaped = true;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ';' && !quoted) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(value.slice(start));
  return parts;
}

export function parseUrl(api: string): URL | null {
  if (isDefined(URL.parse)) return URL.parse(api);
  try {
    return new URL(api);
  } catch {
    return null;
  }
}

export function parsePath(api: string, url: URL | null): string {
  if (url) return url.pathname;
  const suffix = api.search(/[?#]/u);
  return suffix < 0 ? api : api.slice(0, suffix);
}

export function parseType(value: string): string | undefined {
  const token = essence(value);
  return isJsonMime(token) ? 'json' : (mime.getExtension(token) ?? undefined);
}

export function parseCharset(value: string): string | undefined {
  const parts = split(value);
  for (const part of parts.slice(1)) {
    const equals = part.indexOf('=');
    if (
      equals < 0 ||
      part.slice(0, equals).trim().toLowerCase() !== 'charset'
    ) {
      continue;
    }

    const value = part.slice(equals + 1).trim();
    if (value.startsWith('"')) {
      if (value.length < 2 || !value.endsWith('"')) continue;
      return value.slice(1, -1).replace(/\\(.)/g, '$1');
    }
    if (/^\S+$/.test(value)) return value;
  }
}
