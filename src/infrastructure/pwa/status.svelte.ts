export const pwa = $state({
  offlineReady: false,
  offlineUnavailable: false,
  offlineIncomplete: false,
  updateAvailable: false,
  updating: false,
  dismissed: false,
});

type WorkerStatus = { build: string; ready: boolean };
let registration: ServiceWorkerRegistration | undefined;
let controllerBuild: string | undefined;
let statusSequence = 0;
const watched = new WeakSet<ServiceWorker>();
let initialized = false;

function readStatus(
  worker: ServiceWorker,
  repair: boolean,
  verifyBuild?: string,
): Promise<WorkerStatus> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => {
      channel.port1.close();
      reject(new Error('Offline cache verification timed out'));
    }, 12000);
    channel.port1.onmessage = (event: MessageEvent<WorkerStatus>) => {
      clearTimeout(timeout);
      channel.port1.close();
      if (
        typeof event.data?.build === 'string' &&
        typeof event.data?.ready === 'boolean'
      )
        resolve(event.data);
      else reject(new Error('Invalid worker status'));
    };
    try {
      worker.postMessage(
        {
          type: 'FIDELIO_STATUS',
          build: __FIDELIO_BUILD_ID__,
          repair,
          verifyBuild,
        },
        [channel.port2],
      );
    } catch (error) {
      clearTimeout(timeout);
      channel.port1.close();
      reject(error);
    }
  });
}

function updateAvailability() {
  const available =
    !!registration?.waiting ||
    (!!controllerBuild && controllerBuild !== __FIDELIO_BUILD_ID__);
  if (available && !pwa.updateAvailable) pwa.dismissed = false;
  pwa.updateAvailable = available;
}

export async function refreshStatus(repair = navigator.onLine): Promise<void> {
  const sequence = ++statusSequence;
  const worker = navigator.serviceWorker.controller;
  if (!worker) {
    if (sequence === statusSequence) pwa.offlineReady = false;
    updateAvailability();
    return;
  }
  try {
    const status = await readStatus(worker, repair);
    if (sequence !== statusSequence) return;
    controllerBuild = status.build;
    pwa.offlineReady = status.ready;
    pwa.offlineIncomplete = !status.ready;
    pwa.offlineUnavailable = false;
  } catch {
    if (sequence !== statusSequence) return;
    pwa.offlineReady = false;
    pwa.offlineIncomplete = true;
    pwa.offlineUnavailable = true;
  }
  updateAvailability();
}

function watch(worker: ServiceWorker | null | undefined) {
  if (!worker || watched.has(worker)) return;
  watched.add(worker);
  worker.addEventListener('statechange', () => {
    updateAvailability();
    if (worker.state === 'activated') void refreshStatus();
  });
}

function watchRegistration(value: ServiceWorkerRegistration) {
  registration = value;
  watch(value.installing);
  watch(value.waiting);
  value.addEventListener('updatefound', () => {
    watch(value.installing);
    updateAvailability();
  });
  updateAvailability();
}

export function initializePwa(): void {
  if (initialized) return;
  initialized = true;
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) {
    pwa.offlineUnavailable = true;
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    void refreshStatus();
  });
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'FIDELIO_IDENTIFY') void refreshStatus(false);
  });

  let lastCheck = 0;
  async function check(force = false) {
    if (document.visibilityState !== 'visible') return;
    void refreshStatus();
    if (!navigator.onLine || (!force && Date.now() - lastCheck < 60000)) return;
    lastCheck = Date.now();
    try {
      if (!registration) {
        const scope = window.location.origin + import.meta.env.BASE_URL;
        watchRegistration(
          await navigator.serviceWorker.register(scope + 'sw.js', {
            scope,
            updateViaCache: 'none',
          }),
        );
      } else await registration.update();
      watch(registration?.installing);
      updateAvailability();
    } catch {
      if (!registration?.active && !navigator.serviceWorker.controller)
        pwa.offlineUnavailable = true;
    }
  }

  async function setup() {
    try {
      const scope = window.location.origin + import.meta.env.BASE_URL;
      const existing = await navigator.serviceWorker.getRegistration(scope);
      if (existing?.scope === scope) watchRegistration(existing);
      if (!registration && navigator.onLine) await check(true);
      else {
        void refreshStatus();
        if (registration && navigator.onLine) void check(true);
      }
    } catch {
      pwa.offlineUnavailable = true;
    }
  }

  document.addEventListener('visibilitychange', () => void check());
  window.addEventListener('pageshow', () => void check());
  window.addEventListener('online', () => void check(true));
  void setup();
}

export async function applyUpdate(): Promise<void> {
  if (pwa.updating) return;
  pwa.updating = true;
  try {
    const waiting = (
      registration ?? (await navigator.serviceWorker.getRegistration())
    )?.waiting;
    if (waiting) {
      const previous = navigator.serviceWorker.controller;
      await new Promise<void>((resolve, reject) => {
        const changed = () => {
          if (navigator.serviceWorker.controller === previous) return;
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener(
            'controllerchange',
            changed,
          );
          resolve();
        };
        const timeout = setTimeout(() => {
          navigator.serviceWorker.removeEventListener(
            'controllerchange',
            changed,
          );
          reject(new Error('Update activation timed out'));
        }, 20000);
        navigator.serviceWorker.addEventListener('controllerchange', changed);
        try {
          waiting.postMessage({ type: 'SKIP_WAITING' });
          changed();
        } catch (error) {
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener(
            'controllerchange',
            changed,
          );
          reject(error);
        }
      });
    }
    const controller = navigator.serviceWorker.controller;
    if (!controller) throw new Error('No active service worker');
    const status = await readStatus(controller, navigator.onLine);
    controllerBuild = status.build;
    if (status.build === __FIDELIO_BUILD_ID__) {
      updateAvailability();
      return;
    }
    // Verify the active release without telling the worker that this old page is already reloaded.
    const activeStatus = await readStatus(
      controller,
      navigator.onLine,
      status.build,
    );
    if (!activeStatus.ready) throw new Error('Updated cache is incomplete');
    window.location.reload();
  } finally {
    pwa.updating = false;
  }
}
