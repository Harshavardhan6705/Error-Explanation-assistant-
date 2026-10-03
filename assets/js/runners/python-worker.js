/* Python runner: real CPython (Pyodide, WebAssembly) inside a Web Worker.
 * The worker is terminated by the page if a program runs past the time limit. */
import { loadPyodide } from '/vendor/pyodide/pyodide.mjs';

const OUTPUT_LIMIT = 64 * 1024;
let pyodide = null;
const ready = loadPyodide({ indexURL: '/vendor/pyodide/' })
  .then((p) => { pyodide = p; self.postMessage({ type: 'ready', version: p.version }); })
  .catch((e) => { self.postMessage({ type: 'load-error', message: String((e && e.message) || e) }); });

self.onmessage = async (e) => {
  const { id, code, stdin } = e.data;
  await ready;
  if (!pyodide) return self.postMessage({ id, type: 'result', status: 'unavailable', reason: 'The Python runtime could not be loaded.' });

  let stdout = '', stderr = '', size = 0, truncated = false;
  const push = (text, isErr) => {
    if (truncated) return;
    if (size + text.length > OUTPUT_LIMIT) { text = text.slice(0, OUTPUT_LIMIT - size); truncated = true; }
    size += text.length;
    if (isErr) stderr += text; else stdout += text;
  };
  const decoder = new TextDecoder();
  pyodide.setStdout({ write: (buf) => { push(decoder.decode(buf)); return buf.length; } });
  pyodide.setStderr({ write: (buf) => { push(decoder.decode(buf), true); return buf.length; } });
  // Everything typed in the "Program input" box; when it runs out, input() raises EOFError like real Python.
  let given = !stdin;
  pyodide.setStdin({ stdin: () => { if (given) return undefined; given = true; return stdin.endsWith('\n') ? stdin : stdin + '\n'; }, autoEOF: true });

  const started = performance.now();
  const ns = pyodide.globals.get('dict')();
  ns.set('__name__', '__main__');
  try {
    pyodide.runPython(code, { globals: ns, filename: 'main.py' });
    self.postMessage({ id, type: 'result', status: 'success', stdout, stderr, truncated, timeMs: Math.round(performance.now() - started) });
  } catch (err) {
    const message = String((err && err.message) || err);
    self.postMessage({
      id, type: 'result', status: 'error', phase: 'runtime', stdout, stderr, truncated,
      errorType: err && err.type, traceback: message, timeMs: Math.round(performance.now() - started)
    });
  } finally {
    try { ns.destroy(); } catch (x) { /* ignore */ }
  }
};
