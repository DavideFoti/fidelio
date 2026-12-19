import { expect, test, type Page } from '@playwright/test';
import QRCode from 'qrcode';
import { readFile } from 'node:fs/promises';
import type { BarcodeFormat } from '../../src/domain/models/card';
import { defaults } from '../../src/domain/models/preferences';
import { makeBackup } from '../../src/features/backup/backup';

async function manualCard(
  page: Page,
  name: string,
  value: string,
  format: BarcodeFormat = 'CODE128',
) {
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: /Enter manually/ }).click();
  await page.getByRole('button', { name: 'Create a custom card' }).click();
  await page.getByLabel('Merchant', { exact: true }).fill(name);
  await page.getByLabel('Barcode format').selectOption(format);
  await page.getByLabel('Barcode value').fill(value);
  await expect(page.getByRole('button', { name: 'Save card' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(
    page.getByRole('button', { name: `Show card ${name}` }),
  ).toBeVisible();
}
async function waitOffline(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
}
test('mobile wallet CRUD, favorite, search, layouts, preferences, offline reload', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByText('Fidelio is ready to use offline.')).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText('Make room in your wallet.')).toBeVisible();
  await waitOffline(page);
  const notification = page.getByRole('button', {
    name: 'Dismiss notification',
  });
  await expect(notification).toBeHidden({ timeout: 10000 });
  await page.screenshot({ path: 'test-results/wallet-empty.png' });
  await manualCard(page, 'Coop', '000123456');
  await manualCard(page, 'Bookstore', 'ABC-123');
  await expect(notification).toBeHidden({ timeout: 10000 });
  await page.screenshot({ path: 'test-results/wallet-grid.png' });
  await page.getByRole('button', { name: 'Show card Coop' }).click();
  await expect(page.getByText('000123456', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add to favorites' }).click();
  await expect(
    page.getByRole('button', { name: 'Remove from favorites' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit card' }).click();
  await page.getByLabel('Merchant', { exact: true }).fill('Coop Italia');
  await page.getByLabel('Notes').fill('Test note');
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(
    page.getByRole('heading', { name: 'Coop Italia' }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/card-detail.png' });
  await page.getByRole('button', { name: 'Expand barcode' }).last().click();
  await expect(
    page.getByText('Present the barcode to the scanner.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByLabel('Search cards').fill('coop');
  await expect(
    page.getByRole('button', { name: 'Show card Bookstore' }),
  ).toHaveCount(0);
  await page.getByLabel('Search cards').fill('');
  await page.getByRole('button', { name: 'List view' }).click();
  await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Theme', exact: true })
    .selectOption('dark');
  await page
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('it');
  await expect(
    page.getByRole('heading', { name: 'Impostazioni' }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-dark.png' });
  await page
    .getByRole('combobox', { name: 'Lingua', exact: true })
    .selectOption('en');
  await waitOffline(page);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Show card Coop Italia' }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Show card Bookstore' }).click();
  await page.getByRole('button', { name: 'Delete card' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete card' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Show card Bookstore' }),
  ).toHaveCount(0);
  await manualCard(page, 'Offline', '007700');
  await page.screenshot({ path: 'test-results/wallet-populated.png' });
});

const roundTrips: [BarcodeFormat, string][] = [
  ['CODE128', '00001234'],
  ['CODE39', 'AB-001'],
  ['CODE93', 'ABC001'],
  ['CODE93', 'abc001'],
  ['CODE93', 'a^b\\001'],
  ['EAN_13', '4006381333931'],
  ['EAN_8', '96385074'],
  ['UPC_A', '036000291452'],
  ['UPC_E', '04252614'],
  ['ITF', '00123456'],
  ['QR_CODE', 'Fidelio 0001'],
  ['QR_CODE', 'Fidelio 0001 è'],
  ['QR_CODE', '😀^ECI000026^è'],
];
for (const [format, value] of roundTrips) {
  test(`offline ${format} (${value}) barcode generation and image decoding round trip`, async ({
    page,
    context,
  }, testInfo) => {
    await page.goto('/');
    await expect(
      page.getByRole('button', { name: 'Add card', exact: true }),
    ).toBeVisible();
    await waitOffline(page);
    await context.setOffline(true);
    await manualCard(page, 'Original', value, format);
    await page.getByRole('button', { name: 'Show card Original' }).click();
    const canvas = page.locator('canvas');
    // The canvas is hidden until the asynchronous encoder has finished.
    await expect(canvas).toBeVisible({ timeout: 15000 });
    const encoded = await canvas.evaluate((el: HTMLCanvasElement) => {
      const pixels = el
        .getContext('2d')!
        .getImageData(0, 0, el.width, el.height).data;
      let black = false;
      let white = false;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] !== 255) continue;
        if (pixels[i] === 0 && pixels[i + 1] === 0 && pixels[i + 2] === 0)
          black = true;
        if (pixels[i] === 255 && pixels[i + 1] === 255 && pixels[i + 2] === 255)
          white = true;
        if (black && white) break;
      }
      if (!black || !white) throw new Error('Barcode canvas is incomplete');
      return el.toDataURL('image/png');
    });
    const barcode = Buffer.from(encoded.split(',')[1], 'base64');
    await testInfo.attach('generated-barcode', {
      body: barcode,
      contentType: 'image/png',
    });
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Add card', exact: true }).click();
    await page.getByLabel('Barcode photo').setInputFiles({
      name: 'barcode.png',
      mimeType: 'image/png',
      buffer: barcode,
    });
    const custom = page.getByRole('button', { name: 'Create a custom card' });
    const scanError = page.getByRole('alert');
    await expect(custom.or(scanError)).toBeVisible({ timeout: 15000 });
    await expect(scanError, 'Barcode import reported an error').toHaveCount(0);
    await custom.click();
    await expect(page.getByLabel('Barcode value')).toHaveValue(value);
    await expect(page.getByLabel('Barcode format')).toHaveValue(format);
  });
}

test('camera scanning controlled stream and track release', async ({
  page,
  context,
}) => {
  const data = await QRCode.toDataURL('000CAM123', { width: 320, margin: 4 });
  await page.addInitScript((data) => {
    const streams: MediaStream[] = [];
    Object.defineProperty(window, 'testStreams', { value: streams });
    const getUserMedia = async () => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d')!;
      let frame = 0;
      function paint() {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 640, 480);
        ctx.drawImage(image, 160, 80, 320, 320);
        // Safari's capture stream may suppress identical frames. Change a pixel
        // outside the QR code so every fixture tick produces a new frame.
        ctx.fillStyle = frame++ % 2 ? '#eee' : '#fff';
        ctx.fillRect(0, 0, 2, 2);
      }
      paint();
      const stream = canvas.captureStream(10);
      streams.push(stream);
      const timer = setInterval(() => {
        if (stream.getTracks().every((track) => track.readyState === 'ended'))
          clearInterval(timer);
        else {
          paint();
          (
            stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
          )?.requestFrame?.();
        }
      }, 100);
      return stream;
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
  }, data);
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Add card', exact: true }),
  ).toBeVisible();
  await waitOffline(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: /Scan barcode/ }).click();
  await page.getByRole('button', { name: 'Create a custom card' }).click();
  await expect(page.getByLabel('Barcode value')).toHaveValue('000CAM123');
  await expect(page.getByLabel('Barcode format')).toHaveValue('QR_CODE');
  expect(
    await page.evaluate(() =>
      (window as unknown as { testStreams: MediaStream[] }).testStreams.every(
        (stream) =>
          stream.getTracks().every((track) => track.readyState === 'ended'),
      ),
    ),
  ).toBe(true);
});

test('backup export, invalid import, merge, confirmed replace and deletion', async ({
  page,
}) => {
  await page.goto('/');
  await manualCard(page, 'Keep', '00123');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  await page.getByRole('link', { name: 'Save backup file' }).click();
  expect((await download).suggestedFilename()).toMatch(/fidelio-.*\.json/);
  const input = page.locator('input[type=file]');
  await input.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await expect(page.getByRole('alert')).toContainText('invalid');
  const backup = makeBackup({
    cards: [
      {
        id: 'new',
        name: 'Imported',
        color: '#165747',
        barcode: '0001',
        format: 'CODE128',
        favorite: false,
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: null,
      },
    ],
    images: [],
    preferences: defaults('en'),
  });
  await input.setInputFiles({
    name: 'valid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backup),
  });
  await page.getByRole('button', { name: 'Merge cards' }).click();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Imported' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Show card Keep' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await input.setInputFiles({
    name: 'valid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backup),
  });
  await page.getByRole('button', { name: 'Replace all data' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Replace all data' })
    .click();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Keep' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(page.getByText('Make room in your wallet.')).toBeVisible();
});

test('prompt update waits during editing and preserves wallet after activating new release', async ({
  page,
  request,
}) => {
  await request.post('/__release?next=false');
  try {
    await page.goto('/');
    await manualCard(page, 'Persist', '000123');
    await waitOffline(page);
    await page.getByRole('button', { name: 'Show card Persist' }).click();
    await page.getByRole('button', { name: 'Edit card' }).click();
    await page.getByLabel('Notes').fill('Unsaved note');
    await request.post('/__release?next=true');
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await expect
      .poll(() =>
        page.evaluate(
          async () => !!(await navigator.serviceWorker.ready).waiting,
        ),
      )
      .toBe(true);
    await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: 'Save card' }).click();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Later' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Update now' }).click();
    await expect(
      page.getByRole('button', { name: 'Show card Persist' }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByText('1.0.2-test')).toBeVisible();
    await page.getByRole('button', { name: 'Wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Show card Persist' }).click();
    await expect(page.getByText('Unsaved note')).toBeVisible();
  } finally {
    await request.post('/__release?next=false');
  }
});

