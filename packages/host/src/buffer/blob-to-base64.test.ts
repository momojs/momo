import { describe, expect, test } from 'bun:test';

import { blobToBase64 } from './blob-to-base64';

describe('blobToBase64', () => {
  test('encodes a blob as base64', async () => {
    expect(await blobToBase64(new Blob(['hello']))).toBe(btoa('hello'));
    expect(await blobToBase64(new Blob([new Uint8Array([0, 255, 16])]))).toBe(
      btoa(String.fromCharCode(0, 255, 16)),
    );
  });

  test('encodes an empty blob as empty base64', async () => {
    expect(await blobToBase64(new Blob([]))).toBe('');
  });

  test('encodes a large blob without overflowing the stack', async () => {
    const bytes = new Uint8Array(0x20000).fill(65);
    const base64 = await blobToBase64(new Blob([bytes]));
    expect(base64).toBe(btoa('A'.repeat(0x20000)));
  });
});
