/* Backend tests: run with `npm test`. Starts the server on a random port and calls /api/run. */
import { createServer } from './server.js';

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function run(code, stdin = '') {
  const res = await fetch(base + '/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'cpp', code, stdin }) });
  return res.json();
}

const cases = [
  ['hello world', '#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello World";\n    return 0;\n}', '',
    (r) => r.status === 'success' && r.stdout === 'Hello World'],
  ['stdin', '#include <iostream>\nint main(){ int a,b; std::cin >> a >> b; std::cout << a + b << "\\n"; }', '20 22',
    (r) => r.status === 'success' && r.stdout === '42\n'],
  ['no output', 'int main(){ return 0; }', '', (r) => r.status === 'success' && r.stdout === ''],
  ['compile error', '#include <iostream>\nint main(){ cout << "x" }', '',
    (r) => r.status === 'error' && r.phase === 'compile' && /undeclared identifier 'cout'/.test(r.stderr)],
  ['divide by zero', '#include <iostream>\nint main(){ volatile int z = 0; std::cout << 10 / z; }', '',
    (r) => r.status === 'error' && r.phase === 'runtime' && /divide by zero/.test(r.trap)],
  ['exit code', 'int main(){ return 3; }', '', (r) => r.status === 'error' && r.exitCode === 3],
  ['infinite loop', 'int main(){ volatile int x = 0; while (true) { x++; } }', '', (r) => r.status === 'error' && r.timeout === true],
  ['output cap', '#include <cstdio>\nint main(){ for (int i = 0; i < 200000; i++) puts("spam spam spam"); }', '',
    (r) => r.truncated === true && r.stdout.length <= 64 * 1024],
  ['no filesystem', '#include <cstdio>\nint main(){ FILE* f = fopen("/etc/passwd", "r"); std::puts(f ? "OPEN" : "BLOCKED"); }', '',
    (r) => r.status === 'success' && r.stdout.trim() === 'BLOCKED'],
  ['no env', '#include <cstdio>\n#include <cstdlib>\nint main(){ const char* p = getenv("PATH"); std::puts(p ? p : "NO-ENV"); }', '',
    (r) => (r.stdout || '').trim() === 'NO-ENV']
];

let failed = 0;
for (const [name, code, stdin, check] of cases) {
  const t = Date.now();
  const r = await run(code, stdin);
  const ok = check(r);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(15)} ${Date.now() - t}ms  ${ok ? '' : JSON.stringify(r).slice(0, 300)}`);
}
const bad = await fetch(base + '/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'python', code: 'print(1)' }) });
console.log(`${bad.status === 400 ? 'PASS' : 'FAIL'}  rejects other languages`);
if (bad.status !== 400) failed++;
const trav = await fetch(base + '/server/server.js');
const trav2 = await fetch(base + '/assets/../package.json');
console.log(`${trav.status === 404 && trav2.status === 404 ? 'PASS' : 'FAIL'}  hides server files`);
if (trav.status !== 404 || trav2.status !== 404) failed++;

server.close();
console.log(failed ? `\n${failed} test(s) failed` : '\nAll backend tests passed');
process.exit(failed ? 1 : 0);