test('merchant catalog, custom image, and actual exported backup restore', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: /Enter manually/ }).click();
  await page.getByLabel('Find a merchant').fill('coop');
  await page.getByRole('button', { name: /Coop/ }).click();
  await expect(page.getByLabel('Merchant', { exact: true })).toHaveValue(
    'Coop',
  );
  await page.getByLabel('Barcode value').fill('001002');
  await page
    .getByLabel('Custom image')
    .setInputFiles('public/icons/icon-192.png');
  await expect(
    page.getByRole('button', { name: 'Remove image' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Coop' }).locator('img'),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Show card Coop' }).locator('img'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  await page.getByRole('link', { name: 'Save backup file' }).click();
  const exported = await readFile(await (await download).path());
  const data = JSON.parse(exported.toString());
  expect(data.cards[0].barcode).toBe('001002');
  expect(data.images).toHaveLength(1);
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'export.json',
    mimeType: 'application/json',
    buffer: exported,
  });
  await page.getByRole('button', { name: 'Replace all data' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Replace all data' })
    .click();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Coop' }).locator('img'),
  ).toBeVisible();
});

test('camera permission denial provides manual entry fallback', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          throw new DOMException('Denied', 'NotAllowedError');
        },
      },
      configurable: true,
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: /Scan barcode/ }).click();
  await expect(page.getByRole('alert')).toContainText('permission was denied');
  await page.getByRole('button', { name: 'Enter manually instead' }).click();
  await expect(
    page.getByRole('button', { name: 'Create a custom card' }),
  ).toBeVisible();
});

