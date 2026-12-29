import { describe, expect, test } from 'bun:test';

import { parseCharset, parseType } from './parse';

describe('parseType', () => {
  test('detects JSON media types with structured syntax suffixes', () => {
    expect(parseType('application/problem+json; charset=utf-8')).toBe('json');
    expect(parseType('application/json')).toBe('json');
  });

  test('maps known media types to their extensions', () => {
    expect(parseType('text/plain')).toBe('txt');
    expect(parseType('text/html; charset=utf-8')).toBe('html');
  });

  test('omits an unknown media type', () => {
    expect(
      parseType('application/x-protobuf; charset="UTF-8"'),
    ).toBeUndefined();
  });
});

describe('parseCharset', () => {
  test('parses case-insensitive quoted charset without reading quoted semicolons as parameters', () => {
    expect(
      parseCharset('application/json; note="a;charset=wrong"; CHARSET="utf-8"'),
    ).toBe('utf-8');
  });

  test('omits the charset when the media type has no charset parameter', () => {
    expect(parseCharset('application/json')).toBeUndefined();
  });

  test('preserves the charset of an unknown media type', () => {
    expect(parseCharset('application/x-protobuf; charset="UTF-8"')).toBe(
      'UTF-8',
    );
  });
});
