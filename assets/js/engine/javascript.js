/* Error Explanation Assistant — JavaScript analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;
  const C = E.cl;

  const KEYWORDS = new Set(('break case catch class const continue debugger default delete do else export extends finally for function if import in ' +
    'instanceof let new return super switch this throw try typeof var void while with yield async await of static get set null true false ' +
    'undefined NaN Infinity arguments from as').split(' '));
  const GLOBALS = new Set(('console document window Math JSON Array Object String Number Boolean Date RegExp Error TypeError RangeError SyntaxError ' +
    'ReferenceError Promise Map Set WeakMap WeakSet Symbol BigInt Function parseInt parseFloat isNaN isFinite alert prompt confirm setTimeout setInterval ' +
    'clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame fetch localStorage sessionStorage navigator location history globalThis ' +
    'require module exports process structuredClone encodeURIComponent decodeURIComponent encodeURI decodeURI URL URLSearchParams FormData Event ' +
    'CustomEvent HTMLElement Element Node NodeList Intl crypto performance AbortController Blob File FileReader Image Audio WebSocket XMLHttpRequest ' +
    'event self queueMicrotask atob btoa Proxy Reflect screen innerWidth innerHeight getComputedStyle matchMedia Notification IntersectionObserver ' +
    'ResizeObserver MutationObserver TextEncoder TextDecoder Buffer __dirname __filename setImmediate Uint8Array ArrayBuffer DataView Response Request Headers').split(' '));
  const CONSOLE_M = ['log', 'error', 'warn', 'info', 'debug', 'table', 'clear', 'group', 'groupEnd', 'groupCollapsed', 'time', 'timeEnd', 'timeLog', 'dir', 'assert', 'count', 'countReset', 'trace'];
  const DOC_M = ['getElementById', 'getElementsByClassName', 'getElementsByTagName', 'getElementsByName', 'querySelector', 'querySelectorAll',
    'createElement', 'createTextNode', 'createDocumentFragment', 'addEventListener', 'removeEventListener', 'body', 'head', 'title', 'documentElement',
    'write', 'cookie', 'forms', 'images', 'links', 'location', 'readyState', 'activeElement', 'URL', 'domain', 'referrer', 'scripts', 'styleSheets',
    'hidden', 'visibilityState', 'fonts', 'defaultView', 'elementFromPoint', 'execCommand', 'hasFocus', 'getSelection'];
  const COMMON = ['length', 'innerHTML', 'innerText', 'textContent', 'outerHTML', 'forEach', 'toString', 'toUpperCase', 'toLowerCase',
    'addEventListener', 'removeEventListener', 'appendChild', 'removeChild', 'replaceChild', 'insertBefore', 'querySelector', 'querySelectorAll',
    'getElementById', 'getElementsByClassName', 'indexOf', 'lastIndexOf', 'includes', 'push', 'pop', 'shift', 'unshift', 'slice', 'splice',
    'split', 'join', 'map', 'filter', 'reduce', 'find', 'findIndex', 'some', 'every', 'sort', 'reverse', 'concat', 'trim', 'replace', 'replaceAll',
    'startsWith', 'endsWith', 'charAt', 'charCodeAt', 'substring', 'toFixed', 'preventDefault', 'stopPropagation', 'classList', 'setAttribute',
    'getAttribute', 'removeAttribute', 'style', 'value', 'parentElement', 'children', 'firstChild', 'nextElementSibling', 'dataset', 'getContext',
    'then', 'catch', 'finally', 'stringify', 'parse', 'keys', 'values', 'entries', 'assign', 'floor', 'ceil', 'round', 'random', 'isArray',
    'fromCharCode', 'toggle', 'contains', 'checked', 'disabled', 'focus', 'scrollIntoView', 'getBoundingClientRect', 'offsetWidth', 'offsetHeight',
    'clientWidth', 'clientHeight', 'scrollTop', 'currentTarget', 'padStart', 'padEnd', 'repeat', 'flatMap', 'toLocaleString', 'getTime',
    'getFullYear', 'getMonth', 'getDate', 'getHours', 'getMinutes', 'getSeconds', 'createElement', 'appendChild', 'innerWidth', 'parseInt', 'parseFloat'];
  const SPECIAL = { True: 'true', False: 'false', None: 'null', nil: 'null', NULL: 'null', elif: 'else if', println: 'console.log' };

  E.register('javascript', function (code) {
    const P = E.prepare(code, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'", '`'] });
    const raw = P.raw, ml = P.ml, N = raw.length;
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };
    const info = C.blockInfo(P, 'javascript');
    const declared = C.declaredNames(P, 'javascript');
    const skipTok = new Set();

    E.stringIssues(P, 'javascript').forEach(add);
    E.checkBrackets(P, 'javascript').forEach(add);

    for (let i = 0; i < N; i++) {
      const l = ml[i], r = raw[i];
      if (!l.trim()) continue;
      let m;

      // Python habits.
      if (/^\s*#(?!!)/.test(r) && !(i === 0 && /^#!/.test(r)) && !/^\s*#[A-Za-z_$][\w$]*\s*(=|;|\(|$)/.test(r)) {
        add({
          type: 'syntax', line: i + 1, col: r.indexOf('#') + 1,
          title: '`#` is not a comment in JavaScript',
          message: 'SyntaxError: Invalid or unexpected token',
          what: 'This line starts with `#`, which is how Python writes comments.',
          why: 'JavaScript comments start with `//` (one line) or are wrapped in `/* ... */`. A `#` at the start of a line is not valid code.',
          how: 'Replace `#` with `//`.',
          fix: E.fixReplace(i + 1, r.replace('#', '//'))
        });
        continue;
      }
      if ((m = l.match(/^(\s*)def\s+([A-Za-z_$][\w$]*)\s*\(/))) {
        add({
          type: 'syntax', line: i + 1, col: m[1].length + 1,
          title: '`def` is Python — use `function`',
          message: 'SyntaxError: Unexpected identifier \'' + m[2] + '\'',
          what: 'The function is declared with `def`, which is Python syntax.',
          why: 'JavaScript declares functions with the `function` keyword (or with arrow functions), and wraps the body in `{ }` instead of using a colon and indentation.',
          how: 'Use `function ' + m[2] + '(...) { ... }`.',
          fix: E.fixReplace(i + 1, r.replace(/\bdef\s+/, 'function ').replace(/\)\s*:\s*$/, ') {'))
        });
        skipTok.add(i + ':def');
      }
      if ((m = l.match(/(?<![\w$.])print\s*\(/)) && !declared.has('print')) {
        add({
          type: 'logical', line: i + 1, col: m.index + 1,
          title: '`print()` does not show output in JavaScript',
          message: 'In a browser this opens the print dialog; in Node.js: ReferenceError: print is not defined',
          what: 'This line calls `print(...)` to display something.',
          why: 'In JavaScript, `print()` is not the way to show text. In a web page `window.print()` opens the printer dialog, and in Node.js it does not exist at all.',
          how: 'Use `console.log(...)` to print to the console.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + 5, 'console.log'))
        });
        skipTok.add(i + ':print');
      }

      // `and` / `or` / `not` used as operators inside a condition.
      if ((m = l.match(/\b(if|while)\s*\(/))) {
        const open = m.index + m[0].length - 1, close = E.matchClose(l, open);
        const cond = l.slice(open + 1, close < 0 ? l.length : close);
        if (/\s(and|or)\s|(^|\(|\s)not\s+[\w(]/.test(cond)) {
          let s = r;
          const seg = s.slice(open + 1, close < 0 ? s.length : close)
            .replace(/(\s)and(\s)/g, '$1&&$2').replace(/(\s)or(\s)/g, '$1||$2').replace(/(^|\(|\s)not\s+/g, '$1!');
          s = s.slice(0, open + 1) + seg + s.slice(close < 0 ? s.length : close);
          add({
            type: 'syntax', line: i + 1, col: open + 2,
            title: '`and` / `or` / `not` are not JavaScript operators',
            message: 'SyntaxError: Unexpected identifier',
            what: 'The condition uses English words like `and`, `or` or `not`.',
            why: 'Those words are logical operators in Python. JavaScript uses symbols instead: `&&` (and), `||` (or) and `!` (not).',
            how: 'Replace `and` with `&&`, `or` with `||` and `not` with `!`.',
            fix: E.fixReplace(i + 1, s)
          });
          ['and', 'or', 'not'].forEach(function (w) { skipTok.add(i + ':' + w); });
        }
        // Arrow `=>` instead of `>=`
        const ar = cond.search(/(?<![=!<>])=>/);
        if (ar >= 0 && !/^\s*\(?[\w\s,]*\)?\s*=>/.test(cond.slice(0, ar + 2))) {
          const pos = open + 1 + ar;
          add({
            type: 'logical', line: i + 1, col: pos + 1,
            title: '`=>` used instead of `>=`',
            message: 'No error — but the condition is always true',
            what: 'The condition contains `=>`, which looks like "greater than or equal" but is not.',
            why: '`=>` creates an arrow function in JavaScript. A function is always "truthy", so this condition is always true. The comparison operator is `>=`.',
            how: 'Write `>=` instead of `=>`.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + 2, '>='))
          });
        }
      }

      // Missing `function` keyword: greet() { ... }
      if ((m = l.match(/^(\s*)([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{\s*$/)) && !KEYWORDS.has(m[2]) && !/^(if|for|while|switch|catch|function)$/.test(m[2])) {
        const k = info[i] ? info[i].kind : null;
        if (k !== 'class' && k !== 'init' && /^[\w$\s,]*$/.test(m[3]) && !declared.has(m[2])) {
          add({
            type: 'syntax', line: i + 1, col: m[1].length + 1,
            title: 'Missing `function` keyword',
            message: "SyntaxError: Unexpected token '{'",
            what: '`' + m[2] + '(' + m[3] + ') {` looks like a function definition, but the `function` keyword is missing.',
            why: 'Outside a class or object, JavaScript reads `' + m[2] + '(...)` as a function *call*, and a call cannot be followed by a `{` block.',
            how: 'Add `function` in front: `function ' + m[2] + '(' + m[3] + ') {`.',
            fix: E.fixReplace(i + 1, m[1] + 'function ' + r.slice(m[1].length))
          });
          declared.add(m[2]);
        }
      }

      // addEventListener("onclick", ...)
      if ((m = r.match(/addEventListener\(\s*(['"`])on(\w+)\1/))) {
        const pos = m.index + m[0].indexOf('on' + m[2]);
        add({
          type: 'logical', line: i + 1, col: pos + 1,
          title: 'Event name should not start with "on"',
          message: 'No error — but the event listener never fires',
          what: 'The event is written as `"on' + m[2] + '"` in `addEventListener`.',
          why: '`addEventListener` expects the plain event name, like `"click"` or `"input"`. The `on` prefix is only used for HTML attributes and properties such as `onclick`. There is no event called "on' + m[2] + '", so nothing happens.',
          how: 'Use `"' + m[2] + '"` instead of `"on' + m[2] + '"`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + 2, ''))
        });
      }

      // getElementById("#id") / getElementsByClassName(".x")
      if ((m = r.match(/\b(getElementById|getElementsByClassName)\(\s*(['"`])([#.])([\w-]+)\2/))) {
        const pos = m.index + m[0].indexOf(m[3] + m[4]);
        const isId = m[1] === 'getElementById';
        add({
          type: 'logical', line: i + 1, col: pos + 1,
          title: '`' + m[1] + '` does not use a `' + m[3] + '` prefix',
          message: isId ? 'No error — returns null, then "TypeError: Cannot read properties of null"' : 'No error — returns an empty collection',
          what: 'The ' + (isId ? 'id' : 'class name') + ' is written as `"' + m[3] + m[4] + '"`.',
          why: '`' + m[1] + '` already knows it is looking for ' + (isId ? 'an id' : 'a class') + ', so it wants just the name. The `' + m[3] + '` prefix is CSS selector syntax used by `querySelector`. With it, no element is found' + (isId ? ' and you get `null`.' : '.'),
          how: 'Remove the `' + m[3] + '`: `' + m[1] + '("' + m[4] + '")`. Or use `document.querySelector("' + m[3] + m[4] + '")`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + 1, ''))
        });
      }

      // `return` on its own line, value on the next.
      if (/^\s*return\s*$/.test(l)) {
        let j = i + 1;
        while (j < N && !ml[j].trim()) j++;
        if (j < N && !/^\s*[})\]]/.test(ml[j])) {
          add({
            type: 'logical', line: i + 1, col: E.indentOf(r).length + 1,
            title: '`return` with the value on the next line',
            message: 'No error — but the function returns undefined',
            what: '`return` is alone on its line, and the value to return starts on line ' + (j + 1) + '.',
            why: 'JavaScript automatically inserts a semicolon after a bare `return` at the end of a line, so the function returns `undefined` and the code below it never runs.',
            how: 'Start the value on the same line as `return` (for objects, put the opening `{` or `(` right after `return`).',
            fix: { line: i + 1, endLine: j + 1, lines: [r.replace(/\s+$/, '') + ' ' + raw[j].trim()] }
          });
        }
      }

      // x == NaN
      if ((m = l.match(/([=!]==?)\s*NaN\b|\bNaN\s*([=!]==?)/))) {
        const lm = l.match(/([A-Za-z_$][\w$.]*)\s*([=!]==?)\s*NaN\b/) || l.match(/\bNaN\s*([=!]==?)\s*([A-Za-z_$][\w$.]*)/);
        const v = lm ? (lm[1].indexOf('=') >= 0 ? lm[2] : lm[1]) : 'value';
        const neg = /!/.test(m[0]);
        add({
          type: 'logical', line: i + 1, col: m.index + 1,
          title: 'Comparing with `NaN` never works',
          message: 'No error — but the comparison is always ' + (neg ? 'true' : 'false'),
          what: 'This line compares a value with `NaN` using `' + (m[1] || m[2]) + '`.',
          why: '`NaN` ("Not a Number") is the only value in JavaScript that is not equal to itself, so `x === NaN` is false even when `x` really is `NaN`.',
          how: 'Use `Number.isNaN(' + v + ')` to check for NaN.',
          fix: lm ? E.fixReplace(i + 1, r.replace(lm[0], (neg ? '!' : '') + 'Number.isNaN(' + v + ')')) : null,
          example: lm ? null : { bad: 'if (x === NaN) { ... }', good: 'if (Number.isNaN(x)) { ... }' }
        });
      }

      // == / != (best practice)
      const eqRe = /(?<![=!<>])(==|!=)(?!=)/g;
      const eqs = [];
      while ((m = eqRe.exec(l))) {
        if (/^\s*(null|undefined)\b/.test(l.slice(m.index + 2)) || /\bNaN\b/.test(l)) continue;
        eqs.push(m);
      }
      if (eqs.length) {
        let s = r;
        for (let k = eqs.length - 1; k >= 0; k--) s = E.replaceRange(s, eqs[k].index, eqs[k].index + 2, eqs[k][1] + '=');
        add({
          type: 'style', line: i + 1, col: eqs[0].index + 1,
          title: 'Use `' + eqs[0][1] + '=` instead of `' + eqs[0][1] + '`',
          message: 'Best practice (eslint: eqeqeq)',
          what: 'This line compares values with `' + eqs[0][1] + '`.',
          why: '`==` and `!=` convert types before comparing, which gives surprising results: `"5" == 5` is true and `0 == ""` is also true. `===` and `!==` compare both the value and the type, so there are no surprises.',
          how: 'Use `===` and `!==` for comparisons.',
          fix: E.fixReplace(i + 1, s)
        });
      }
    }

    // `var` (first occurrence only).
    (function () {
      const lines = [];
      ml.forEach(function (l, i) { if (/(?<![\w$.])var\s+[A-Za-z_$]/.test(l)) lines.push(i); });
      if (!lines.length) return;
      const i = lines[0];
      add({
        type: 'style', line: i + 1, col: ml[i].search(/\bvar\b/) + 1,
        title: 'Prefer `let` or `const` over `var`',
        message: 'Best practice (eslint: no-var)',
        what: 'This variable is declared with `var`' + (lines.length > 1 ? ' (and ' + (lines.length - 1) + ' more place' + (lines.length > 2 ? 's' : '') + ' in the file).' : '.'),
        why: '`var` ignores block scope, so a variable created inside an `if` or loop leaks outside it and can be accidentally reused. `let` (can change) and `const` (never reassigned) behave the way most people expect.',
        how: 'Use `const` for values you never reassign, and `let` for values that change.',
        fix: E.fixReplace(i + 1, raw[i].replace(/\bvar\b/, 'let'))
      });
    })();

    // const reassignment.
    (function () {
      const decl = {};
      const count = {};
      ml.forEach(function (l, i) {
        const re = /\b(const|let|var)\s+([A-Za-z_$][\w$]*)/g;
        let m;
        while ((m = re.exec(l))) {
          count[m[2]] = (count[m[2]] || 0) + 1;
          if (m[1] === 'const' && /^\s*=/.test(l.slice(m.index + m[0].length))) decl[m[2]] = { line: i, col: m.index };
        }
      });
      Object.keys(decl).forEach(function (name) {
        if (count[name] > 1) return;
        const d = decl[name];
        const n = E.escRe(name);
        const re = new RegExp('(?<![\\w$.])' + n + '\\s*(=(?![=>])|\\+=|-=|\\*=|\\/=|%=|\\+\\+|--)|(\\+\\+|--)\\s*' + n + '(?![\\w$])');
        for (let i = d.line + 1; i < N; i++) {
          const m = ml[i].match(re);
          if (!m) continue;
          add({
            type: 'runtime', line: i + 1, col: m.index + 1,
            title: 'Changing a `const` variable',
            message: 'TypeError: Assignment to constant variable.',
            what: '`' + name + '` was declared with `const` on line ' + (d.line + 1) + ', and this line tries to give it a new value.',
            why: '`const` means the variable can never be reassigned after it is created. Trying to change it stops your script with a TypeError.',
            how: 'If the value needs to change, declare it with `let` instead of `const`.',
            fix: E.fixReplace(d.line + 1, E.replaceRange(raw[d.line], d.col, d.col + 5, 'let'))
          });
          return;
        }
      });
    })();

    // let/const declared twice in the same scope.
    (function () {
      const scopes = [new Map()];
      ml.forEach(function (l, i) {
        const events = [];
        let m;
        const re = /\b(let|const|class)\s+([A-Za-z_$][\w$]*)/g;
        while ((m = re.exec(l))) {
          if (/\b(for|catch)\s*\([^)]*$/.test(l.slice(0, m.index))) continue;
          events.push({ at: m.index, name: m[2], kw: m[1] });
        }
        for (let k = 0; k < l.length; k++) if (l[k] === '{' || l[k] === '}') events.push({ at: k, brace: l[k] });
        events.sort(function (a, b) { return a.at - b.at; });
        events.forEach(function (ev) {
          if (ev.brace === '{') { scopes.push(new Map()); return; }
          if (ev.brace === '}') { if (scopes.length > 1) scopes.pop(); return; }
          const sc = scopes[scopes.length - 1];
          if (sc.has(ev.name)) {
            const first = sc.get(ev.name);
            add({
              type: 'syntax', line: i + 1, col: ev.at + 1,
              title: '`' + ev.name + '` is declared twice',
              message: "SyntaxError: Identifier '" + ev.name + "' has already been declared",
              what: '`' + ev.name + '` was already declared on line ' + (first + 1) + ', and this line declares it again with `' + ev.kw + '` in the same block.',
              why: 'With `let`, `const` and `class`, a name can only be declared once per block. A second declaration is a syntax error, so none of your script runs.',
              how: 'If you want to change the existing variable, remove the `' + ev.kw + '` keyword here (and make sure the first one uses `let`). If you need a separate variable, give it a different name.',
              fix: E.fixReplace(i + 1, E.replaceRange(raw[i], ev.at, ev.at + ev.kw.length + 1, ''))
            });
          } else sc.set(ev.name, i);
        });
      });
    })();

    // await outside async function.
    (function () {
      ml.forEach(function (l, i) {
        const m = l.match(/(?<![\w$.])await\b/);
        if (!m) return;
        const d = info[i] ? info[i].depth : 0;
        if (d === 0) return; // top-level await is allowed in modules
        for (let j = i; j >= 0; j--) {
          const h = ml[j];
          const fm = h.match(/\bfunction\b|\([^()]*\)\s*=>|(?<![\w$])[A-Za-z_$][\w$]*\s*=>|^\s*(?:static\s+)?[A-Za-z_$][\w$]*\s*\([^()]*\)\s*\{/);
          if (!fm || (info[j] && info[j].depth >= d && j !== i)) continue;
          if (/\basync\b/.test(h)) return;
          const at = fm.index + (fm[0].match(/^\s*(?:static\s+)?/) || [''])[0].length;
          add({
            type: 'syntax', line: i + 1, col: m.index + 1,
            title: '`await` used outside an `async` function',
            message: 'SyntaxError: await is only valid in async functions and the top level bodies of modules',
            what: 'This line uses `await`, but the function that contains it (line ' + (j + 1) + ') is not marked `async`.',
            why: '`await` pauses a function until a Promise finishes, which is only allowed inside functions declared with the `async` keyword.',
            how: 'Add `async` in front of the function on line ' + (j + 1) + '.',
            fix: E.fixReplace(j + 1, E.replaceRange(raw[j], at, at, 'async '))
          });
          return;
        }
      });
    })();

    // prompt() value added with +
    (function () {
      const vars = {};
      ml.forEach(function (l, i) {
        const m = l.match(/\b(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*=\s*prompt\s*\(/);
        if (m) vars[m[1]] = i;
      });
      Object.keys(vars).forEach(function (name) {
        const n = E.escRe(name);
        const others = Object.keys(vars).map(E.escRe).join('|');
        const re = new RegExp('(?<![\\w$.])' + n + '\\s*\\+\\s*(\\d|' + others + ')(?![\\w$])|(?<![\\w$.])(\\d|' + others + ')\\s*\\+\\s*' + n + '(?![\\w$])');
        for (let i = vars[name] + 1; i < N; i++) {
          const m = ml[i].match(re);
          if (!m) continue;
          const d = vars[name], dl = ml[d], dr = raw[d];
          const s = dl.indexOf('prompt');
          const e = E.matchClose(dl, dl.indexOf('(', s));
          add({
            type: 'logical', line: i + 1, col: m.index + 1,
            title: 'Adding text from `prompt()` joins instead of adds',
            message: 'No error — but "5" + 3 gives "53"',
            what: '`' + name + '` comes from `prompt()` on line ' + (d + 1) + ', and this line adds it with `+`.',
            why: '`prompt()` always returns text (a string). With text, `+` glues values together instead of adding them, so `"5" + 3` becomes `"53"`.',
            how: 'Convert the input to a number first, for example `Number(prompt(...))`.',
            fix: e > s ? E.fixReplace(d + 1, dr.slice(0, s) + 'Number(' + dr.slice(s, e + 1) + ')' + dr.slice(e + 1)) : null
          });
          return;
        }
      });
    })();

    // Member typos: console.lgo, document.getElementByID, .lenght, .innerHtml
    (function () {
      const propsInCode = new Set();
      let m;
      const pr = /\.\s*([A-Za-z_$][\w$]*)\s*=(?!=)|(?:^|[{,]\s*)([A-Za-z_$][\w$]*)\s*[:(]/gm;
      while ((m = pr.exec(P.masked))) propsInCode.add(m[1] || m[2]);
      ml.forEach(function (l, i) {
        const re = /(\b[A-Za-z_$][\w$]*)?\s*\.\s*([A-Za-z_$][\w$]*)/g;
        let mm;
        while ((mm = re.exec(l))) {
          const obj = mm[1] || '', prop = mm[2];
          const pos = mm.index + mm[0].lastIndexOf(prop);
          const call = /^\s*\(/.test(l.slice(pos + prop.length));
          let sug = null, kind = 'generic';
          if (obj === 'console' && CONSOLE_M.indexOf(prop) < 0) { sug = E.closest(prop, CONSOLE_M, 2) || 'log'; kind = 'console'; }
          else if (obj === 'document' && DOC_M.indexOf(prop) < 0) { sug = E.closest(prop, DOC_M, E.maxDist(prop.length)); kind = 'document'; }
          else if (obj !== 'console' && obj !== 'document' && COMMON.indexOf(prop) < 0 && !propsInCode.has(prop)) {
            const lower = COMMON.find(function (w) { return w.toLowerCase() === prop.toLowerCase(); });
            sug = lower || (prop.length >= 6 ? E.closest(prop, COMMON, 1) : null);
          }
          if (!sug || sug === prop) continue;
          const target = (obj ? obj + '.' : '.') + prop;
          add({
            type: call ? 'runtime' : 'logical', line: i + 1, col: pos + 1,
            title: '`' + target + '` should be `' + (obj ? obj + '.' : '.') + sug + '`',
            message: call ? 'TypeError: ' + target + ' is not a function' : 'No error — ' + target + ' is undefined',
            what: 'The code uses `' + target + '`, which does not exist.',
            why: (sug.toLowerCase() === prop.toLowerCase()
              ? 'JavaScript is case-sensitive: `' + prop + '` and `' + sug + '` are completely different names. '
              : '`' + prop + '` looks like a typo of `' + sug + '`. ') +
              (call ? 'Because the method does not exist, calling it stops the script with a TypeError.' : 'Reading a property that does not exist quietly gives `undefined`, and setting one just creates a new, useless property — so the page does not change.'),
            how: 'Change `' + prop + '` to `' + sug + '`.',
            fix: E.fixReplace(i + 1, E.replaceRange(raw[i], pos, pos + prop.length, sug))
          });
        }
      });
    })();

    // Undefined identifiers that are close to a known name.
    C.unknownIdents(P, {
      declared: declared, known: GLOBALS, keywords: KEYWORDS, special: SPECIAL,
      skipLine: function (l) { return /^\s*import\b/.test(l); },
      skipToken: function (name, before, after, i) {
        if (skipTok.has(i + ':' + name)) return true;
        if (/^\s*:(?!:)/.test(after) && !/\?[^:]*$/.test(before)) return true; // object key / label
        return false;
      },
      make: function (i, idx, name, sug) {
        const isKw = KEYWORDS.has(sug);
        const caseOnly = sug.toLowerCase() === name.toLowerCase();
        const pyLit = SPECIAL[name] && /^(true|false|null)$/.test(sug);
        return {
          type: isKw && !pyLit ? 'syntax' : 'runtime', line: i + 1, col: idx + 1,
          title: pyLit ? '`' + name + '` should be `' + sug + '`' : isKw ? 'Misspelled keyword `' + name + '` (should be `' + sug + '`)' : '`' + name + '` is not defined (did you mean `' + sug + '`?)',
          message: isKw && !pyLit ? "SyntaxError: Unexpected identifier '" + name + "'" : 'ReferenceError: ' + name + ' is not defined',
          what: pyLit ? 'JavaScript does not know the word `' + name + '`.' : isKw ? '`' + name + '` looks like the keyword `' + sug + '`, but it is spelled differently.' : 'The code uses `' + name + '`, but no variable or function with that name was created.',
          why: pyLit ? 'In JavaScript the special values are lowercase: `true`, `false` and `null`. The capitalised versions come from Python.'
            : caseOnly ? 'JavaScript is case-sensitive, so `' + name + '` and `' + sug + '` are different names.'
            : isKw ? 'Keywords must be spelled exactly. A misspelled keyword is read as an unknown name, which breaks the statement.'
            : 'Every name must be declared (with `let`, `const`, `function` …) before it is used. `' + name + '` is very likely a typo of `' + sug + '`.',
          how: 'Change `' + name + '` to `' + sug + '`.',
          fix: E.fixReplace(i + 1, E.replaceWord(raw[i], ml[i], name, sug))
        };
      }
    }).forEach(add);

    C.assignInCondition(P, 'javascript').forEach(add);
    C.offByOne(P, 'javascript').forEach(add);
    C.semicolonAfterControl(P, 'javascript').forEach(add);
    C.divZero(P, 'javascript').forEach(add);
    C.badOperators(P, 'javascript').forEach(add);
    C.arrayBounds(P, 'javascript').forEach(add);

    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
