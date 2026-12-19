/// <reference lib="webworker" />
/* Each release has its own Workbox precache. Old hashed chunks remain readable
 * until every open wallet has acknowledged the currently active build. */
import { PrecacheController } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

const scope = self.registration.scope;
const indexUrl = new URL('index.html', scope).href;
const assetPath = new URL('assets/', scope).pathname;
const prefix = 'fidelio-precache::' + encodeURIComponent(scope) + '::';
const legacyCache = 'workbox-precache-v2-' + scope;
const cacheName = prefix + __FIDELIO_BUILD_ID__;
const markerUrl = new URL('__fidelio_activated__', scope).href;
const precache = new PrecacheController({
  cacheName,
  fallbackToNetwork: false,
});
precache.addToCacheList(self.__WB_MANIFEST);
const entries = precache.getURLsToCacheKeys();

async function verified(
  response: Response,
  integrity: string | undefined,
): Promise<boolean> {
  if (!response.ok || !integrity?.startsWith('sha256-')) return false;
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()),
  );
  return integrity === 'sha256-' + btoa(String.fromCharCode(...digest));
}

// Reject a mixed deployment or incomplete install, leaving the old worker active.
self.addEventListener('install', (event) => {
  const installation = precache.install(event);
  event.waitUntil(
    installation
      .then(async () => {
        const cache = await caches.open(cacheName);
        for (const key of entries.values()) {
          const response = await cache.match(key);
          if (
            !response ||
            !(await verified(response, precache.getIntegrityForCacheKey(key)))
          ) {
            throw new Error('Precache verification failed');
          }
        }
      })
      .catch(async (failure) => {
        await caches.delete(cacheName);
        throw failure;
      }),
  );
});

self.addEventListener('activate', (event) => {
  const activation = precache.activate(event);
  event.waitUntil(
    activation.then(async () => {
      const cache = await caches.open(cacheName);
      await cache.put(
        markerUrl,
        new Response(
          JSON.stringify(
            [...entries.values()].map((key) => ({
              key,
              integrity: precache.getIntegrityForCacheKey(key),
            })),
          ),
        ),
      );
      await self.clients.claim();
    }),
  );
});

const clientsByBuild = new Map<string, string>();

async function pruneOldCaches(): Promise<void> {
  const clients = (await self.clients.matchAll({ type: 'window' })).filter(
    (client) => client.url.startsWith(scope),
  );
  for (const client of clients) {
    if (!clientsByBuild.has(client.id))
      client.postMessage({ type: 'FIDELIO_IDENTIFY' });
  }
  if (
    !clients.length ||
    clients.some(
      (client) => clientsByBuild.get(client.id) !== __FIDELIO_BUILD_ID__,
    )
  )
    return;
  if (self.registration.installing || self.registration.waiting) return;
  for (const name of await caches.keys()) {
    if (name === cacheName) continue;
    if (name === legacyCache) {
      // The old generated worker used this one scope-specific Workbox cache.
      if (!self.registration.installing && !self.registration.waiting)
        await caches.delete(name);
    } else if (name.startsWith(prefix)) {
      // A waiting/installing release has no activation marker yet.
      const cache = await caches.open(name);
      if (await cache.match(markerUrl)) await caches.delete(name);
    }
  }
}

