/* JavaScript runner: executes the program inside a dedicated Web Worker (no DOM, no access to the
 * page). console.* is captured; prompt() reads from the "Program input" box; the page terminates
 * the worker if the program runs past the time limit. */
const OUTPUT_LIMIT = 64 * 1024;
let out = [], size = 0, truncated = false, userUrl = '', reported = false;
let pendingTimers = 0, finished = false, syncDone = false, id = 0, started = 0, stdinLines = [];

function fmt(v, depth, seen) {
  depth = depth || 0; seen = seen || new Set();
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v) + (typeof v === 'bigint' ? 'n' : '');
  if (typeof v === 'symbol') return v.toString();
  if (typeof v === 'function') return '[Function: ' + (v.name || 'anonymous') + ']';
  if (v instanceof Error) return v.stack ? v.name + ': ' + v.message : String(v);
  if (seen.has(v)) return '[Circular]';
  if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
  seen.add(v);
  let s;
  if (Array.isArray(v)) s = '[ ' + v.map((x) => fmt(x, depth + 1, seen)).join(', ') + ' ]';
  else if (v instanceof Map) s = 'Map(' + v.size + ') { ' + Array.from(v).map(([k, x]) => fmt(k, depth + 1, seen) + ' => ' + fmt(x, depth + 1, seen)).join(', ') + ' }';
  else if (v instanceof Set) s = 'Set(' + v.size + ') { ' + Array.from(v).map((x) => fmt(x, depth + 1, seen)).join(', ') + ' }';
  else if (v instanceof Date) s = v.toISOString();
  else {
    const keys = Object.keys(v);
    const name = v.constructor && v.constructor.name && v.constructor.name !== 'Object' ? v.constructor.name + ' ' : '';
    s = name + (keys.length ? '{ ' + keys.map((k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + fmt(v[k], depth + 1, seen)).join(', ') + ' }' : '{}');
  }
  seen.delete(v);
  return s;
}

function emit(level, args) {
  if (truncated) return;
  let text = Array.prototype.map.call(args, (a) => fmt(a)).join(' ');
  if (size + text.length > OUTPUT_LIMIT) { text = text.slice(0, OUTPUT_LIMIT - size); truncated = true; }
  size += text.length + 1;
  out.push({ level, text });
}
const con = {};
['log', 'info', 'debug'].forEach((k) => { con[k] = function () { emit('log', arguments); }; });
con.warn = function () { emit('warn', arguments); };
con.error = function () { emit('error', arguments); };
con.table = function (d) { emit('log', [d]); };
con.dir = function (d) { emit('log', [d]); };
con.assert = function (c) { if (!c) emit('error', ['Assertion failed:'].concat(Array.prototype.slice.call(arguments, 1))); };
con.clear = function () { out = []; };
con.group = con.groupCollapsed = con.groupEnd = con.time = con.timeEnd = con.count = function () {};
self.console = con;

self.prompt = function (msg) {
  if (msg != null) emit('log', [String(msg)]);
  return stdinLines.length ? stdinLines.shift() : null;
};
self.alert = function (msg) { emit('log', [String(msg)]); };
self.confirm = function (msg) { emit('log', [String(msg)]); return true; };

// Track timers so we know when an async program has finished.
const nativeSetTimeout = self.setTimeout, nativeClearTimeout = self.clearTimeout;
const nativeSetInterval = self.setInterval, nativeClearInterval = self.clearInterval;
const live = new Set();
self.setTimeout = function (fn, ms) {
  const args = Array.prototype.slice.call(arguments, 2);
  const h = nativeSetTimeout(() => { live.delete(h); pendingTimers = live.size; try { typeof fn === 'function' ? fn.apply(null, args) : 0; } finally { check(); } }, ms);
  live.add(h); pendingTimers = live.size;
  return h;
};
self.clearTimeout = function (h) { live.delete(h); pendingTimers = live.size; nativeClearTimeout(h); check(); };
self.setInterval = function (fn, ms) {
  const args = Array.prototype.slice.call(arguments, 2);
  const h = nativeSetInterval(() => { try { fn.apply(null, args); } finally { check(); } }, ms);
  live.add(h); pendingTimers = live.size;
  return h;
};
self.clearInterval = function (h) { live.delete(h); pendingTimers = live.size; nativeClearInterval(h); check(); };

function locate(stack) {
  const re = new RegExp(userUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+):(\\d+)');
  const m = re.exec(String(stack || ''));
  return m ? { line: +m[1], col: +m[2] } : {};
}
function done(error) {
  if (finished) return;
  finished = true;
  self.postMessage({
    id, status: error ? 'error' : 'success', phase: error ? 'runtime' : undefined, output: out, truncated,
    error, timeMs: Math.round(performance.now() - started)
  });
}
function check() {
  if (!syncDone || finished) return;
  // Give pending promise callbacks a chance to run before declaring the program finished.
  nativeSetTimeout(() => { if (live.size === 0) done(null); }, 0);
}
function report(err, fallback) {
  if (reported) return;
  reported = true;
  const e = err || {};
  const where = Object.assign({}, fallback || {}, locate(e.stack));
  done({ name: e.name || 'Error', message: e.message != null ? String(e.message) : String(err), line: where.line, col: where.col });
}

self.addEventListener('error', (ev) => {
  ev.preventDefault();
  report(ev.error || { name: 'Error', message: ev.message }, { line: ev.lineno, col: ev.colno });
});
self.addEventListener('unhandledrejection', (ev) => {
  ev.preventDefault();
  const r = ev.reason;
  report(r instanceof Error ? r : { name: 'Uncaught (in promise)', message: fmt(r) });
});

self.onmessage = (e) => {
  id = e.data.id;
  stdinLines = String(e.data.stdin || '').split(/\r?\n/);
  if (stdinLines.length && stdinLines[stdinLines.length - 1] === '') stdinLines.pop();
  userUrl = URL.createObjectURL(new Blob([e.data.code],{ type: 'text/javascript' }));
  started = performance.now();
  try {
    importScripts(userUrl);
  } catch (err) {
    report(err);
  }
  syncDone = true;
  check();
};
