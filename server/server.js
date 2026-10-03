/**
 * Error Explanation Assistant — backend server.
 *
 *  - Serves the static website (only whitelisted folders, with HTTP Range support).
 *  - POST /api/run executes C++ programs in an isolated environment:
 *      compile: real Clang/LLVM compiled to WebAssembly (@yowasp/clang), in a worker thread
 *      run:     the program is compiled to WebAssembly (wasm32-wasi) and executed in a
 *               short-lived worker with an in-memory WASI shim. It has NO filesystem,
 *               NO network, NO environment variables and NO way to spawn processes.
 *    Limits: request size, code size, stdin size, compile/run timeouts, 64 MB program memory,
 *    output size cap, concurrency limit and a per-IP rate limit.
 *
 * Python, JavaScript, Java, HTML and CSS run inside the user's browser sandbox (see assets/js/runtime.js).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';

export const LIMITS = {
  bodyBytes: 200 * 1024,
  codeChars: 64 * 1024,
  stdinChars: 16 * 1024,
  compileMs: 45000,
  runMs: 5000,
  outputBytes: 64 * 1024,
  maxQueue: 8,
  ratePerMinute: 30
};

/* ------------------------------------------------------------------ *
 * Static files
 * ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.zip': 'application/zip', '.jar': 'application/java-archive', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json'
};
const PUBLIC_FILES = new Set(['/index.html', '/program.html', '/about.html', '/manifest.webmanifest', '/sw.js']);
const PUBLIC_DIRS = ['/assets/'];
// Pyodide is served from node_modules so Python works without a third-party CDN.
const ALIASES = { '/vendor/pyodide/': path.join(ROOT, 'node_modules', 'pyodide') };

function resolveStatic(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p === '/') p = '/index.html';
  for (const [prefix, dir] of Object.entries(ALIASES)) {
    if (p.startsWith(prefix)) {
      const file = path.resolve(dir, '.' + p.slice(prefix.length - 1));
      return file.startsWith(dir + path.sep) ? file : null;
    }
  }
  if (!PUBLIC_FILES.has(p) && !PUBLIC_DIRS.some((d) => p.startsWith(d))) return null;
  const file = path.resolve(ROOT, '.' + p);
  return file.startsWith(ROOT + path.sep) ? file : null;
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  const file = resolveStatic(url.pathname);
  if (!file) return sendText(res, 404, 'Not found');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendText(res, 404, 'Not found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', file.includes('node_modules') || file.endsWith('.jar') ? 'public, max-age=86400' : 'no-cache');
    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range) {
      let start = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]);
      let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : st.size - 1;
      end = Math.min(end, st.size - 1);
      if (!(start >= 0 && start <= end)) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

function sendText(res, code, text) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

/* ------------------------------------------------------------------ *
 * C++ execution
 * ------------------------------------------------------------------ */
let compiler = null;       // persistent worker that keeps Clang loaded
let compilerReady = null;
let jobId = 0;
const pending = new Map();

function startCompiler() {
  compiler = new Worker(new URL('./cpp-compiler-worker.js', import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: 1024 }
  });
  compilerReady = new Promise((resolve) => {
    compiler.once('message', (m) => { if (m && m.ready) resolve(); });
  });
  compiler.on('message', (m) => {
    if (!m || m.ready) return;
    const p = pending.get(m.id);
    if (p) { pending.delete(m.id); clearTimeout(p.timer); p.resolve(m); }
  });
  compiler.on('error', (e) => failAll('Compiler crashed: ' + e.message));
  compiler.on('exit', () => { compiler = null; failAll('Compiler stopped unexpectedly.'); });
}
function failAll(msg) {
  for (const [id, p] of pending) { clearTimeout(p.timer); p.resolve({ id, ok: false, internal: msg }); }
  pending.clear();
}

async function compileCpp(code) {
  if (!compiler) startCompiler();
  await compilerReady;
  const id = ++jobId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      // A stuck compile: restart the worker so later requests still work.
      if (compiler) compiler.terminate();
      resolve({ id, ok: false, timeout: true });
    }, LIMITS.compileMs);
    pending.set(id, { resolve, timer });
    compiler.postMessage({ id, code });
  });
}

