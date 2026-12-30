import { describe, expect, spyOn, test } from 'bun:test';

import { isMemoryStorage, MemoryStorage, memory, Storagefy } from './index';

describe('MemoryStorage', () => {
  test('identifies only MemoryStorage instances', () => {
    expect(isMemoryStorage(new MemoryStorage())).toBe(true);
    expect(isMemoryStorage(memory)).toBe(true);
    expect(isMemoryStorage({ ...memory })).toBe(false);
    expect(isMemoryStorage(null)).toBe(false);
  });

  test('implements the Storage contract', () => {
    const storage = new MemoryStorage();

    storage.setItem('a', '1');
    storage.setItem('b', '2');

    expect(storage.length).toBe(2);
    expect(storage.getItem('a')).toBe('1');
    expect(storage.key(1)).toBe('b');
    expect(storage.key(-1)).toBeNull();
    expect(storage.key(99)).toBeNull();

    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();

    storage.clear();
    expect(storage.length).toBe(0);
  });

  test('provides a fallback memory storage', () => {
    expect(memory).toBeDefined();
  });

  test('defaults to memory only when localStorage is absent', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: undefined,
    });
    const cell = new Storagefy<string>('missing-local-storage');

    try {
      cell.set('value');
      expect(cell.storage).toBe(memory);
      expect(cell.get()).toBe('value');
    } finally {
      cell.del();
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'localStorage');
      }
    }
  });

  test('propagates denied storage access before writing to memory', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    const error = new DOMException('Storage blocked', 'SecurityError');
    const errors = spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() {
          throw error;
        },
      });
      const cell = new Storagefy<string>('blocked-local-storage');

      expect(() => cell.set('value')).toThrow(error);
      expect(() => cell.get()).toThrow(error);
      expect(memory.getItem(cell.key)).toBeNull();
    } finally {
      errors.mockRestore();
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'localStorage');
      }
    }
  });
});
