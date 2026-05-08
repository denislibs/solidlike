// Tiny dev server with SPA fallback.
//
// esbuild --servedir does not fall back to index.html for unknown paths,
// which breaks any hard-refresh on a client-side route (e.g. /store/foo
// returns 404 instead of bootstrapping the SPA). This wrapper:
//   1. Runs esbuild in watch mode so dist/main.js auto-rebuilds.
//   2. Serves real files from the example shop directory.
//   3. Falls back to index.html for any extensionless path.
//
// Usage: node scripts/dev.mjs

import { context } from 'esbuild';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = parseInt(process.env.PORT ?? '5175', 10);
const HOST = process.env.HOST ?? '0.0.0.0';

const ctx = await context({
  entryPoints: [path.join(ROOT, 'src/main.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  outfile: path.join(ROOT, 'dist/main.js'),
  sourcemap: true,
  logLevel: 'info',
});

await ctx.watch();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.mjs':  'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map':  'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.ttf':  'font/ttf',
  '.otf':  'font/otf',
};

function safeJoin(base, p) {
  const resolved = path.resolve(base, '.' + p);
  // Prevent path traversal.
  if (!resolved.startsWith(base)) return null;
  return resolved;
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);

  let target = safeJoin(ROOT, pathname === '/' ? '/index.html' : pathname);
  if (!target) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  // Real file? Serve it. Directory? Try index.html inside.
  let stat = null;
  try { stat = fs.statSync(target); } catch {}

  const ext = path.extname(target);

  // SPA fallback: extensionless URL or missing file → index.html
  if (!stat) {
    if (ext === '') {
      target = path.join(ROOT, 'index.html');
      stat = fs.statSync(target);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
  } else if (stat.isDirectory()) {
    target = path.join(target, 'index.html');
    try { stat = fs.statSync(target); } catch {
      res.writeHead(404); res.end('Not found'); return;
    }
  }

  const mime = MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(target).pipe(res);
}).listen(PORT, HOST, () => {
  console.log(`Shop dev server: http://localhost:${PORT}`);
  console.log('SPA fallback active — refresh on any route works.');
});

process.on('SIGINT', async () => {
  await ctx.dispose();
  process.exit(0);
});