function runWasm(wasm, stdin) {
  return new Promise((resolve) => {
    const started = Date.now();
    const w = new Worker(new URL('./cpp-run-worker.js', import.meta.url), {
      workerData: { wasm, stdin, outputBytes: LIMITS.outputBytes },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
      env: {}, argv: [], stdout: true, stderr: true
    });
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); w.terminate(); resolve({ ...r, timeMs: Date.now() - started }); };
    const timer = setTimeout(() => finish({ timeout: true, stdout: '', stderr: '' }), LIMITS.runMs);
    w.on('message', (m) => finish(m));
    w.on('error', (e) => finish({ crashed: true, stdout: '', stderr: '', trap: String(e && e.message || e) }));
    w.on('exit', () => finish({ crashed: true, stdout: '', stderr: '', trap: 'The program stopped unexpectedly.' }));
  });
}

let active = 0;
const queue = [];
function withSlot(fn) {
  return new Promise((resolve, reject) => {
    const go = async () => {
      active++;
      try { resolve(await fn()); } catch (e) { reject(e); } finally {
        active--;
        const next = queue.shift();
        if (next) next();
      }
    };
    if (active < 1) go();
    else if (queue.length >= LIMITS.maxQueue) reject(Object.assign(new Error('busy'), { busy: true }));
    else queue.push(go);
  });
}

export async function executeCpp(code, stdin) {
  const t0 = Date.now();
  const c = await compileCpp(code);
  if (c.timeout) return { status: 'error', phase: 'compile', stderr: 'Compilation took too long and was stopped.', timeout: true, timeMs: Date.now() - t0 };
  if (c.internal) return { status: 'unavailable', reason: c.internal };
  if (!c.ok) return { status: 'error', phase: 'compile', stderr: c.diagnostics || 'Compilation failed.', exitCode: 1, timeMs: Date.now() - t0 };
  const r = await runWasm(c.wasm, stdin);
  const base = { stdout: r.stdout || '', stderr: r.stderr || '', compileWarnings: c.diagnostics || '', truncated: !!r.truncated, timeMs: r.timeMs };
  if (r.timeout) return { ...base, status: 'error', phase: 'runtime', timeout: true, exitCode: null };
  if (r.trap || r.crashed) return { ...base, status: 'error', phase: 'runtime', trap: r.trap || 'crashed', exitCode: null };
  if (r.exitCode !== 0) return { ...base, status: 'error', phase: 'runtime', exitCode: r.exitCode };
  return { ...base, status: 'success', exitCode: 0 };
}

/* ------------------------------------------------------------------ *
 * API
 * ------------------------------------------------------------------ */
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  return list.length > LIMITS.ratePerMinute;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > LIMITS.bodyBytes) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('bad json'), { code: 400 })); }
    });
    req.on('error', reject);
  });
}

async function handleRun(req, res) {
  if ((req.headers['content-type'] || '').split(';')[0] !== 'application/json') return sendJson(res, 415, { error: 'Send JSON.' });
  const ip = req.socket.remoteAddress || '?';
  if (rateLimited(ip)) return sendJson(res, 429, { error: 'Too many runs. Please wait a minute and try again.' });
  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, e.code || 400, { error: e.code === 413 ? 'Program is too large.' : 'Invalid request.' }); }
  const { language, code, stdin = '' } = body || {};
  if (language !== 'cpp') return sendJson(res, 400, { error: 'This server only runs C++. Other languages run in your browser.' });
  if (typeof code !== 'string' || !code.trim()) return sendJson(res, 400, { error: 'No code was sent.' });
  if (code.length > LIMITS.codeChars) return sendJson(res, 413, { error: 'Program is too large (max 64 KB).' });
  if (typeof stdin !== 'string' || stdin.length > LIMITS.stdinChars) return sendJson(res, 413, { error: 'Program input is too large (max 16 KB).' });
  try {
    const result = await withSlot(() => executeCpp(code, stdin));
    sendJson(res, 200, result);
  } catch (e) {
    if (e.busy) return sendJson(res, 503, { error: 'The server is busy running other programs. Try again in a few seconds.' });
    console.error(e);
    sendJson(res, 500, { error: 'Internal error while running the program.' });
  }
}

export function createServer() {
  return http.createServer((req, res) => {
    securityHeaders(res);
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, languages: ['cpp'], limits: { runMs: LIMITS.runMs, outputBytes: LIMITS.outputBytes } });
    }
    if (url.pathname === '/api/run') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
      return handleRun(req, res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
    serveStatic(req, res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, HOST, () => {
    console.log(`Error Explanation Assistant running at http://${HOST === '0.0.0.0' || HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}`);
  });
  startCompiler(); // warm up Clang so the first C++ run is faster
}
