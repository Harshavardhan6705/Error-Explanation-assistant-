/**
 * Short-lived worker that runs one compiled C++ program (WebAssembly + WASI).
 *
 * Isolation: the program is a WebAssembly module, so it can only do what its imports allow.
 * It receives an in-memory WASI shim with stdin/stdout/stderr only — no preopened directories
 * (no filesystem), no environment variables, no sockets and no process spawning.
 * The parent terminates this worker after the time limit.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { WASI, File, OpenFile, ConsoleStdout } from '@bjorn3/browser_wasi_shim';

const { wasm, stdin, outputBytes } = workerData;
const decoder = new TextDecoder();
let stdout = '', stderr = '', used = 0, truncated = false;

function sink(isErr) {
  return new ConsoleStdout((bytes) => {
    if (truncated) return;
    if (used + bytes.length > outputBytes) {
      bytes = bytes.slice(0, Math.max(0, outputBytes - used));
      truncated = true;
    }
    used += bytes.length;
    const text = decoder.decode(bytes, { stream: true });
    if (isErr) stderr += text; else stdout += text;
  });
}

function trapMessage(e) {
  const m = String((e && e.message) || e);
  if (/divide by zero|integer divide/i.test(m)) return 'integer divide by zero';
  if (/out of bounds memory access/i.test(m)) return 'out of bounds memory access';
  if (/call stack|stack overflow|Maximum call stack/i.test(m)) return 'stack overflow';
  if (/unreachable/i.test(m)) return 'unreachable (program aborted)';
  if (/integer overflow/i.test(m)) return 'integer overflow';
  if (/memory/i.test(m)) return 'out of memory';
  return m;
}

(async () => {
  const fds = [new OpenFile(new File(new TextEncoder().encode(stdin || ''))), sink(false), sink(true)];
  const wasi = new WASI(['main'], [], fds, { debug: false });
  try {
    const module = await WebAssembly.compile(wasm);
    const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport });
    const exitCode = wasi.start(instance);
    parentPort.postMessage({ exitCode, stdout, stderr, truncated });
  } catch (e) {
    parentPort.postMessage({ trap: trapMessage(e), stdout, stderr, truncated });
  }
})();
