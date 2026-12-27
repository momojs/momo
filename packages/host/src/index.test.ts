import { expect, test } from 'bun:test';

import { bytesToHex } from './buffer/index.js';
import { toCurl } from './fetch/index.js';
import * as host from './index.js';
import { PersistentOutbox } from './persistent/index.js';
import { MemoryStorage, Storagefy, StoragefyCodec } from './storage/index.js';

test('shares public exports between the root and subpath entries', () => {
  expect(host.bytesToHex).toBe(bytesToHex);
  expect(host.toCurl).toBe(toCurl);
  expect(host.PersistentOutbox).toBe(PersistentOutbox);
  expect(host.MemoryStorage).toBe(MemoryStorage);
  expect(host.Storagefy).toBe(Storagefy);
  expect(host.StoragefyCodec).toBe(StoragefyCodec);
});
