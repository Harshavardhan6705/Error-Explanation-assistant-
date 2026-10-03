/* Error Explanation Assistant — real program execution.
 *
 *   Python      CPython (Pyodide/WebAssembly) in a Web Worker            — browser sandbox
 *   JavaScript  dedicated Web Worker, no DOM or page access               — browser sandbox
 *   Java        OpenJDK javac + JVM (CheerpJ/WebAssembly)                 — browser sandbox
 *   C++         backend API: Clang→WebAssembly, run with an in-memory WASI shim (server/)
 *   HTML / CSS  rendered by the Program page in a sandboxed <iframe>
 *
 * Every runner resolves to the same shape:
 *   { status: 'success' | 'error' | 'unavailable', stdout, stderr, phase: 'compile'|'runtime',
 *     raw, error?, timeout?, truncated?, exitCode?, timeMs?, reason?, consoleLines? }
 */
(function (root) {
  'use strict';

  const LIMIT_MS = 5000;
  const PY_LIMIT_MS = 10000;
  const R = (root.EEARuntime = {});

  /* ---------------- Python ---------------- */
  let pyWorker = null, pyReady = null, pyJob = 0;
  function startPython() {
    pyWorker = new Worker('assets/js/runners/python-worker.js', { type: 'module' });
    pyReady = new Promise((resolve, reject) => {
      const onMsg = (e) => {
        if (e.data.type === 'ready') { pyWorker.removeEventListener('message', onMsg); resolve(); }
        if (e.data.type === 'load-error') { pyWorker.removeEventListener('message', onMsg); reject(new Error(e.data.message)); }
      };
      pyWorker.addEventListener('message', onMsg);
      pyWorker.addEventListener('error', (e) => reject(new Error(e.message || 'Python worker failed to start')));
    });
    pyReady.catch(() => { pyWorker = null; });
  }
  R.preload = function (lang) {
    try {
      if (lang === 'python' && !pyWorker) startPython();
      if (lang === 'java') loadCheerpJ().catch(() => {});
    } catch (e) { /* preloading is optional */ }
  };

  R.runPython = async function (code, stdin, onStatus) {
    if (!pyWorker) startPython();
    onStatus('Loading the Python runtime…');
    try { await pyReady; } catch (e) {
      return { status: 'unavailable', reason: 'The Python runtime (Pyodide) could not be loaded: ' + e.message + '. Make sure the site is opened through the project server (npm start).' };
    }
    onStatus('Running your Python program…');
    const id = ++pyJob, w = pyWorker;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        w.terminate(); pyWorker = null;  // a fresh interpreter is started for the next run
        resolve({ status: 'error', phase: 'runtime', timeout: true, stdout: '', stderr: '', raw: 'Time limit exceeded (' + PY_LIMIT_MS / 1000 + ' s)' });
      }, PY_LIMIT_MS);
      const onMsg = (e) => {
        if (e.data.id !== id || e.data.type !== 'result') return;
        clearTimeout(timer);
        w.removeEventListener('message', onMsg);
        const d = e.data;
        if (d.status === 'error') resolve({ status: 'error', phase: 'runtime', stdout: d.stdout, stderr: d.stderr, raw: cleanTraceback(d.traceback), errorType: d.errorType, truncated: d.truncated, timeMs: d.timeMs });
        else resolve(d);
      };
      w.addEventListener('message', onMsg);
      w.postMessage({ id, code, stdin });
    });
  };
  /** Keep only the user's frames in a Pyodide traceback. */
  function cleanTraceback(tb) {
    const lines = String(tb || '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^\s+File "(?!main\.py|<exec>|<string>)/.test(l)) { i++; while (i < lines.length && /^\s{4,}/.test(lines[i]) && !/^\s+File /.test(lines[i])) i++; i--; continue; }
      out.push(l.replace('"<exec>"', '"main.py"'));
    }
    return out.join('\n').trim();
  }

  /* ---------------- JavaScript ---------------- */
  /**
   * Workers report syntax errors without a line number. To get the browser's real message and line,
   * parse the code (never run it) inside a sandboxed iframe: it is wrapped in a function that is not called.
   */
  function syntaxCheck(code) {
    return new Promise((resolve) => {
      const token = Math.random().toString(36).slice(2);
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts');
      f.style.display = 'none';
      const done = (v) => { window.removeEventListener('message', onMsg); f.remove(); clearTimeout(t); resolve(v); };
      const onMsg = (e) => { if (e.source === f.contentWindow && e.data && e.data.t === token) done(e.data.err || null); };
      const t = setTimeout(() => done(null), 3000);
      window.addEventListener('message', onMsg);
      const safe = code.replace(/<\/script/gi, '<\\/script');
      f.srcdoc = '<script>var R=null;addEventListener("error",function(e){R={message:e.message,line:e.lineno,col:e.colno}});<\/script>' +
        '<script>function __eea_check__(){' + safe + '\n}<\/script>' +
        '<script>parent.postMessage({t:' + JSON.stringify(token) + ',err:R},"*")<\/script>';
      document.body.appendChild(f);
    });
  }

  R.runJavaScript = async function (code, stdin, onStatus) {
    const r = await runJsWorker(code, stdin, onStatus);
    if (r.status === 'error' && r.error && r.error.name === 'SyntaxError') {
      const s = await syntaxCheck(code);
      const msg = (s && s.message ? s.message : r.error.message).replace(/^Uncaught /, '').replace(/^SyntaxError: /, '').replace(/^Failed to execute 'importScripts' on 'WorkerGlobalScope': /, '');
      r.error = { name: 'SyntaxError', message: msg, line: s && s.line || r.error.line, col: s && s.col || r.error.col };
      r.raw = 'Uncaught SyntaxError: ' + msg + (r.error.line ? '\n    at main.js:' + r.error.line + (r.error.col ? ':' + r.error.col : '') : '');
    }
    return r;
  };
  function runJsWorker(code, stdin, onStatus) {
    onStatus('Running your JavaScript program…');
    return new Promise((resolve) => {
      let w;
      try { w = new Worker('assets/js/runners/js-worker.js'); } catch (e) {
        return resolve({ status: 'unavailable', reason: 'This browser could not start a sandboxed worker: ' + e.message });
      }
      const timer = setTimeout(() => {
        w.terminate();
        resolve({ status: 'error', phase: 'runtime', timeout: true, stdout: '', stderr: '', raw: 'Time limit exceeded (' + LIMIT_MS / 1000 + ' s)' });
      }, LIMIT_MS);
      w.onmessage = (e) => {
        clearTimeout(timer);
        w.terminate();
        const d = e.data;
        const lines = d.output || [];
        const stdout = lines.map((l) => l.text).join('\n') + (lines.length ? '\n' : '');
        const base = { stdout, stderr: '', consoleLines: lines, truncated: d.truncated, timeMs: d.timeMs };
        if (d.status === 'error') {
          resolve(Object.assign(base, { status: 'error', phase: 'runtime', error: d.error, raw: 'Uncaught ' + d.error.name + ': ' + d.error.message + (d.error.line ? '\n    at main.js:' + d.error.line + (d.error.col ? ':' + d.error.col : '') : '') }));
        } else resolve(Object.assign(base, { status: 'success' }));
      };
      w.onerror = (e) => {
        e.preventDefault();
        clearTimeout(timer);
        w.terminate();
        resolve({ status: 'error', phase: 'runtime', stdout: '', stderr: '', error: { name: 'SyntaxError', message: e.message.replace(/^Uncaught (SyntaxError: )?/, ''), line: e.lineno }, raw: e.message });
      };
      w.postMessage({ id: 1, code, stdin });
    });
  };

  /* ---------------- C++ (backend) ---------------- */
  R.runCpp = async function (code, stdin, onStatus) {
    onStatus('Compiling your C++ program…');
    let res;
    try {
      res = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'cpp', code, stdin }) });
    } catch (e) {
      return { status: 'unavailable', reason: 'C++ programs are compiled and run by the project\'s backend server, which could not be reached. Start it with "npm start" and open the site from http://localhost:5173.' };
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok || !data) {
      return { status: 'unavailable', reason: (data && data.error) || ('The C++ execution server answered with HTTP ' + res.status + '. Make sure the backend is running (npm start).') };
    }
    if (data.status === 'unavailable') return { status: 'unavailable', reason: data.reason };
    const r = { status: data.status, phase: data.phase, stdout: data.stdout || '', stderr: data.stderr || '', exitCode: data.exitCode, timeout: data.timeout, truncated: data.truncated, timeMs: data.timeMs, trap: data.trap, compileWarnings: data.compileWarnings };
    if (r.status === 'error') {
      if (r.phase === 'compile') r.raw = cleanClang(r.stderr);
      else if (r.timeout) r.raw = 'Time limit exceeded (5 s) — the program was stopped.';
      else if (r.trap) r.raw = 'Runtime error: ' + r.trap + (r.stderr ? '\n' + r.stderr : '');
      else r.raw = (r.stderr ? r.stderr + '\n' : '') + 'Program exited with code ' + r.exitCode;
    }
    return r;
  };

  /** Drop "note: ... declared here" blocks that point into system headers. */
  function cleanClang(text) {
    const lines = String(text || '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      if (/^\/usr\/|^In file included from \/usr\//.test(lines[i])) {
        while (i + 1 < lines.length && /^\s*(\d+\s*\||\|)/.test(lines[i + 1])) i++;
        continue;
      }
      out.push(lines[i]);
    }
    return out.join('\n').trim();
  }

  /* ---------------- Java (CheerpJ in the browser) ---------------- */
  const CJ_URL = 'https://cjrtnc.leaningtech.com/4.3/loader.js';
  const TOOLS = '/app/assets/vendor/javac/tools.jar';
  let cjLoading = null, cjReady = null, javaRun = 0, javaQueue = Promise.resolve();

  function loadCheerpJ() {
    if (cjLoading) return cjLoading;
    cjLoading = new Promise((resolve, reject) => {
      if (root.cheerpjInit) return resolve();
      const s = document.createElement('script');
      s.src = CJ_URL;
      s.onload = resolve;
      s.onerror = () => { cjLoading = null; reject(new Error('could not download the Java runtime (CheerpJ). Check your internet connection.')); };
      document.head.appendChild(s);
    });
    return cjLoading;
  }
  async function readFile(p) {
    try { return await (await root.cjFileBlob(p)).text(); } catch (e) { return null; }
  }
  async function javaInit(onStatus) {
    if (cjReady) return cjReady;
    cjReady = (async () => {
      onStatus('Downloading the Java runtime…');
      await loadCheerpJ();
      await root.cheerpjInit({ version: 8, status: 'none' });
      const H = root.EEA_JAVA_HARNESS, pkg = 'eea' + H.version;
      if (await readFile('/files/' + pkg + '/EEARun.class') == null) {
        onStatus('Preparing the Java compiler (first time only, about 30 seconds)…');
        const files = ['G', 'EEACompile', 'EEARun'];
        files.forEach((f) => root.cheerpOSAddStringFile('/str/' + f + '.java', 'package ' + pkg + '; ' + H[f + '.java'].replace(/^package eeaguard;\n/, '').replace(/eeaguard\.G/g, pkg + '.G')));
        await root.cheerpjRunMain('com.sun.tools.javac.Main', TOOLS, '-nowarn', '-d', '/files/', ...files.map((f) => '/str/' + f + '.java'));
        if (await readFile('/files/' + pkg + '/EEARun.class') == null) throw new Error('the Java helper classes failed to compile');
      }
      return pkg;
    })();
    cjReady.catch(() => { cjReady = null; });
    return cjReady;
  }

  function javaFileInfo(code) {
    const masked = root.EEA.mask(code, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'"] }).masked;
    const pub = /\bpublic\s+(?:final\s+|abstract\s+)*(?:class|interface|enum)\s+([A-Za-z_]\w*)/.exec(masked);
    let main = null;
    const classRe = /\b(?:class|enum|interface)\s+([A-Za-z_]\w*)/g;
    let m;
    while ((m = classRe.exec(masked))) {
      const open = masked.indexOf('{', m.index);
      const close = open >= 0 ? root.EEA.matchClose(masked, open) : -1;
      const body = close > open ? masked.slice(open, close) : '';
      if (/\bstatic\b[^;{()]*\bvoid\s+main\s*\(/.test(body) && !main) main = m[1];
    }
    return { fileName: (pub ? pub[1] : (main || 'Main')) + '.java', mainClass: main || (pub && pub[1]) || 'Main', masked };
  }

  function withPackage(code, pkg, masked) {
    const m = /^(\s*)package\s+[\w.]+\s*;/m.exec(masked);
    if (m) return { src: code.slice(0, m.index) + m[1] + 'package ' + pkg + ';' + code.slice(m.index + m[0].length), prefix: '' };
    const prefix = 'package ' + pkg + '; ';
    return { src: prefix + code, prefix };
  }

  function cleanJavac(text, fileName, prefix, pkg) {
    return String(text || '').split('\n').map((l, i, arr) => {
      if (prefix && l.indexOf(prefix) === 0) {
        // Echoed first source line: remove our package prefix and shift the caret line below it.
        if (arr[i + 1] != null && /^\s*\^\s*$/.test(arr[i + 1])) arr[i + 1] = arr[i + 1].slice(prefix.length);
        return l.slice(prefix.length);
      }
      return l;
    }).join('\n')
      .replace(/\/str\/[\w$]+\.java/g, fileName)
      .replace(new RegExp(pkg + '\\.', 'g'), '')
      .replace(/^Note: .*$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function cleanStack(err, pkg) {
    return String(err || '').split('\n')
      .filter((l) => !/^\s*at (sun\.reflect|java\.lang\.reflect|eea\d+\.EEARun|EEARun)/.test(l))
      .join('\n').replace(new RegExp(pkg + '\\.', 'g'), '')
      .replace(/^(Exception in thread "main" java\.lang\.ArithmeticException)\s*$/m, '$1: / by zero')
      .trim();
  }

  R.runJava = function (code, stdin, onStatus) {
    const job = javaQueue.then(() => runJavaNow(code, stdin, onStatus));
    javaQueue = job.catch(() => {});
    return job;
  };
  async function runJavaNow(code, stdin, onStatus) {
    let base;
    try { base = await javaInit(onStatus); } catch (e) {
      return { status: 'unavailable', reason: 'Java could not be started: ' + e.message };
    }
    const id = ++javaRun, pkg = 'eea_r' + Date.now().toString(36) + id;
    const dir = '/files/run' + pkg;
    const info = javaFileInfo(code);
    const started = performance.now();
    const stdinFile = '/str/stdin_' + pkg + '.txt';
    root.cheerpOSAddStringFile(stdinFile, stdin || '');

    async function compile(src, out) {
      root.cheerpOSAddStringFile('/str/' + info.fileName, src);
      await root.cheerpjRunMain(base + '.EEACompile', TOOLS + ':/files/', out, out + '.diag', '/str/' + info.fileName);
      const diag = await readFile(out + '.diag');
      if (diag == null) return { rc: -1, text: 'The Java compiler did not produce a result.' };
      const nl = diag.indexOf('\n');
      return { rc: +diag.slice(0, nl), text: diag.slice(nl + 1) };
    }

    onStatus('Compiling your Java program…');
    const plain = withPackage(code, pkg, info.masked);
    const guarded = withPackage(root.EEA_JAVA_INSTRUMENT(code).replace(/eeaguard\.G/g, base + '.G'), pkg, info.masked);
    let c = await compile(guarded.src, dir + '/c');
    if (c.rc !== 0) {
      // Recompile the untouched program so the diagnostics match exactly what the student wrote.
      c = await compile(plain.src, dir + '/p');
      if (c.rc === 0) return { status: 'unavailable', reason: 'The program compiled, but the time-limit guard could not be added to it, so it was not run.' };
      return { status: 'error', phase: 'compile', stdout: '', stderr: '', raw: cleanJavac(c.text, info.fileName, plain.prefix, pkg), timeMs: Math.round(performance.now() - started) };
    }
    onStatus('Running your Java program…');
    await root.cheerpjRunMain(base + '.EEARun', '/files/', dir + '/c', pkg + '.' + info.mainClass, stdinFile, dir, String(LIMIT_MS));
    const statusText = (await readFile(dir + '/status.txt')) || 'missing\n1\nfalse';
    const [state, exit, cut] = statusText.split('\n');
    const stdout = (await readFile(dir + '/out.txt')) || '';
    const stderr = cleanStack(await readFile(dir + '/err.txt'), pkg);
    const r = { stdout, stderr, truncated: cut === 'true', exitCode: +exit, timeMs: Math.round(performance.now() - started) };
    if (state === 'ok' && +exit === 0) return Object.assign(r, { status: 'success' });
    if (state === 'timeout') return Object.assign(r, { status: 'error', phase: 'runtime', timeout: true, raw: 'Time limit exceeded (' + LIMIT_MS / 1000 + ' s) — the program was stopped.' });
    if (state === 'nomain' || state === 'nostatic' || state === 'noclass') {
      return Object.assign(r, { status: 'error', phase: 'runtime', raw: 'Error: Main method not found in class ' + info.mainClass + ', please define the main method as:\n   public static void main(String[] args)' });
    }
    if (state === 'ok') return Object.assign(r, { status: 'error', phase: 'runtime', raw: (stderr ? stderr + '\n' : '') + 'Program exited with code ' + exit });
    return Object.assign(r, { status: 'error', phase: 'runtime', raw: stderr || 'The program stopped with an error.' });
  }

  R.run = function (lang, code, stdin, onStatus) {
    onStatus = onStatus || function () {};
    if (lang === 'python') return R.runPython(code, stdin, onStatus);
    if (lang === 'javascript') return R.runJavaScript(code, stdin, onStatus);
    if (lang === 'cpp') return R.runCpp(code, stdin, onStatus);
    if (lang === 'java') return R.runJava(code, stdin, onStatus);
    return Promise.resolve({ status: 'unavailable', reason: 'This language is rendered as a preview, not executed.' });
  };
})(window);
