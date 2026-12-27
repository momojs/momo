import type { Realizable } from '@momots/core';
import { realize } from '@momots/core';
import { isString } from 'remeda';

import { bytesToHex } from './bytes-to-hex.js';
import { hexToBytes } from './hex-to-bytes.js';

const AES_BLOCK_BYTES = 16;
const AES_KEY_BYTES = new Set([16, 24, 32]);

const isAESKey = (bytes: Uint8Array<ArrayBufferLike>): boolean =>
  AES_KEY_BYTES.has(bytes.byteLength);

/** `AESCBCCodec.encode` 的单次编码选项。 */
export interface AESCBCEncodeOptions {
  /**
   * 16-byte 初始化向量。省略时使用 Web Crypto 生成随机 IV。
   *
   * 固定或重复 IV 会泄露相同明文前缀，仅应用于既有协议兼容或确定性测试。
   */
  readonly iv?: Uint8Array<ArrayBufferLike>;
}

const vector = {
  random: () =>
    globalThis.crypto.getRandomValues(new Uint8Array(AES_BLOCK_BYTES)),
  fixed: (iv: Uint8Array<ArrayBufferLike>) => {
    if (iv.byteLength !== AES_BLOCK_BYTES) {
      throw new RangeError('AES-CBC IV must be exactly 16 bytes');
    }
    return Uint8Array.from(iv);
  },
};

/**
 * 使用 AES-CBC 将业务值编码为带版本、随机 IV 与密文的字符串，并执行反向解码。
 *
 * AES-CBC 只提供机密性，不提供认证或完整性保护。新协议应优先使用 AES-GCM
 * `AESCodec`；该 codec 主要用于兼容明确要求 AES-CBC 的既有协议。
 *
 * @typeParam T 编解码前后的业务值类型。
 * @example
 * ```ts
 * const codec = new AESCBCCodec<string>({
 *   key: Promise.resolve('00112233445566778899aabbccddeeff'),
 *   stringify: (value) => value,
 *   parse: (value) => value,
 * });
 * const encrypted = await codec.encode('Momo');
 * await codec.decode(encrypted); // 'Momo'
 * ```
 */
export class AESCBCCodec<T> {
  private readonly config = {
    version: 'v1',
    separator: ',',
    name: 'AES-CBC',
    usage: ['encrypt', 'decrypt'],
  } as const;

  private readonly key: Promise<string>;

  private readonly parse: (value: string) => T;

  private readonly stringify: (value: T) => string;

  /**
   * @param options.key AES-128/192/256 key 的十六进制字符串 Promise，或返回该 Promise 的函数。
   * @param options.parse 将解密后的 UTF-8 字符串解析为业务值。
   * @param options.stringify 将业务值序列化为待加密的 UTF-8 字符串。
   */
  constructor({
    key,
    parse,
    stringify,
  }: {
    key: Realizable<Promise<string>>;
    parse: (value: string) => T;
    stringify: (value: T) => string;
  }) {
    this.key = realize(key);
    this.parse = parse;
    this.stringify = stringify;
  }

  private import = async (): Promise<CryptoKey> => {
    const { crypto } = globalThis;
    const { name, usage } = this.config;
    const bytes = hexToBytes(await this.key);
    if (isAESKey(bytes)) {
      return await crypto.subtle.importKey(
        'raw',
        bytes,
        { name },
        false,
        usage,
      );
    }
    throw new RangeError('AES key must be 16, 24, or 32 bytes');
  };

  private decrypt = async (
    cipher: Uint8Array<ArrayBuffer>,
    iv: Uint8Array<ArrayBuffer>,
  ) => {
    const { name } = this.config;
    const { crypto } = globalThis;
    const key = await this.import();
    return await crypto.subtle.decrypt({ name, iv }, key, cipher);
  };

  private encrypt = async (
    plaintext: Uint8Array<ArrayBuffer>,
    iv: Uint8Array<ArrayBuffer>,
  ) => {
    const { name } = this.config;
    const { crypto } = globalThis;
    const key = await this.import();
    return await crypto.subtle.encrypt({ name, iv }, key, plaintext);
  };

  private pack = (
    iv: Uint8Array<ArrayBuffer>,
    cipher: Uint8Array<ArrayBuffer>,
  ) => {
    const { version, separator } = this.config;
    return `${version}:${[bytesToHex(iv), bytesToHex(cipher)].join(separator)}`;
  };

  private unpack = (code: string) => {
    const { version, separator } = this.config;
    if (!code.startsWith(`${version}:`)) {
      throw new Error('Unsupported AES-CBC payload version');
    }
    const [iv, cipher] = code.slice(version.length + 1).split(separator);
    if (isString(iv) && isString(cipher)) {
      return {
        cipher: hexToBytes(cipher),
        iv: vector.fixed(hexToBytes(iv)),
      };
    }
    throw new Error('Invalid AES-CBC payload');
  };

  /**
   * 解密并解析 AES-CBC payload。
   *
   * 解密成功不代表 payload 未被篡改；AES-CBC 本身不提供完整性校验。
   *
   * @param code `v1:<iv>,<ciphertext>` 格式的编码字符串。
   * @returns 解析后的业务值。
   */
  decode = async (code: string): Promise<T> => {
    const { iv, cipher } = this.unpack(code);
    if (cipher.byteLength % AES_BLOCK_BYTES !== 0) {
      throw new Error('Invalid AES-CBC ciphertext length');
    }
    const decrypted = await this.decrypt(cipher, iv);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const value = decoder.decode(decrypted);
    return this.parse(value);
  };

  /**
   * 序列化并使用 AES-CBC 加密业务值。
   *
   * 默认生成随机 128-bit IV。仅在协议明确要求时传入自定义 IV，且同一 key 下
   * 不应重复使用固定 IV。
   *
   * @param value 要编码的业务值。
   * @param options 单次编码选项。
   * @returns `v1:<iv>,<ciphertext>` 格式的编码字符串。
   */
  encode = async (
    value: T,
    { iv: source }: AESCBCEncodeOptions = {},
  ): Promise<string> => {
    const encoder = new TextEncoder();
    const iv = vector.fixed(source ?? vector.random());
    const plaintext = encoder.encode(this.stringify(value));
    const encrypted = await this.encrypt(plaintext, iv);
    return this.pack(iv, new Uint8Array(encrypted));
  };
}
