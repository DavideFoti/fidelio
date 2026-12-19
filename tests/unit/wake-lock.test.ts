import { afterEach, expect, it, vi } from 'vitest';
import { keepScreenAwake } from '../../src/utils/wake-lock';

afterEach(() => vi.unstubAllGlobals());

it('releases late iOS wake-lock requests after hiding or leaving a card', async () => {
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  });
  const window = new EventTarget();
  let resolveFirst!: (lock: WakeLockSentinel) => void;
  let resolveSecond!: (lock: WakeLockSentinel) => void;
  const first = {
    release: vi.fn(async () => {}),
  } as unknown as WakeLockSentinel;
  const second = {
    release: vi.fn(async () => {}),
  } as unknown as WakeLockSentinel;
  const request = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<WakeLockSentinel>((resolve) => {
          resolveFirst = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<WakeLockSentinel>((resolve) => {
          resolveSecond = resolve;
        }),
    );
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', { wakeLock: { request } });
  const stop = keepScreenAwake();
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  document.visibilityState = 'visible';
  window.dispatchEvent(new Event('pageshow'));
  expect(request).toHaveBeenCalledTimes(2);
  resolveFirst(first);
  await Promise.resolve();
  expect(first.release).toHaveBeenCalledOnce();
  resolveSecond(second);
  await Promise.resolve();
  stop();
  expect(second.release).toHaveBeenCalledOnce();
});
