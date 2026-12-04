import { describe, expect, test } from 'bun:test';

import { blobToBytes } from './blob-to-bytes';

describe('blobToBytes', () => {
  test('reads a blob as bytes', async () => {
    const bytes = await blobToBytes(new Blob([new Uint8Array([0, 255, 16])]));
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([0, 255, 16]);
  });

  test('reads an empty blob as empty bytes', async () => {
    expect(Array.from(await blobToBytes(new Blob([])))).toEqual([]);
  });
});
