import { isSafeInteger } from '@momots/core';

export type HexidRandomizer = (
  bytes: Uint8Array<ArrayBuffer>,
) => Uint8Array<ArrayBuffer>;

/**
 * 创建一个自定义随机源的 hexid 生成器。
 */
export const hexidBy = ({
  table = Array.from({ length: 256 }, (_, byte) =>
    byte.toString(16).padStart(2, '0'),
  ),
  randomizer,
}: {
  table?: string[];
  randomizer: HexidRandomizer;
}) => {
  return (size = 32): string => {
    if (!isSafeInteger(size, { min: 1, max: 256 })) {
      throw new RangeError('ID size must be an integer between 1 and 256');
    }
    const bytes = randomizer(new Uint8Array(Math.ceil(size / 2)));
    return bytes.reduce((id, byte) => id + table[byte]!, '').slice(0, size);
  };
};
