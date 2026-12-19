export function keepScreenAwake(): () => void {
  let disposed = false;
  let generation = 0;
  let pending = false;
  let lock: WakeLockSentinel | undefined;

  function suspend() {
    generation++;
    pending = false;
    const previous = lock;
    lock = undefined;
    void previous?.release().catch(() => undefined);
  }

  async function acquire() {
    if (
      disposed ||
      pending ||
      !navigator.wakeLock?.request ||
      document.visibilityState !== 'visible' ||
      (lock && !lock.released)
    )
      return;
    const attempt = ++generation;
    pending = true;
    try {
      const acquired = await navigator.wakeLock.request('screen');
      if (
        disposed ||
        generation !== attempt ||
        document.visibilityState !== 'visible'
      )
        await acquired.release();
      else lock = acquired;
    } catch {
      /* Optional browser capability. */
    } finally {
      if (generation === attempt) pending = false;
    }
  }

  function visibilityChanged() {
    if (document.visibilityState === 'hidden') suspend();
    else void acquire();
  }
  void acquire();
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', acquire);
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('pagehide', suspend);
    window.removeEventListener('pageshow', acquire);
    suspend();
  };
}