test('GitHub Pages subpath assets, manifest, scope and offline startup', async ({
  page,
  context,
}) => {
  await page.goto('/fidelio/');
  await expect(page.getByText('Make room in your wallet.')).toBeVisible();
  await manualCard(page, 'Subpath', '000123');
  await waitOffline(page);
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(scope).toMatch(/\/fidelio\/$/);
  const manifest = await page.evaluate(async () => {
    const url = (
      document.querySelector('link[rel=manifest]') as HTMLLinkElement
    ).href;
    return { url, data: await (await fetch(url)).json() };
  });
  expect(manifest.url).toContain('/fidelio/');
  expect(manifest.data.start_url).toBe('./');
  expect(manifest.data.scope).toBe('./');
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Show card Subpath' }),
  ).toBeVisible();
});

test('old editor keeps lazy barcode assets and saves safely after another tab updates offline', async ({
  page,
  context,
  request,
}) => {
  await request.post('/__release?next=false');
  try {
    await page.goto('/');
    await manualCard(page, 'Shared', '000123');
    await waitOffline(page);
    const old = await context.newPage();
    await old.goto('/');
    await old.getByRole('button', { name: 'Show card Shared' }).click();
    await old.getByRole('button', { name: 'Edit card' }).click();
    await old.getByLabel('Notes').fill('Still editing');
    await request.post('/__release?next=true');
    await page.bringToFront();
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await expect
      .poll(() =>
        page.evaluate(
          async () => !!(await navigator.serviceWorker.ready).waiting,
        ),
      )
      .toBe(true);
    await page.getByRole('button', { name: 'Update now' }).click();
    await expect(
      page.getByRole('button', { name: 'Show card Shared' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByText('1.0.2-test')).toBeVisible();
    const cacheNames = await page.evaluate(() => caches.keys());
    expect(
      cacheNames.filter((name) => name.startsWith('fidelio-precache::')),
    ).toHaveLength(2);
    await context.setOffline(true);
    await old.bringToFront();
    await expect(old.getByLabel('Notes')).toHaveValue('Still editing');
    await old.getByLabel('Barcode format').selectOption('CODE93');
    await old.getByLabel('Barcode value').fill('NEW001');
    await expect(old.getByRole('button', { name: 'Save card' })).toBeEnabled();
    await old.getByRole('button', { name: 'Save card' }).click();
    await expect(
      old.getByRole('heading', { name: 'Card details' }),
    ).toBeVisible();
    await expect(old.getByText('Still editing')).toBeVisible();
    await expect(old.getByText('NEW001', { exact: true })).toBeVisible();
    await old.close();
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await page.getByRole('button', { name: 'Wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Show card Shared' }).click();
    await expect(page.getByText('Still editing')).toBeVisible();
    await expect(page.getByText('NEW001', { exact: true })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await expect
      .poll(() =>
        page.evaluate(
          async () =>
            (await caches.keys()).filter((name) =>
              name.startsWith('fidelio-precache::'),
            ).length,
        ),
      )
      .toBe(1);
  } finally {
    await request.post('/__release?next=false');
  }
});

test('incomplete deployment cannot replace a working offline release', async ({
  page,
  context,
  request,
}) => {
  await request.post('/__release?next=false');
  try {
    await page.goto('/');
    await manualCard(page, 'Safe', '000789');
    await waitOffline(page);
    await request.post('/__release?next=true&fail=.wasm');
    const finalState = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Installation did not settle')),
          20000,
        );
        const watch = () => {
          const worker = reg.installing;
          if (!worker) return;
          const changed = () => {
            if (worker.state === 'redundant' || worker.state === 'installed') {
              clearTimeout(timeout);
              resolve(worker.state);
            }
          };
          worker.addEventListener('statechange', changed);
          changed();
        };
        reg.addEventListener('updatefound', watch, { once: true });
        void reg.update().then(watch, reject);
      });
    });
    expect(finalState).toBe('redundant');
    await expect(page.getByRole('button', { name: 'Update now' })).toHaveCount(
      0,
    );
    await context.setOffline(true);
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Show card Safe' }),
    ).toBeVisible();
    await manualCard(page, 'Offline again', 'ABC001', 'CODE93');
  } finally {
    await request.post('/__release?next=false');
  }
});

