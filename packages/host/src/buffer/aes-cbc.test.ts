import { describe, expect, test } from 'bun:test';

import { AESCBCCodec, hexToBytes } from './index';

const AES_128_KEY = '2b7e151628aed2a6abf7158809cf4f3c';
const FIXED_IV = '000102030405060708090a0b0c0d0e0f';

const stringCodec = (key = AES_128_KEY) =>
  new AESCBCCodec<string>({
    key: Promise.resolve(key),
    parse: (value) => value,
    stringify: (value) => value,
  });

describe('AESCBCCodec', () => {
  test('is exported from buffer and matches a deterministic AES-CBC vector', async () => {
    const codec = stringCodec();
    const iv = hexToBytes(FIXED_IV);
    const snapshot = iv.slice();

    const encrypted = await codec.encode('Momo', { iv });

    expect(encrypted).toBe(`v1:${FIXED_IV},36bbd2b7bd7ab73e85b2cfd64e77e664`);
    expect(iv).toEqual(snapshot);
    await expect(codec.decode(encrypted)).resolves.toBe('Momo');
  });

  test.each([
    '',
    'Momo 中文 🚀',
  ])('round-trips UTF-8 text: %s', async (value) => {
    const codec = stringCodec();
    const encrypted = await codec.encode(value);
    await expect(codec.decode(encrypted)).resolves.toBe(value);
  });

  test('uses a fresh random IV by default', async () => {
    const codec = stringCodec();
    const first = await codec.encode('same plaintext');
    const second = await codec.encode('same plaintext');
    expect(first).not.toBe(second);
  });

  test.each([
    '00112233445566778899aabbccddeeff',
    '00112233445566778899aabbccddeeff0011223344556677',
    '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
  ])('accepts an AES key size: %s', async (key) => {
    const codec = stringCodec(key);
    const encrypted = await codec.encode('Momo');
    await expect(codec.decode(encrypted)).resolves.toBe('Momo');
  });

  test.each([15, 17])('rejects a %i-byte IV', async (size) => {
    await expect(
      stringCodec().encode('Momo', { iv: new Uint8Array(size) }),
    ).rejects.toThrow(RangeError);
  });

  test.each([15, 17, 33])('rejects a %i-byte AES key', async (size) => {
    await expect(stringCodec('00'.repeat(size)).encode('Momo')).rejects.toThrow(
      RangeError,
    );
  });

  test.each([
    'v2:000102030405060708090a0b0c0d0e0f,00112233445566778899aabbccddeeff',
    'v1:',
    'v1:000102030405060708090a0b0c0d0e0f,',
    'v1:,00112233445566778899aabbccddeeff',
    'v1:zz,00112233445566778899aabbccddeeff',
    'v1:000102030405060708090a0b0c0d0e0f,00',
  ])('rejects a malformed payload: %s', async (payload) => {
    await expect(stringCodec().decode(payload)).rejects.toThrow();
  });
});
