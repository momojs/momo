import { describe, expect, test } from 'bun:test';

import { DriveContext } from '../context';
import { encode, encodeData, encodeJson, encodeQuery } from './codec';

type Params = ConstructorParameters<typeof DriveContext>[1];

const encoded = (api: string, params?: Params) => {
  const context = new DriveContext(api, params);
  encode(context, JSON.stringify);
  return context;
};

describe('encodeQuery', () => {
  test('adds query parameters to absolute and relative URLs', () => {
    const query = new URLSearchParams({ page: '2' });

    expect(encodeQuery('https://api.test/users', query)).toBe(
      'https://api.test/users?page=2',
    );
    expect(encodeQuery('/api/users', query)).toBe('/api/users?page=2');
  });

  test('places new parameters before an existing query', () => {
    expect(
      encodeQuery(
        'https://api.test/users?active=1',
        new URLSearchParams({ page: '2' }),
      ),
    ).toBe('https://api.test/users?page=2&active=1');
  });

  test('preserves repeated keys from both queries', () => {
    const query = new URLSearchParams();
    query.append('tag', 'new-a');
    query.append('tag', 'new-b');

    expect(encodeQuery('/items?tag=old-a&tag=old-b', query)).toBe(
      '/items?tag=new-a&tag=new-b&tag=old-a&tag=old-b',
    );
  });

  test('keeps fragments after the merged query', () => {
    expect(
      encodeQuery(
        '/items?active=1#results?tab=all',
        new URLSearchParams({ page: '2' }),
      ),
    ).toBe('/items?page=2&active=1#results?tab=all');
    expect(
      encodeQuery('/items#results', new URLSearchParams({ page: '2' })),
    ).toBe('/items?page=2#results');
  });

  test('returns the original URL for an empty query', () => {
    const api = '/items?active=1#results';

    expect(encodeQuery(api, new URLSearchParams())).toBe(api);
  });
});

describe('request body encoding', () => {
  test('encodes explicit JSON with its content type', () => {
    const calls: unknown[] = [];
    const result = encodeJson({ id: 1 }, (value) => {
      calls.push(value);
      return '{"id":1}';
    });

    expect(result).toEqual({
      body: '{"id":1}',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(calls).toEqual([{ id: 1 }]);
  });

  test('rejects a JSON stringifier that does not return a string', () => {
    const stringify = (() => undefined) as unknown as (
      value: unknown,
    ) => string;

    expect(() => encodeJson({ id: 1 }, stringify)).toThrow(
      'Drive json must serialize to a string',
    );
  });

  test('encodes automatic JSON object and array data with a content type', () => {
    expect(encodeData({ id: 1 }, JSON.stringify)).toEqual({
      body: '{"id":1}',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(encodeData([1, 2], JSON.stringify).body).toBe('[1,2]');
  });

  test('passes native body values through without a content type', () => {
    const blob = new Blob(['file']);

    expect(encodeData(blob, JSON.stringify)).toEqual({ body: blob });
  });

  test('rejects data that no channel can encode', () => {
    class Dto {
      name = 'momo';
    }

    for (const data of [new Dto(), new Map([['a', 1]]), new Date(0)]) {
      expect(() => encodeData(data, JSON.stringify)).toThrow(TypeError);
    }
  });
});

describe('encode', () => {
  test('encodes explicit query parameters without creating a body', () => {
    const ctx = encoded('/api/users?active=1#details', {
      query: new URLSearchParams({ page: '2' }),
    });

    expect(ctx.api).toBe('/api/users?page=2&active=1#details');
    expect(Object.hasOwn(ctx.req, 'body')).toBe(false);
    expect(ctx.req.method).toBe('GET');
    expect(ctx.req.headers.has('Content-Type')).toBe(false);
  });

  test('preserves an explicit null body without automatic payload data', () => {
    const ctx = encoded('/api/users', { body: null });

    expect(ctx.req.body).toBeNull();
    expect(ctx.req.method).toBe('GET');
  });

  test('encodes explicit json with its content type', () => {
    const json = { profile: { name: 'Ada' } };
    const ctx = encoded('/api/users', { json });

    expect(ctx.req.body).toBe(JSON.stringify(json));
    expect(ctx.req.method).toBe('POST');
    expect(ctx.req.headers.get('Content-Type')).toBe('application/json');
  });

  test('treats undefined json as no json channel', () => {
    const ctx = encoded('/api/users', { json: undefined });

    expect(Object.hasOwn(ctx.req, 'body')).toBe(false);
    expect(ctx.req.method).toBe('GET');
  });

  test('rejects explicit json that does not serialize to a string', () => {
    for (const json of [() => undefined, Symbol('value')]) {
      expect(() => encoded('/api/users', { json })).toThrow(
        'Drive json must serialize to a string',
      );
    }
  });

  test('keeps a caller-provided content type', () => {
    const ctx = encoded('/api/users', {
      json: { id: 1 },
      headers: { 'Content-Type': 'application/vnd.momo+json' },
    });

    expect(ctx.req.headers.get('Content-Type')).toBe(
      'application/vnd.momo+json',
    );
  });

  test('passes an explicit native body through unchanged', () => {
    const body = new Blob(['file']);
    const ctx = encoded('/api/files', { body });

    expect(ctx.req.body).toBe(body);
    expect(ctx.req.method).toBe('POST');
    expect(ctx.req.headers.has('Content-Type')).toBe(false);
  });

  test('rejects unsupported automatic data instead of dropping it', () => {
    expect(() => encoded('/api/users', { data: new Map() })).toThrow(
      'Drive data must be URLSearchParams, a non-string BodyInit, a plain object, or an array',
    );
  });

  test('rejects automatic query data combined with explicit query', () => {
    expect(() =>
      encoded('/api/users', {
        data: new URLSearchParams({ automatic: '1' }),
        query: new URLSearchParams({ page: '2' }),
      }),
    ).toThrow('Drive request cannot combine query with URLSearchParams data');
  });

  test('rejects automatic payload data combined with explicit json', () => {
    expect(() =>
      encoded('/api/users', {
        data: { automatic: true },
        json: { current: true },
      }),
    ).toThrow('Drive request cannot combine payload data with json or body');
  });

  test('rejects automatic payload data combined with explicit body', () => {
    expect(() =>
      encoded('/api/users', {
        body: new Blob(['current']),
        data: { automatic: true },
      }),
    ).toThrow('Drive request cannot combine payload data with json or body');
  });

  test('rejects explicit json combined with explicit body', () => {
    expect(() =>
      encoded('/api/users', {
        body: new Blob(['file']),
        json: { current: true },
      }),
    ).toThrow('Drive request cannot combine json with body');
  });

  test('allows automatic data alongside a different explicit channel', () => {
    const dataJson = encoded('/api/users', {
      data: { automatic: true },
      query: new URLSearchParams({ page: '2' }),
    });
    const body = new Blob(['file']);
    const dataQuery = encoded('/api/files', {
      data: new URLSearchParams({ folder: 'docs' }),
      body,
    });

    expect(dataJson.api).toBe('/api/users?page=2');
    expect(dataJson.req.body).toBe('{"automatic":true}');
    expect(dataQuery.api).toBe('/api/files?folder=docs');
    expect(dataQuery.req.body).toBe(body);
  });
});
