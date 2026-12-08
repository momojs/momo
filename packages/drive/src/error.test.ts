import { describe, expect, test } from 'bun:test';

import { aborted, DriveAbortError } from './error';

function capture(callback: () => void): unknown {
  try {
    callback();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('Drive abort compatibility', () => {
  test('preserves the signal reason', () => {
    const reason = new Error('stopped');
    const controller = new AbortController();
    controller.abort(reason);

    expect(aborted(controller.signal)).toBe(reason);
    expect(capture(() => aborted(controller.signal, 'throw'))).toBe(reason);
  });

  test.each([null, false, 0, ''])('preserves a falsy reason (%p)', (reason) => {
    const signal = { aborted: true, reason } as unknown as AbortSignal;

    expect(aborted(signal)).toBe(reason);
    expect(capture(() => aborted(signal, 'throw'))).toBe(reason);
  });

  test('uses DriveAbortError when the runtime omits a reason', () => {
    const signal = {
      aborted: true,
      reason: undefined,
    } as unknown as AbortSignal;
    const reason = aborted(signal);

    expect(reason).toBeInstanceOf(DriveAbortError);
    expect(reason).toMatchObject({
      name: 'DriveAbortError',
      message: 'The operation was aborted',
    });
    expect(capture(() => aborted(signal, 'throw'))).toBeInstanceOf(
      DriveAbortError,
    );
  });

  test('does nothing while the signal is active or absent', () => {
    const signal = new AbortController().signal;

    expect(aborted(signal)).toBeUndefined();
    expect(aborted()).toBeUndefined();
    expect(() => aborted(signal, 'throw')).not.toThrow();
    expect(() => aborted(undefined, 'throw')).not.toThrow();
  });
});
