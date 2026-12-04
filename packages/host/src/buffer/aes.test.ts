import { describe, expect, test } from 'bun:test';

import { AESCodec } from './index';

describe('AESCodec', () => {
  test('is exported from buffer and round-trips AES-GCM payloads', async () => {
    const codec = new AESCodec<{ name: string }>({
      key: Promise.resolve('00112233445566778899aabbccddeeff'),
      stringify: JSON.stringify,
      parse: (value) => JSON.parse(value) as { name: string },
    });

    const encrypted = await codec.encode({ name: 'Momo' });

    expect(encrypted).toStartWith('v1:');
    expect(encrypted).not.toContain('Momo');
    await expect(codec.decode(encrypted)).resolves.toEqual({ name: 'Momo' });
  });
});
