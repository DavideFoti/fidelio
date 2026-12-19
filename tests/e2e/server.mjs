import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
let release = 'dist';
let failure = '';
const contentTypes = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1:4183');
    if (req.method === 'POST' && url.pathname === '/__release') {
      release =
        url.searchParams.get('next') === 'true' ? 'dist-update' : 'dist';
      failure = url.searchParams.get('fail') ?? '';
      res.end('ok');
      return;
    }
    const subpath = url.pathname.startsWith('/fidelio/');
    const requested = subpath
      ? url.pathname.slice('/fidelio/'.length)
      : url.pathname.slice(1);
    const relative = requested || 'index.html';
    if (
      !subpath &&
      release === 'dist-update' &&
      failure &&
      relative.includes(failure)
    ) {
      res.writeHead(503).end('Simulated asset failure');
      return;
    }
    if (relative.includes('..')) {
      res.writeHead(400).end();
      return;
    }
    try {
      const file = await readFile(
        path.join(subpath ? 'dist-subpath' : release, relative),
      );
      res.writeHead(200, {
        'Content-Type':
          contentTypes[path.extname(relative)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(file);
    } catch {
      res.writeHead(404).end();
    }
  })
  .listen(4183, '127.0.0.1');