test('damaged precache is detected offline and repaired from the exact release', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await waitOffline(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(
    page.getByText('Ready to use offline', { exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(async () => {
    const names = await caches.keys();
    const cache = await caches.open(
      names.find((name) => name.startsWith('fidelio-precache::'))!,
    );
    const wasm = (await cache.keys()).find((key) => key.url.endsWith('.wasm'))!;
    await cache.put(
      wasm,
      new Response('corrupt', {
        headers: { 'Content-Type': 'application/wasm' },
      }),
    );
    window.dispatchEvent(new Event('pageshow'));
  });
  await expect(
    page.getByText('Offline assets are incomplete.', { exact: false }),
  ).toBeVisible({ timeout: 15000 });
  await context.setOffline(false);
  await expect(
    page.getByText('Ready to use offline', { exact: true }),
  ).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await context.setOffline(true);
  await manualCard(page, 'Repaired', '12345678', 'ITF');
});

test('stale editor and stale delete-all confirmation cannot overwrite another tab', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await manualCard(page, 'Concurrent', '001234');
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Show card Concurrent' }).click();
  await other.getByRole('button', { name: 'Edit card' }).click();
  await other.getByLabel('Notes').fill('Old draft');
  await page.getByRole('button', { name: 'Show card Concurrent' }).click();
  await page.getByRole('button', { name: 'Edit card' }).click();
  await page.getByLabel('Notes').fill('Newer saved note');
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(page.getByText('Newer saved note')).toBeVisible();
  await other.getByRole('button', { name: 'Save card' }).click();
  await expect(other.getByRole('alert')).toContainText('wallet changed');
  await expect(other.getByLabel('Notes')).toHaveValue('Old draft');
  await other.getByRole('button', { name: 'Back' }).click();
  await other.getByRole('button', { name: 'Discard changes' }).click();
  await other.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await manualCard(other, 'Additional', '0004');
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('alert')).toContainText('wallet changed');
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Concurrent' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Show card Additional' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Show card Concurrent' }).click();
  await expect(page.getByText('Newer saved note')).toBeVisible();
  await other.getByRole('button', { name: 'Show card Concurrent' }).click();
  await other.getByRole('button', { name: 'Edit card' }).click();
  await other.getByLabel('Notes').fill('Deleted draft');
  await page.getByRole('button', { name: 'Delete card' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete card' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Show card Additional' }),
  ).toBeVisible();
  await other.getByRole('button', { name: 'Save card' }).click();
  await expect(other.getByRole('alert')).toContainText('wallet changed');
  await other.getByRole('button', { name: 'Back' }).click();
  await other.getByRole('button', { name: 'Discard changes' }).click();
  await expect(
    other.getByRole('button', { name: 'Show card Additional' }),
  ).toBeVisible();
  await expect(
    other.getByRole('button', { name: 'Show card Concurrent' }),
  ).toHaveCount(0);
});

