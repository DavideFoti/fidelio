import { build } from 'vite';
process.env.BASE_PATH = '/';
await build({ build: { outDir: 'dist' } });
process.env.FIDELIO_VERSION = '1.0.2-test';
await build({
  build: {
    outDir: 'dist-update',
    rollupOptions: {
      output: {
        chunkFileNames: 'assets/[name]-next-[hash].js',
        assetFileNames: 'assets/[name]-next-[hash][extname]',
      },
    },
  },
});
delete process.env.FIDELIO_VERSION;
process.env.BASE_PATH = '/fidelio/';
await build({ build: { outDir: 'dist-subpath' } });
