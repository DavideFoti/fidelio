import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json';

const base = process.env.BASE_PATH || '/';
const version = process.env.FIDELIO_VERSION || pkg.version;
function buildFingerprint(): string {
  const hash = createHash('sha256').update(base).update(version);
  function add(path: string) {
    hash.update(relative(process.cwd(), path).split('\\').join('/'));
    hash.update(readFileSync(path));
  }
  function visit(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) add(path);
    }
  }
  for (const directory of ['src', 'public']) visit(directory);
  for (const file of [
    'index.html',
    'package.json',
    'pnpm-lock.yaml',
    'vite.config.ts',
    'svelte.config.js',
    'tsconfig.json',
  ])
    add(resolve(file));
  return hash.digest('hex').slice(0, 24);
}
let outputDirectory = resolve('dist');
const captureOutput: Plugin = {
  name: 'fidelio-output-directory',
  configResolved(config) {
    outputDirectory = resolve(config.root, config.build.outDir);
  },
};

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __FIDELIO_BUILD_ID__: JSON.stringify(buildFingerprint()),
  },
  plugins: [
    captureOutput,
    svelte(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'Fidelio – Loyalty Wallet',
        short_name: 'Fidelio',
        description: 'Your loyalty cards, always with you.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#f7f7f4',
        background_color: '#f7f7f4',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        manifestTransforms: [
          (entries) => ({
            manifest: entries.map((entry) => {
              const file = resolve(
                outputDirectory,
                decodeURIComponent(entry.url),
              );
              if (relative(outputDirectory, file).startsWith('..'))
                throw new Error('Invalid precache path');
              const integrity =
                'sha256-' +
                createHash('sha256')
                  .update(readFileSync(file))
                  .digest('base64');
              return { ...entry, integrity };
            }),
          }),
        ],
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,webmanifest,wasm}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
});
