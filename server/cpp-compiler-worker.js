/**
 * Persistent worker that compiles C++ with Clang/LLD compiled to WebAssembly.
 * The compiler itself runs inside a virtual, in-memory filesystem: it only sees main.cpp.
 */
import { parentPort } from 'node:worker_threads';
import { runClang } from '@yowasp/clang';

const decoder = new TextDecoder();

const FLAGS = [
  'clang++', '-std=c++17', '-O1', '-fno-exceptions', '-fno-color-diagnostics',
  '-Wall', '-Wno-unused-variable', '-Wno-unused-but-set-variable',
  // 64 MB memory cap and a 1 MB stack for the user program.
  '-Wl,--max-memory=67108864', '-Wl,-z,stack-size=1048576',
  'main.cpp', '-o', 'main.wasm'
];

async function compile(code) {
  let diagnostics = '';
  const collect = (bytes) => { if (bytes && diagnostics.length < 64 * 1024) diagnostics += decoder.decode(bytes); };
  try {
    const files = await runClang(FLAGS, { 'main.cpp': code }, { stdout: collect, stderr: collect });
    const wasm = files && files['main.wasm'];
    if (!(wasm instanceof Uint8Array)) return { ok: false, diagnostics: diagnostics || 'Compilation failed.' };
    return { ok: true, wasm, diagnostics };
  } catch (e) {
    return { ok: false, diagnostics: diagnostics || String((e && e.message) || e) };
  }
}

// Warm up: load the compiler once so the first real request is fast.
compile('int main(){return 0;}').then(() => parentPort.postMessage({ ready: true }));

parentPort.on('message', async ({ id, code }) => {
  const r = await compile(code);
  parentPort.postMessage({ id, ...r }, r.wasm ? [r.wasm.buffer] : []);
});
