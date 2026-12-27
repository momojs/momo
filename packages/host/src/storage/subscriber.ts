import { singleton } from '@momots/core';

import { isStorage } from '../guard/index.js';

export type Notifies = Set<() => void>;

const report = (error: unknown) => {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error);
  } else {
    queueMicrotask(() => {
      throw error;
    });
  }
};

export const events = singleton(
  Symbol.for('Storagefy.events'),
  () => new WeakSet<Event>(),
);

export const registry = singleton(
  Symbol.for('Storagefy.registry'),
  () => new WeakMap<Storage, Map<string, Notifies>>(),
);

export function dispatch(
  key: string,
  newValue: string | null = null,
  oldValue: string | null = null,
  storage: Storage,
  type: StorageEvent['type'] = 'storage',
) {
  const { dispatchEvent } = globalThis;
  if (
    typeof dispatchEvent === 'function' &&
    typeof StorageEvent !== 'undefined'
  ) {
    const event = new StorageEvent(type, {
      key,
      newValue,
      oldValue,
      url: globalThis.location?.href ?? '',
      storageArea: isStorage(storage) ? storage : null,
    });
    events.add(event);
    dispatchEvent(event);
  }
  if (type === 'storage') {
    const listeners = registry.get(storage)?.get(key);
    for (const notify of [...(listeners ?? [])]) {
      try {
        notify();
      } catch (error) {
        report(error);
      }
    }
  }
}

export function subscribe(
  key: string,
  storage: Storage,
  listener: () => void,
): () => void {
  const {
    addEventListener,
    removeEventListener, //
  } = globalThis;

  const keys = registry.get(storage) ?? new Map<string, Notifies>();
  registry.set(storage, keys);
  const notifies = keys.get(key) ?? new Set<() => void>();
  keys.set(key, notifies);

  const notify = () => {
    if (notifies.has(notify)) listener();
  };
  notifies.add(notify);
  const onStorage = (event: StorageEvent) => {
    if (
      !events.has(event) &&
      event.storageArea === storage &&
      (event.key === null || event.key === key)
    ) {
      notify();
    }
  };

  addEventListener?.('storage', onStorage);
  return () => {
    if (notifies.delete(notify)) {
      removeEventListener?.('storage', onStorage);
      if (notifies.size === 0 && keys.get(key) === notifies) {
        keys.delete(key);
      }
    }
  };
}
