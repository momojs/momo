import type { Realizable } from '@momots/core';
import { realize } from '@momots/core';

import { bytesToHex } from './bytes-to-hex.js';
import { hexToBytes } from './hex-to-bytes.js';

/**
 * 使用 AES-GCM 将业务值编码为带版本、随机 IV 与密文的字符串，并执行反向解码。
 *
 * @typeParam T 编解码前后的业务值类型。
 * @example
 * const codec = new AESCodec<{ name: string }>({
 *   key: Promise.resolve('00112233445566778899aabbccddeeff'),
 *   stringify: JSON.stringify,
 *   parse: (value) => JSON.parse(value) as { name: string },
 * });
 * const encrypted = await codec.encode({ name: 'Momo' });
 * await codec.decode(encrypted); // { name: 'Momo' }
 */
export class AESCodec<T> {
  private config = {
    name: 'AES-GCM',
    separator: ',',
    version: 'v1',
    usage: ['encrypt', 'decrypt'],
  } as const;

  private key: Promise<string>;

  private parse: (val: string) => T;

  private stringify: (val: T) => string;

  /**
   * @param options.key AES key 的十六进制字符串 Promise，或返回该 Promise 的函数。
   * @param options.parse 将解密后的 UTF-8 字符串解析为业务值。
   * @param options.stringify 将业务值序列化为待加密的 UTF-8 字符串。
   */
  constructor({
    key,
    parse,
    stringify,
  }: {
    parse: (val: string) => T;
    stringify: (val: T) => string;
    key: Realizable<Promise<string>>;
  }) {
    this.key = realize(key);
    this.stringify = stringify;
    this.parse = parse;
  }

  private buffered = async (hex: string) => {
    const { name, usage } = this.config;
    const { subtle } = globalThis.crypto;
    return await subtle.importKey(
      'raw',
      hexToBytes(hex).buffer,
      { name },
      true,
      usage,
    );
  };

  /**
   * 解密并解析 AES-GCM payload。
   * @param code `v1:<iv>,<ciphertext>` 格式的编码字符串。
   * @returns 解析后的业务值。
   */
  decode = async (code: string): Promise<T> => {
    const {
      name,
      version,
      separator, //
    } = this.config;

    const decoder = new TextDecoder();

    const { subtle } = globalThis.crypto;

    const key = await this.buffered(await this.key);

    if (!code.startsWith(`${version}:`)) {
      throw new Error(`Unsupported storage payload version: ${code}`);
    }
    const codes = code.slice(version.length + 1).split(separator);
    if (codes.length !== 2 || !codes[0] || !codes[1]) {
      throw new Error('Invalid storage payload');
    }

    const iv = hexToBytes(codes.at(0)!);
    const { buffer } = hexToBytes(codes.at(1)!);

    const res = decoder.decode(await subtle.decrypt({ name, iv }, key, buffer));
    // TODO throw error 约定更细粒度的错误
    return this.parse(res);
  };

  /**
   * 序列化并使用随机 96-bit IV 加密业务值。
   * @param value 要编码的业务值。
   * @returns `v1:<iv>,<ciphertext>` 格式的编码字符串。
   */
  encode = async (value: T): Promise<string> => {
    const {
      name,
      version,
      separator, //
    } = this.config;

    const encoder = new TextEncoder();

    const data = encoder.encode(this.stringify(value));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const buffer = await globalThis.crypto.subtle.encrypt(
      { name, iv },
      await this.buffered(await this.key),
      data,
    );
    return `${version}:${[
      bytesToHex(iv),
      bytesToHex(new Uint8Array(buffer)),
    ].join(separator)}`;
  };
}