async function ownAsset(
  url: string,
  repair: boolean,
): Promise<Response | undefined> {
  const key = entries.get(url);
  if (!key) return undefined;
  const integrity = precache.getIntegrityForCacheKey(key);
  let cache: Cache | undefined;
  try {
    cache = await caches.open(cacheName);
    const cached = await cache.match(key);
    if (cached && (await verified(cached, integrity))) return cached;
    if (cached) await cache.delete(key);
  } catch {
    /* Network reads can still work when Cache Storage is temporarily unavailable. */
  }
  if (!repair) return undefined;
  // A missing entry can only be repaired using exactly the bytes from this build.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      cache: 'reload',
      integrity,
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (!(await verified(response, integrity))) return undefined;
    try {
      await cache?.put(key, response.clone());
    } catch {
      /* Quota failure must not block a verified online read. */
    }
    return response;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

async function oldHashedAsset(request: Request): Promise<Response | undefined> {
  for (const name of await caches.keys()) {
    if (
      name === cacheName ||
      (!name.startsWith(prefix) && name !== legacyCache)
    )
      continue;
    const cache = await caches.open(name);
    const response = await cache.match(request, { ignoreSearch: true });
    if (!response?.ok) continue;
    if (name === legacyCache) return response;
    const marker = await cache.match(markerUrl);
    if (!marker) continue;
    try {
      const metadata: unknown = await marker.json();
      if (!Array.isArray(metadata)) continue;
      const item = metadata.find(
        (entry) =>
          typeof entry?.key === 'string' &&
          new URL(entry.key).pathname === new URL(request.url).pathname,
      );
      if (item && (await verified(response, item.integrity))) return response;
    } catch {
      /* A damaged older cache must not supply unchecked bytes. */
    }
  }
  return undefined;
}

async function cacheReady(build: string, repair: boolean): Promise<boolean> {
  if (build === __FIDELIO_BUILD_ID__) {
    const responses = await Promise.all(
      [...entries.keys()].map((url) => ownAsset(url, repair)),
    );
    if (responses.some((response) => !response)) return false;
    const cache = await caches.open(cacheName);
    const cached = await Promise.all(
      [...entries.values()].map((key) => cache.match(key)),
    );
    return cached.every((response) => response?.ok);
  }
  if (!/^[a-f0-9]{24}$/.test(build)) return false;
  const name = prefix + build;
  if (!(await caches.has(name))) return false;
  const cache = await caches.open(name);
  const marker = await cache.match(markerUrl);
  if (!marker) return false;
  const keys: unknown = await marker.json();
  if (!Array.isArray(keys) || !keys.length) return false;
  for (const item of keys) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof item.key !== 'string' ||
      typeof item.integrity !== 'string'
    )
      return false;
    const response = await cache.match(item.key);
    if (!response || !(await verified(response, item.integrity))) return false;
  }
  return true;
}

function recoveryPage(): Response {
  return new Response(
    '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fidelio</title><body><main><h1>Fidelio • Offline recovery</h1><p>Some application files are unavailable. Your wallet database has not been changed. Reconnect and retry to restore the missing files.</p><p>Alcune risorse sono mancanti. I dati del portafoglio non sono stati modificati. Riconnettiti e riprova.</p><a href="./">Retry / Riprova</a></main></body></html>',
    {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  );
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.href.startsWith(scope)
  )
    return;
  const isNavigation =
    event.request.mode === 'navigate' &&
    (url.pathname === new URL(scope).pathname ||
      url.pathname === new URL(indexUrl).pathname);
  if (isNavigation) {
    event.respondWith(
      (async () => {
        const cached = await ownAsset(indexUrl, true);
        if (cached) return cached;
        // A broken shell cannot show an update prompt; allow a fully installed replacement
        // to activate, without reloading any other wallet or discarding its old cache.
        event.waitUntil(self.registration.update().catch(() => undefined));
        self.registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
        return recoveryPage();
      })(),
    );
    return;
  }
  if (entries.has(url.href) || url.pathname.startsWith(assetPath)) {
    event.respondWith(
      (async () => {
        return (
          (await ownAsset(url.href, true)) ??
          (url.pathname.startsWith(assetPath)
            ? await oldHashedAsset(event.request)
            : undefined) ??
          new Response('Fidelio asset unavailable', { status: 503 })
        );
      })(),
    );
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (data?.type !== 'FIDELIO_STATUS' || typeof data.build !== 'string') return;
  const source = event.source;
  if (source && 'id' in source && source.url.startsWith(scope))
    clientsByBuild.set(source.id, data.build);
  const port = event.ports[0];
  event.waitUntil(
    (async () => {
      try {
        const verifyBuild =
          data.verifyBuild === __FIDELIO_BUILD_ID__
            ? __FIDELIO_BUILD_ID__
            : data.build;
        const ready = await cacheReady(verifyBuild, data.repair === true);
        port?.postMessage({ build: __FIDELIO_BUILD_ID__, ready });
        await pruneOldCaches();
      } catch {
        port?.postMessage({ build: __FIDELIO_BUILD_ID__, ready: false });
      }
    })(),
  );
});
