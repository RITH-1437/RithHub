#!/usr/bin/env node
// RithHub real-time sync server.
// Serves the static dashboard over HTTP and syncs monitoring state over WebSocket.
// Run: node scripts/ws-server.mjs   (or: npm start / npm run dev)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

let WebSocketServer;
try {
  ({ WebSocketServer } = await import('ws'));
} catch {
  console.error('Missing dependency "ws". Run `npm install` inside rithhub-dashboard first.');
  process.exit(1);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const STATE_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(STATE_DIR, 'monitoring-state.json');
const PROJECTS_FILE = path.join(ROOT, 'projects.json');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const TEXT = /\.(html|css|js|mjs|json|svg|txt|xml)$/i;

function normalizeState(next) {
  if (!next || typeof next !== 'object') return null;
  return {
    version: 1,
    customProjects: Array.isArray(next.customProjects) ? next.customProjects : [],
    overrides: next.overrides && typeof next.overrides === 'object' ? next.overrides : {},
    activities: Array.isArray(next.activities) ? next.activities : [],
    acknowledgedAlerts: Array.isArray(next.acknowledgedAlerts) ? next.acknowledgedAlerts : [],
    demoSeeded: Boolean(next.demoSeeded),
    demoCleared: Boolean(next.demoCleared),
  };
}

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return normalizeState(parsed?.state ?? parsed);
  } catch {
    return null;
  }
}

let state = loadState();
let stateUpdatedAt = state ? new Date().toISOString() : '';
let saveTimer = 0;

function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(STATE_DIR, { recursive: true });
      const tmp = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ state, updatedAt: stateUpdatedAt }, null, 2));
      fs.renameSync(tmp, STATE_FILE);
    } catch (err) {
      console.error(`Could not save sync state: ${err.message}`);
    }
  }, 200);
}

// ---------- Static HTTP server ----------
const server = http.createServer((req, res) => {
  let url;
  try {
    url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad Request');
    return;
  }
  const file = path.join(ROOT, url.endsWith('/') ? `${url}index.html` : url);
  const resolved = path.resolve(file);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
    return;
  }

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
    const headers = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
    };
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

// ---------- WebSocket sync ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 10 * 1024 * 1024 });

function snapshot() {
  return state
    ? JSON.stringify({ type: 'state', state, updatedAt: stateUpdatedAt })
    : JSON.stringify({ type: 'empty' });
}

function broadcast(payload, except) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client === except || client.readyState !== 1) continue;
    try { client.send(data); } catch { /* isolated per client */ }
  }
}

let nextConnectionId = 1;

function presencePayload() {
  const unique = new Map();
  for (const client of wss.clients) {
    if (client.readyState !== 1 || !client.meta) continue;
    const meta = client.meta;
    const key = meta.clientId || `anon-${meta.id}`;
    const entry = { clientId: meta.clientId, name: meta.name, connectedAt: meta.connectedAt };
    const previous = unique.get(key);
    if (!previous || entry.connectedAt >= previous.connectedAt) unique.set(key, entry);
  }
  const clients = [...unique.values()].sort((a, b) => a.connectedAt - b.connectedAt);
  return { type: 'presence', count: clients.length, clients };
}

function broadcastPresence(except) {
  broadcast(presencePayload(), except);
}

wss.on('connection', (ws) => {
  ws.meta = { id: nextConnectionId++, clientId: '', name: 'Unknown device', connectedAt: Date.now() };
  ws.send(snapshot());
  ws.send(JSON.stringify(presencePayload()));
  broadcastPresence(ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg?.type === 'state') {
      const next = normalizeState(msg.state);
      if (!next) return;
      state = next;
      stateUpdatedAt = new Date().toISOString();
      saveState();
      broadcast({ type: 'state', state, updatedAt: stateUpdatedAt, origin: msg.origin }, ws);
    } else if (msg?.type === 'request') {
      ws.send(snapshot());
    } else if (msg?.type === 'hello') {
      ws.meta.clientId = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : '';
      const name = typeof msg.name === 'string' ? msg.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) : '';
      ws.meta.name = name || 'Unknown device';
      broadcastPresence();
    }
  });

  ws.on('close', () => { broadcastPresence(); });
  ws.on('error', () => { /* connection-level errors are non-fatal */ });
});

// Broadcast a baseline refresh whenever projects.json changes on disk
// (for example after running `npm run sync` or editing the file in VS Code).
let baselineTimer = 0;
try {
  fs.watch(ROOT, (event, filename) => {
    const name = filename ? filename.toString() : '';
    if (name !== 'projects.json') return;
    clearTimeout(baselineTimer);
    baselineTimer = setTimeout(() => {
      broadcast({ type: 'baseline', updatedAt: new Date().toISOString() });
      console.log('projects.json changed → clients refreshing baseline');
    }, 300);
  });
} catch (err) {
  console.warn(`projects.json watcher unavailable: ${err.message}`);
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other server or set PORT=5174.`);
  } else {
    console.error(`Server error: ${err.message}`);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`RithHub dashboard + live sync → http://${HOST}:${PORT}`);
  console.log(`WebSocket endpoint           → ws://${HOST}:${PORT}/ws`);
  console.log(`Sync state                   → ${path.relative(ROOT, STATE_FILE)}`);
});

function shutdown() {
  clearTimeout(saveTimer);
  try { if (state) saveState(); } catch { /* ignore */ }
  for (const client of wss.clients) {
    try { client.close(1001, 'Server shutting down'); } catch { /* ignore */ }
  }
  wss.close(() => server.close(() => process.exit(0)));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