test('a failed replacement file cannot leave an older backup ready to restore', async ({
  page,
}) => {
  await page.goto('/');
  await manualCard(page, 'Original', '0001');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const valid = makeBackup({
    cards: [
      {
        id: 'one',
        name: 'Old backup',
        color: '#155647',
        barcode: '123',
        format: 'CODE128',
        favorite: false,
        notes: '',
        createdAt: '2026-01-01T10:00:00.000Z',
        lastUsedAt: null,
      },
    ],
    images: [],
    preferences: defaults('en'),
  });
  const input = page.getByLabel('Import backup', { exact: true });
  await input.setInputFiles({
    name: 'valid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(valid),
  });
  await expect(
    page.getByRole('button', { name: 'Replace all data' }),
  ).toBeVisible();
  await input.setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await expect(page.getByRole('alert')).toContainText('invalid');
  await expect(
    page.getByRole('button', { name: 'Replace all data' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show card Original' }),
  ).toBeVisible();
});

test('pending camera permission and backgrounding release tracks without a stale scan', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    Object.defineProperty(window, 'testStreams', { value: streams });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          const canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = 240;
          const ctx = canvas.getContext('2d')!;
          const stream = canvas.captureStream(10);
          streams.push(stream);
          let frame = 0;
          const tick = setInterval(() => {
            if (
              stream.getTracks().every((track) => track.readyState === 'ended')
            ) {
              clearInterval(tick);
              return;
            }
            ctx.fillStyle = frame++ % 2 ? 'white' : '#ddd';
            ctx.fillRect(0, 0, 320, 240);
            (
              stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
            ).requestFrame?.();
          }, 100);
          return stream;
        },
      },
      configurable: true,
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: /Scan barcode/ }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const streams = (window as unknown as { testStreams: MediaStream[] })
          .testStreams;
        return (
          streams.length === 1 &&
          streams[0].getTracks().every((track) => track.readyState === 'ended')
        );
      }),
    )
    .toBe(true);
  await page.getByRole('button', { name: /Scan barcode/ }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const streams = (window as unknown as { testStreams: MediaStream[] })
          .testStreams;
        return (
          streams.length === 2 &&
          streams[1].getTracks().every((track) => track.readyState === 'live')
        );
      }),
    )
    .toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(page.getByRole('alert')).toContainText('Camera paused');
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { testStreams: MediaStream[] }).testStreams.every(
          (stream) =>
            stream.getTracks().every((track) => track.readyState === 'ended'),
        ),
      ),
    )
    .toBe(true);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('cancelled barcode photo cannot navigate a newly opened add flow', async ({
  page,
}) => {
  await page.goto('/');
  const qr = await QRCode.toDataURL('OLD-PHOTO', { width: 320, margin: 4 });
  await page.evaluate(() => {
    const original = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await original.call(this);
    };
  });
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByLabel('Barcode photo').setInputFiles({
    name: 'old.png',
    mimeType: 'image/png',
    buffer: Buffer.from(qr.split(',')[1], 'base64'),
  });
  await expect(page.getByText('Reading image…')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(
    page.getByRole('button', { name: /Enter manually/ }),
  ).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(
    page.getByRole('button', { name: /Enter manually/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create a custom card' }),
  ).toHaveCount(0);
});
