#!/usr/bin/env node
// npm run dev → tiny static server for local preview (fetch() doesn't work from file://).
// No dependencies. Gzips text responses and sets Vary: Accept-Encoding.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const TEXT = /\.(html|css|js|json|svg|txt|xml)$/i;

const server = http.createServer((req, res) => {
  let url;
  try {
    url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (err) {
    if (err instanceof URIError || err instanceof TypeError) {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad Request');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Internal Server Error');
    return;
  }
  const file = path.join(ROOT, url.endsWith('/') ? `${url}index.html` : url);
  const resolved = path.resolve(file);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(resolved, (err, buf) => {
    if (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      } else if (err.code === 'EACCES') {
        res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Internal Server Error');
      }
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const headers = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
    if (TEXT.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      zlib.gzip(buf, { level: 6 }, (gzErr, gz) => {
        if (gzErr) { res.writeHead(200, headers).end(buf); return; }
        res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' }).end(gz);
      });
    } else {
      res.writeHead(200, headers).end(buf);
    }
  });
});

server.on('error', (err) => {
  console.error(`Server error: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => console.log(`RithHub dashboard → http://127.0.0.1:${PORT}`));
