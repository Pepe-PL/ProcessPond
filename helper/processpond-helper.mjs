#!/usr/bin/env node
/*
 * ProcessPond helper: sends the real process list to the wallpaper over a local WebSocket.
 * No dependencies (Node 18+ and the PowerShell that comes with Windows).
 *
 * Usage:  node helper/processpond-helper.mjs [port]
 *
 * Privacy: it listens on 127.0.0.1 only, and accepts only local pages (see originAllowed),
 * so a website open in your browser cannot read the list. Nothing is stored or sent elsewhere.
 * While no wallpaper is connected (or it is paused) no process data is collected.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createClassifier } from './classify.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.argv[2]) || 17865; // keep in sync with wallpaper/js/data/ws-source.js
const INTERVAL_MS = 2000;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const log = (...args) => console.log(new Date().toLocaleTimeString(), ...args);

// ------------------------------------------------------------------ who may connect
/**
 * Browsers always send the page's origin with a WebSocket request and pages cannot fake it.
 *   https://<hash>.localhost   Lively (WebView2)
 *   localfolder://...          Lively (CefSharp)
 *   file://                    index.html opened from disk
 *   http://localhost:8787      tools/serve.mjs
 * "null" (e.g. a sandboxed frame on any website) and everything else is refused.
 */
function originAllowed(origin) {
  if (!origin) return false;
  if (origin === 'file://' || origin.startsWith('localfolder://')) return true;
  let host;
  try { host = new URL(origin).hostname; } catch { return false; }
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
}

// ------------------------------------------------------------------ process list
let collector = null;
let waiting = false; // a snapshot was requested and has not arrived yet
const classify = createClassifier();

function startCollector() {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  const child = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'collector.ps1')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => {}); // the exit handler deals with it
  child.stderr.on('data', (d) => log('collector:', String(d).trim()));
  child.on('error', (e) => log('collector could not start:', e.message));
  child.on('close', (code) => {
    log('collector ended, code', code);
    if (collector === child) { collector = null; waiting = false; } // the next poll starts a new one
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    waiting = false;
    let raw;
    try { raw = JSON.parse(line); } catch { log('collector sent a broken line'); return; }
    broadcast(raw);
  });
  collector = child;
}

let cpuBefore = null;
/** Total CPU load 0..1 since the previous call. */
function cpuLoad() {
  let idle = 0, total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  const before = cpuBefore;
  cpuBefore = { idle, total };
  if (!before || total <= before.total) return undefined;
  return Math.round((1 - (idle - before.idle) / (total - before.total)) * 1000) / 1000;
}

let timer = null;
function poll() {
  if (waiting) return;
  if (!collector) startCollector();
  waiting = true;
  collector.stdin.write('\n');
}
function updatePolling() {
  if (clients.size && !timer) {
    cpuLoad();
    timer = setInterval(poll, INTERVAL_MS);
    poll();
  } else if (!clients.size && timer) {
    clearInterval(timer);
    timer = null;
  }
}

// ------------------------------------------------------------------ WebSocket (send only)
const clients = new Set();

function textFrame(text) {
  const body = Buffer.from(text);
  let head;
  if (body.length < 126) {
    head = Buffer.from([0x81, body.length]);
  } else if (body.length < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x81; head[1] = 126;
    head.writeUInt16BE(body.length, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81; head[1] = 127;
    head.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([head, body]);
}

function broadcast(raw) {
  if (!clients.size) return;
  const time = Date.now();
  const frame = textFrame(JSON.stringify({ type: 'snapshot', time, cpu: cpuLoad(), processes: classify(raw, time) }));
  for (const socket of clients) {
    if (socket.writableLength < 1 << 20) socket.write(frame); // skip a client that is not reading
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain' }).end('ProcessPond helper: WebSocket only\n');
});

server.on('upgrade', (req, socket) => {
  const { origin } = req.headers;
  const key = req.headers['sec-websocket-key'];
  socket.on('error', () => socket.destroy());
  if (!key || !originAllowed(origin)) {
    log('refused a connection from', origin || '(no origin)');
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  clients.add(socket);
  log('wallpaper connected:', origin);
  updatePolling();

  // The wallpaper never sends messages, so the only frame that can arrive is "close".
  socket.on('data', (d) => { if ((d[0] & 0x0f) === 8) socket.end(Buffer.from([0x88, 0])); });
  socket.on('end', () => socket.end());
  socket.on('close', () => {
    clients.delete(socket);
    log('wallpaper disconnected');
    updatePolling();
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is taken - the helper is probably already running.`);
  else console.error(e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => log(`ProcessPond helper: ws://${HOST}:${PORT} (Ctrl+C stops it)`));
