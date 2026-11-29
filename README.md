# Error Explanation Assistant

Choose a language, write or upload a program, and press **Run Program**.

- If the program runs successfully, you see its **real output**. If it prints nothing, the
  page says *"Program executed successfully with no output.--------------- "*
- If it fails, you see the **real error** and a beginner-friendly explanation in eight parts:
  1. Error Type
  2. Error Message
  3. Where the Error Occurred
  4. What Happened
  5. Why It Happened
  6. How To Fix It
  7. Corrected Code
  8. Simple Example
- If a program cannot be executed (for example, the backend is not running), the page shows
  **Execution Unavailable** with the reason, and never pretends the program ran.

Supported languages: **Python, Java, C++, JavaScript, HTML and CSS**.

## Pages

| Page | File | Contents |
| --- | --- | --- |
| Home | `index.html` | Project introduction, features, supported languages, "Start Programming" |
| Program | `program.html` | Code editor, language selection, Run Program, output and error explanations |
| About | `about.html` | Purpose, audience, how it works, languages, explanation approach, technology |

## Run it

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm start
```

Then open http://localhost:5173. Run the backend tests with:

```bash
npm test
```

## How programs are executed

User code never runs directly on the host machine. Each language runs in an isolated sandbox:

| Language | Where it runs | How |
| --- | --- | --- |
| Python | Browser | Real CPython via [Pyodide](https://pyodide.org) (WebAssembly) in a Web Worker. It is restarted after a 10 s time limit. |
| JavaScript | Browser | A dedicated Web Worker with no page or DOM access. `console.*` and errors are captured, and there is a 5 s time limit. |
| Java | Browser | The real OpenJDK 8 `javac` and JVM via [CheerpJ](https://cheerpj.com) (WebAssembly). Loops get a time-limit guard, `System.exit` is blocked, and output is capped. |
| C++ | Backend | `POST /api/run`. Clang/LLVM compiled to WebAssembly ([@yowasp/clang](https://www.npmjs.com/package/@yowasp/clang)) builds a wasm32-wasi program. That program runs in a worker thread with an in-memory WASI shim: no filesystem, network, environment variables or process spawning. |
| HTML / CSS | Browser | Rendered in an `<iframe sandbox="allow-scripts">` that can't reach the app. Console messages and script errors are reported back. |

Backend limits for C++ are in `server/server.js`:
- request size 200 KB, code 64 KB, program input 16 KB
- compile time 45 s, run time 5 s
- program memory 64 MB, output 64 KB
- one compile at a time with a queue of 8
- 30 runs per minute per IP

The server only serves whitelisted files; `server/`, `node_modules/` and config files are not
reachable.

**Program input (stdin):** values typed into the *Program input* box are what the program reads
from `input()`, `Scanner`, `cin` and `prompt()`.

## How errors are explained (`assets/js/explain.js`)

1. **Parse the real error.** This can be a Python traceback, a JavaScript exception, `javac` or
   Clang diagnostics, a WebAssembly trap or a timeout. The parser pulls out the error type, the
   message and the line and column.
2. **Match static analysis.** The analyzers in `assets/js/engine/` read the code without running
   it. If one of them describes the same problem on the same line, its specific explanation and
   exact fix are used.
3. **Fall back to the knowledge base.** Otherwise, a per-language knowledge base keyed on the
   real message supplies the what, why and how, a corrected program when a safe fix is known,
   and a simple example.

After a successful run, static-analysis findings appear only as optional suggestions. They are
never shown as errors.

## Project structure

```
index.html  program.html  about.html      the three pages
server/server.js                          static files + C++ execution API
server/cpp-compiler-worker.js             Clang (WebAssembly) compile worker
server/cpp-run-worker.js                  sandboxed WASI runner
server/test.js                            backend tests (npm test)
assets/js/program.js                      Program page UI
assets/js/runtime.js                      per-language execution
assets/js/explain.js                      real-error parsing and explanations
assets/js/runners/                        Python/JS workers, Java harness
assets/js/engine/                         static analyzers (one per language)
assets/vendor/javac/                      OpenJDK 8 compiler (tools.jar, GPLv2 + Classpath Exception)
```

## Third-party notes

- **CheerpJ** is loaded from `cjrtnc.leaningtech.com`. It is free under the CheerpJ Community
  License for personal, educational and FOSS projects, with credit; commercial use needs a
  license. Java needs an internet connection the first time it loads.
- **Pyodide** (MPL-2.0) and **@yowasp/clang** (Apache-2.0 with LLVM exception) are installed
  from npm.
- `tools.jar` comes from Eclipse Temurin JDK 8 (GPLv2 with Classpath Exception; see the
  `LICENSE` and `ASSEMBLY_EXCEPTION` files next to it).

## Limitations

- Java uses language level 8 (no `var`, records or text blocks). Runtime exceptions in the
  browser JVM have no line numbers, so the most likely line is inferred.
- C++ is compiled without exception support (`throw` is not available). Runtime traps such as
  divide by zero are reported without a line number, so the likely line is inferred
- Python has the standard library only (no `numpy`, `requests`, …).
