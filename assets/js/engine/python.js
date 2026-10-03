/* Error Explanation Assistant — Python analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;

  const KW = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
  const SOFT = new Set(['match', 'case', '_', 'type']);
  const BUILTIN_LIST = ('print input len range int str float bool list dict set tuple type sum min max abs round sorted reversed enumerate zip map filter open ' +
    'isinstance issubclass hasattr getattr setattr delattr super object iter next any all chr ord hex bin oct format repr id help dir vars locals globals ' +
    'exit quit divmod pow hash callable slice property staticmethod classmethod frozenset bytes bytearray complex memoryview compile eval exec breakpoint ' +
    'Exception BaseException ValueError TypeError KeyError IndexError ZeroDivisionError NameError AttributeError RuntimeError StopIteration ImportError ' +
    'ModuleNotFoundError FileNotFoundError OSError IOError NotImplementedError AssertionError KeyboardInterrupt RecursionError OverflowError ArithmeticError ' +
    'LookupError UnicodeError PermissionError TimeoutError SystemExit Warning NotImplemented Ellipsis self cls').split(' ');
  const BUILTINS = new Set(BUILTIN_LIST);
  const METHODS = ('append extend insert remove pop clear index count sort reverse copy upper lower strip lstrip rstrip split rsplit join replace find rfind ' +
    'startswith endswith format title capitalize isdigit isalpha isalnum isspace isupper islower isnumeric zfill center ljust rjust splitlines encode decode ' +
    'keys values items get update setdefault popitem add discard union intersection difference issubset issuperset read readline readlines write writelines ' +
    'close seek casefold swapcase partition').split(' ');
  const LITERAL_FIX = { true: 'True', false: 'False', TRUE: 'True', FALSE: 'False', null: 'None', NULL: 'None', none: 'None', nil: 'None', undefined: 'None' };

  function collectDefs(ml) {
    const names = new Map();
    let star = false;
    const put = function (n, i) {
      n = (n || '').trim();
      if (/^[A-Za-z_]\w*$/.test(n) && !names.has(n)) names.set(n, i);
    };
    const putList = function (s, i) {
      s.split(',').forEach(function (p) { put(p.replace(/[*()\[\]]/g, '').split(/[:=]/)[0], i); });
    };
    for (let i = 0; i < ml.length; i++) {
      const l = ml[i];
      let m;
      l.split(';').slice(1).forEach(function (seg) {
        const sm = seg.match(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:[-+*\/%]|\/\/|\*\*)?=(?!=)/);
        if (sm) putList(sm[1], i);
      });
      if ((m = l.match(/^\s*\(?\s*([A-Za-z_]\w*(?:\s*,\s*\*?[A-Za-z_]\w*)*)\s*\)?\s*(?:[-+*\/%@&|^]|\/\/|\*\*|>>|<<)?=(?!=)/))) putList(m[1], i);
      if ((m = l.match(/^\s*([A-Za-z_]\w*)\s*:\s*[A-Za-z_][\w\[\], .|]*\s*(?:=|$)/)) && !KW.has(m[1])) put(m[1], i);
      let re = /\bfor\s+(.+?)\s+in\b/g;
      while ((m = re.exec(l))) putList(m[1], i);
      if ((m = l.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\((.*)$/))) {
        put(m[1], i);
        let params = m[2], j = i;
        while (params.indexOf(')') < 0 && j + 1 < ml.length) { j++; params += ' ' + ml[j]; }
        params = params.slice(0, params.indexOf(')') >= 0 ? params.indexOf(')') : params.length);
        E.splitTop(params).forEach(function (p) { put(p.replace(/^\s*\*{1,2}/, '').split(/[:=]/)[0], i); });
      }
      if ((m = l.match(/^\s*class\s+([A-Za-z_]\w*)/))) put(m[1], i);
      if ((m = l.match(/^\s*import\s+(.+)/))) {
        m[1].split(',').forEach(function (p) { const a = p.trim().split(/\s+as\s+/); put(a[1] || a[0].split('.')[0], i); });
      }
      if ((m = l.match(/^\s*from\s+\S+\s+import\s+(.+)/))) {
        if (/\*/.test(m[1])) star = true;
        else m[1].replace(/[()]/g, '').split(',').forEach(function (p) { const a = p.trim().split(/\s+as\s+/); put(a[1] || a[0], i); });
      }
      re = /\bas\s+([A-Za-z_]\w*)/g;
      while ((m = re.exec(l))) put(m[1], i);
      re = /\blambda\s*([^:]*):/g;
      while ((m = re.exec(l))) putList(m[1], i);
      if ((m = l.match(/^\s*(?:global|nonlocal)\s+(.+)/))) putList(m[1], i);
      re = /([A-Za-z_]\w*)\s*:=/g;
      while ((m = re.exec(l))) put(m[1], i);
    }
    return { names: names, star: star };
  }

  /** Index of the first ':' at bracket depth 0 (not part of ':='), or -1. */
  function topColon(s, from) {
    let d = 0;
    for (let k = from || 0; k < s.length; k++) {
      const ch = s[k];
      if ('([{'.indexOf(ch) >= 0) d++;
      else if (')]}'.indexOf(ch) >= 0) d--;
      else if (ch === ':' && d === 0 && s[k + 1] !== '=') return k;
    }
    return -1;
  }

  /**
   * Bracket depth per line, but an unclosed bracket stops counting as soon as a
   * line clearly starts a new statement, so one typo does not hide the rest.
   */
  function pyDepths(ml, raw) {
    const start = [], end = [];
    let stack = [], prevCode = '';
    ml.forEach(function (l, i) {
      const t = l.trim();
      if (stack.length && t && !/^[)\]}]/.test(t) && !/[(\[{,\+\-*\/%=<>]$|(and|or|not|in)$/.test(prevCode) &&
          E.indentWidth(raw[i]) <= stack[stack.length - 1].indent) stack = [];
      start.push(stack.length);
      for (let k = 0; k < l.length; k++) {
        if ('([{'.indexOf(l[k]) >= 0) stack.push({ indent: E.indentWidth(raw[i]) });
        else if (')]}'.indexOf(l[k]) >= 0) stack.pop();
      }
      end.push(stack.length);
      if (t) prevCode = t;
    });
    return { start: start, end: end };
  }

  E.register('python', function (code) {
    const P = E.prepare(code, { lineComment: ['#'], strings: ['"', "'"], triple: true });
    const raw = P.raw, ml = P.ml, N = raw.length;
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };
    const skip = new Set();

    E.stringIssues(P, 'python').forEach(add);
    E.checkBrackets(P, 'python').forEach(add);

    const depth = pyDepths(ml, raw);
    const isCont = function (i) {
      return depth.start[i] > 0 || P.inside[i] || (i > 0 && /\\\s*$/.test(ml[i - 1]));
    };
    const defs = collectDefs(ml);
    const spaces = function (n) { return new Array(n + 1).join(' '); };
    const reindent = function (i, n) { return spaces(n) + raw[i].replace(/^[ \t]*/, ''); };

    /* ---------------- structure: colons, indentation, blocks ---------------- */
    (function structure() {
      const stack = [0];
      const classes = [], funcs = [];
      let prev = null, decorator = '';
      for (let i = 0; i < N; i++) {
        const t = ml[i].trim();
        if (!t || isCont(i)) continue;

        let end = i;
        while (end + 1 < N && (/\\\s*$/.test(ml[end]) ||
          (depth.end[end] > 0 && (/[(\[{,+\-*\/]\s*$|\b(and|or|not)\s*$/.test(ml[end]) || E.indentWidth(raw[end + 1]) > E.indentWidth(raw[i]))))) end++;

        const lead = E.indentOf(raw[i]);
        const indent = E.indentWidth(raw[i]);
        if (/\t/.test(lead) && / /.test(lead)) {
          add({
            type: 'syntax', line: i + 1, col: 1,
            title: 'Tabs and spaces mixed in indentation',
            message: 'TabError: inconsistent use of tabs and spaces in indentation',
            what: 'The indentation at the start of this line contains both tab characters and spaces.',
            why: 'Python uses indentation to decide which lines belong to which block. A tab and a few spaces can look identical on screen but count differently, so Python refuses to guess.',
            how: 'Indent with spaces only (4 spaces per level is the standard). Most editors can convert tabs to spaces automatically.',
            fix: E.fixReplace(i + 1, lead.replace(/\t/g, '    ') + raw[i].slice(lead.length))
          });
        }

        const logical = ml.slice(i, end + 1).join(' ');
        const kwm = t.match(/^(?:async\s+)?(if|elif|else|for|while|def|class|try|except|finally|with|match|case)\b/);
        let kw = kwm ? kwm[1] : null;
        let opener = /:\s*$/.test(logical.trim());

        if (kw === 'match' || kw === 'case') { if (!opener) kw = null; }
        else if (kw) {
          if (/^else\s+if\b/.test(t)) {
            const p = ml[i].indexOf('else');
            add({
              type: 'syntax', line: i + 1, col: p + 1,
              title: '`else if` should be written `elif`',
              message: 'SyntaxError: expected \':\'',
              what: 'This line uses `else if`, which is how other languages (like JavaScript, Java or C++) write it.',
              why: 'Python has a special keyword for this: `elif` (short for "else if"). Writing `else if` makes Python expect a colon straight after `else`.',
              how: 'Replace `else if` with `elif`.',
              fix: E.fixReplace(i + 1, raw[i].replace(/\belse\s+if\b/, 'elif'))
            });
          }
          if (kw === 'def' && !/^(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(/.test(t)) {
            const dm = raw[i].match(/^(\s*(?:async\s+)?def\s+[A-Za-z_]\w*)\s*:?/);
            add({
              type: 'syntax', line: i + 1, col: 1,
              title: 'Function definition is missing `()`',
              message: "SyntaxError: expected '('",
              what: 'This `def` line does not have parentheses after the function name.',
              why: 'Every function definition needs parentheses — even when the function takes no inputs — so Python knows where the parameter list is.',
              how: 'Add `()` after the function name, with any parameters inside them.',
              fix: dm ? E.fixReplace(i + 1, raw[i].replace(/^(\s*(?:async\s+)?def\s+[A-Za-z_]\w*)\s*:?\s*$/, '$1():')) : null,
              example: dm ? null : { bad: 'def greet:', good: 'def greet():' }
            });
          }
          const colonAt = topColon(logical, kwm[0].length);
          if (colonAt < 0) {
            const word = { if: 'if statement', elif: 'elif', else: 'else', for: 'for loop', while: 'while loop', def: 'function definition', class: 'class definition', try: 'try', except: 'except', finally: 'finally', with: 'with statement' }[kw];
            add({
              type: 'syntax', line: end + 1, col: E.codeEnd(ml[end]) + 1,
              title: 'Missing colon `:` after ' + word,
              message: "SyntaxError: expected ':'",
              what: 'The `' + kw + '` line does not end with a colon.',
              why: 'In Python, every line that starts a block (`if`, `for`, `while`, `def`, `class`, `else` …) must end with `:`. The colon tells Python "the indented lines below belong to this".',
              how: 'Add `:` at the end of the line.',
              fix: E.fixReplace(end + 1, E.insertAtCodeEnd(raw[end], ml[end], ':'))
            });
            opener = true;
          }
        }

        // Indentation rules.
        let eff = indent;
        const top = stack[stack.length - 1];
        if (prev && prev.opener) {
          if (indent <= prev.indent) {
            const blockName = prev.kw ? "'" + prev.kw + "' statement" : 'the line';
            add({
              type: 'syntax', line: i + 1, col: 1,
              title: 'Expected an indented block',
              message: 'IndentationError: expected an indented block after ' + (prev.kw === 'def' ? 'function definition' : blockName) + ' on line ' + (prev.i + 1),
              what: 'Line ' + (prev.i + 1) + ' ends with `:` and starts a block, but this line is not indented underneath it.',
              why: 'Python uses indentation (spaces at the start of a line) instead of curly braces to group code. After a line ending in `:`, at least one line must be indented further to form the block.',
              how: 'Indent this line by 4 more spaces than line ' + (prev.i + 1) + '. If the block should be empty for now, write `pass` inside it.',
              fix: E.fixReplace(i + 1, reindent(i, prev.indent + 4))
            });
            eff = prev.indent + 4;
          }
          stack.push(eff);
        } else if (indent > top) {
          add({
            type: 'syntax', line: i + 1, col: 1,
            title: 'Unexpected indentation',
            message: 'IndentationError: unexpected indent',
            what: 'This line is indented more than the line before it, but nothing above it starts a new block.',
            why: 'Extra indentation is only allowed after a line that ends with `:` (like `if`, `for` or `def`). Elsewhere, Python reads the extra spaces as a mistake.',
            how: 'Remove the extra spaces so this line lines up with the code around it.',
            fix: E.fixReplace(i + 1, reindent(i, top))
          });
          eff = top;
        } else if (indent < top) {
          while (stack.length > 1 && stack[stack.length - 1] > indent) stack.pop();
          const outer = stack[stack.length - 1];
          if (outer !== indent) {
            add({
              type: 'syntax', line: i + 1, col: 1,
              title: 'Indentation does not line up',
              message: 'IndentationError: unindent does not match any outer indentation level',
              what: 'This line is indented by ' + indent + ' spaces, which does not match any of the blocks above it.',
              why: 'When you move back out of a block, the line must line up exactly with an earlier level (for example 0, 4 or 8 spaces). Being off by even one space confuses Python.',
              how: 'Line this up with the block it belongs to (' + outer + ' spaces here).',
              fix: E.fixReplace(i + 1, reindent(i, outer))
            });
            eff = outer;
          }
        }

        while (classes.length && eff <= classes[classes.length - 1].indent) classes.pop();
        while (funcs.length && eff <= funcs[funcs.length - 1]) funcs.pop();
        const cls = classes[classes.length - 1];
        if (cls && cls.body == null) cls.body = eff;

        if (kw === 'def' && cls && eff === cls.body && !/@(staticmethod)\b/.test(decorator)) {
          const pm = ml[i].match(/def\s+([A-Za-z_]\w*)\s*\(([^)]*)/);
          if (pm) {
            const first = (pm[2].split(',')[0] || '').trim().split(/[:=]/)[0].trim();
            const expected = /@classmethod\b/.test(decorator) ? 'cls' : 'self';
            if (first !== expected && first !== 'self' && first !== 'cls') {
              const open = raw[i].indexOf('(');
              const insert = pm[2].trim() ? expected + ', ' : expected;
              add({
                type: 'runtime', line: i + 1, col: open + 2,
                title: 'Method `' + pm[1] + '` is missing `' + expected + '`',
                message: 'TypeError: ' + (cls.name || 'Class') + '.' + pm[1] + '() takes ' + (pm[2].trim() ? pm[2].split(',').length : 0) + ' positional argument' + (pm[2].split(',').length === 1 && pm[2].trim() ? '' : 's') + ' but ' + ((pm[2].trim() ? pm[2].split(',').length : 0) + 1) + ' were given',
                what: '`' + pm[1] + '` is defined inside a class, but its first parameter is not `' + expected + '`.',
                why: 'When you call a method like `obj.' + pm[1] + '()`, Python automatically passes the object itself as the first argument. Without a `' + expected + '` parameter to receive it, the call fails with "takes N arguments but N+1 were given".',
                how: 'Add `' + expected + '` as the first parameter of the method.',
                fix: E.fixReplace(i + 1, E.replaceRange(raw[i], open + 1, open + 1, insert))
              });
            }
          }
        }
        if (kw === 'class') {
          const cn = t.match(/^class\s+([A-Za-z_]\w*)/);
          classes.push({ indent: eff, body: null, name: cn ? cn[1] : '' });
        }
        if (kw === 'def') funcs.push(eff);

        if (/^return\b/.test(t) && !funcs.length) {
          add({
            type: 'syntax', line: i + 1, col: E.indentOf(raw[i]).length + 1,
            title: '`return` used outside a function',
            message: "SyntaxError: 'return' outside function",
            what: 'This `return` is not inside any function (`def`).',
            why: '`return` sends a value back from a function to whoever called it. Outside a function there is nobody to return to, so Python does not allow it. Often this happens when the line lost its indentation.',
            how: 'Indent the line so it sits inside the function body, or use `print()` if you just want to show the value.',
            example: { bad: 'def total(a, b):\n    result = a + b\nreturn result', good: 'def total(a, b):\n    result = a + b\n    return result' }
          });
        }

        // while-loop checks.
        if (kw === 'while' && opener) {
          let last = i, bodyIndent = null;
          for (let j = end + 1; j < N; j++) {
            if (!ml[j].trim() || isCont(j)) { if (ml[j].trim()) last = j; continue; }
            const w = E.indentWidth(raw[j]);
            if (w <= eff) break;
            if (bodyIndent == null) bodyIndent = w;
            last = j;
          }
          const body = ml.slice(end + 1, last + 1).join('\n');
          if (bodyIndent != null) {
            if (/^while\s+(True|1)\s*:/.test(t) && !/\b(break|return|raise)\b|sys\.exit|\bexit\(|\bquit\(/.test(body)) {
              add({
                type: 'logical', line: i + 1, col: 1,
                title: 'Infinite loop: `while True` never stops',
                message: 'No error — the program just never finishes',
                what: 'This `while True:` loop has no `break` (or `return`) inside it.',
                why: '`while True` repeats forever unless something inside the loop exits it. Without a `break`, the program gets stuck and must be stopped by hand.',
                how: 'Add a condition inside the loop that runs `break` when the work is done.',
                example: { bad: 'while True:\n    answer = input("Type quit to stop: ")', good: 'while True:\n    answer = input("Type quit to stop: ")\n    if answer == "quit":\n        break' }
              });
            }
            const wm = t.match(/^while\s+([A-Za-z_]\w*)\s*(<=|<|>=|>|!=)\s*[^:]+:/);
            if (wm && !new RegExp('\\b' + wm[1] + '\\s*(?:[-+*/%]|//|\\*\\*)?=(?!=)|\\bfor\\s+' + wm[1] + '\\b|\\b(break|return)\\b').test(body)) {
              const step = wm[2] === '<' || wm[2] === '<=' ? ' += 1' : wm[2] === '!=' ? null : ' -= 1';
              add({
                type: 'logical', line: i + 1, col: 1,
                title: 'Infinite loop: `' + wm[1] + '` never changes',
                message: 'No error — the program just never finishes',
                what: 'The loop keeps going while `' + t.replace(/^while\s+/, '').replace(/:\s*$/, '') + '`, but nothing inside the loop changes `' + wm[1] + '`.',
                why: 'If the variable in the condition never changes, the condition stays true forever and the loop never ends.',
                how: step ? 'Update `' + wm[1] + '` inside the loop, for example with `' + wm[1] + step + '` at the end of the body.' : 'Change `' + wm[1] + '` inside the loop so the condition eventually becomes false.',
                fix: step ? E.fixInsert(last + 2, spaces(bodyIndent) + wm[1] + step) : null,
                example: step ? null : { bad: t, good: t + '\n    # ... update ' + wm[1] + ' here' }
              });
            }
          }
        }

        decorator = /^@/.test(t) ? t : '';
        prev = { i: i, indent: eff, opener: opener, kw: kw };
        i = end;
      }
    })();

    /* ---------------- line-level checks ---------------- */
    for (let i = 0; i < N; i++) {
      const l = ml[i], r = raw[i];
      if (!l.trim()) continue;
      let m;

      // Python 2 print statement.
      if (/^\s*print\s+(?![=(.,)\]]|>>)\S/.test(l)) {
        const e = E.codeEnd(l);
        const pm = r.slice(0, e).match(/^(\s*)print\s+(.*)$/);
        add({
          type: 'syntax', line: i + 1, col: E.indentOf(r).length + 1,
          title: '`print` needs parentheses',
          message: "SyntaxError: Missing parentheses in call to 'print'. Did you mean print(...)?",
          what: 'This line uses `print` without parentheses, like `print "Hello"`.',
          why: 'In Python 3, `print` is a function, and functions are always called with parentheses. The old style without parentheses only worked in Python 2.',
          how: 'Put what you want to print inside `print( )`.',
          fix: pm ? E.fixReplace(i + 1, pm[1] + 'print(' + pm[2] + ')' + r.slice(e)) : null
        });
        skip.add(i + ':print');
      }

      // print(Hello World) — text without quotes.
      if ((m = l.match(/\bprint\s*\(\s*([A-Za-z_]\w*(?:\s+[A-Za-z_]\w*)+[!.?]?)\s*\)/))) {
        const words = m[1].split(/\s+/);
        if (!words.some(function (w) { return KW.has(w) || defs.names.has(w); })) {
          const s = l.indexOf(m[1], m.index);
          add({
            type: 'syntax', line: i + 1, col: s + 1,
            title: 'Text is missing quotation marks',
            message: 'SyntaxError: invalid syntax. Perhaps you forgot a comma?',
            what: 'The words `' + m[1] + '` are written without quotes inside `print()`.',
            why: 'Python reads words without quotes as variable names. Several names in a row with only spaces between them is not valid code. Text (a "string") must be wrapped in quotes.',
            how: 'Wrap the text in quotes: `"' + m[1] + '"`.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, s, s + m[1].length, '"' + r.slice(s, s + m[1].length) + '"'))
          });
          words.forEach(function (w) { skip.add(i + ':' + w); });
        }
      }

      // i++ / i--
      if ((m = l.match(/^(\s*)([A-Za-z_][\w.\[\]]*)\s*(\+\+|--)\s*$/))) {
        const e = E.codeEnd(l);
        add({
          type: 'syntax', line: i + 1, col: l.indexOf(m[3]) + 1,
          title: '`' + m[3] + '` does not exist in Python',
          message: 'SyntaxError: invalid syntax',
          what: '`' + m[2] + m[3] + '` uses the increment/decrement operator from C, Java or JavaScript.',
          why: 'Python does not have `++` or `--` operators. To add or subtract 1 you use an augmented assignment instead.',
          how: 'Write `' + m[2] + ' ' + m[3][0] + '= 1`.',
          fix: E.fixReplace(i + 1, m[1] + m[2] + ' ' + m[3][0] + '= 1' + r.slice(e))
        });
      }

      // &&, ||, !
      const ops = [];
      const opRe = /&&|\|\||!(?!=)/g;
      while ((m = opRe.exec(l))) ops.push({ i: m.index, op: m[0] });
      if (ops.length) {
        let s = r;
        for (let k = ops.length - 1; k >= 0; k--) {
          const o = ops[k];
          const rep = o.op === '&&' ? 'and' : o.op === '||' ? 'or' : 'not ';
          const pre = o.op === '!' || /\s$/.test(s.slice(0, o.i)) ? '' : ' ';
          const post = o.op === '!' || /^\s/.test(s.slice(o.i + o.op.length)) ? '' : ' ';
          s = E.replaceRange(s, o.i, o.i + o.op.length, pre + rep + post);
        }
        const list = Array.from(new Set(ops.map(function (o) { return o.op; })));
        const names = list.map(function (o) { return '`' + o + '` → `' + (o === '&&' ? 'and' : o === '||' ? 'or' : 'not') + '`'; }).join(', ');
        add({
          type: 'syntax', line: i + 1, col: ops[0].i + 1,
          title: 'Logical operators from other languages (' + list.join(' ') + ')',
          message: 'SyntaxError: invalid syntax',
          what: 'This line uses ' + list.map(function (o) { return '`' + o + '`'; }).join(', ') + ' as logical operators.',
          why: 'Python spells its logical operators as English words: `and`, `or` and `not`. The symbols come from languages like C, Java and JavaScript.',
          how: 'Replace them: ' + names + '.',
          fix: E.fixReplace(i + 1, s.replace(/\s+$/, ''))
        });
      }

      // Backwards / old operators.
      if (/=<|(?<![=!<>])=>|<>/.test(l)) {
        const op = l.match(/=<|(?<![=!<>])=>|<>/)[0];
        const rep = { '=<': '<=', '=>': '>=', '<>': '!=' }[op];
        add({
          type: 'syntax', line: i + 1, col: l.indexOf(op) + 1,
          title: 'Invalid operator `' + op + '`',
          message: 'SyntaxError: invalid syntax',
          what: '`' + op + '` is not a Python operator.',
          why: op === '<>' ? '`<>` meant "not equal" in very old Python 2. Python 3 only understands `!=`.' : 'Comparison operators always put the `=` last: `<=` and `>=`.',
          how: 'Use `' + rep + '` instead.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, l.indexOf(op), l.indexOf(op) + 2, rep))
        });
      }

      // Assignment inside a condition.
      if ((m = l.match(/^(\s*)(if|elif|while)\b/))) {
        const start = m[0].length;
        const colon = topColon(l, start);
        const cond = l.slice(start, colon < 0 ? l.length : colon);
        const k = E.cl.bareAssign(cond);
        if (k >= 0) {
          const pos = start + k;
          add({
            type: 'syntax', line: i + 1, col: pos + 1,
            title: 'Assignment `=` used instead of comparison `==`',
            message: "SyntaxError: invalid syntax. Maybe you meant '==' or ':=' instead of '='?",
            what: 'The condition `' + cond.trim() + '` uses a single `=`.',
            why: 'A single `=` stores a value in a variable. To check whether two values are equal you need a double `==`. Python refuses a plain assignment inside `' + m[2] + '` to protect you from this classic bug.',
            how: 'Use `==` to compare.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + 1, '=='))
          });
        }
      }

      // `is` with a literal.
      if ((m = l.match(/\bis\s+(not\s+)?(-?\d+(?:\.\d+)?\b|["'])/))) {
        add({
          type: 'logical', line: i + 1, col: m.index + 1,
          title: '`is` used to compare values',
          message: 'SyntaxWarning: "is" with a literal. Did you mean "=="?',
          what: 'This line uses `is' + (m[1] ? ' not' : '') + '` to compare with a number or text.',
          why: '`is` checks whether two things are the very same object in memory, not whether they have the same value. It can work by luck for small numbers, then fail for others.',
          how: 'Use `' + (m[1] ? '!=' : '==') + '` to compare values. Keep `is` for `None`, `True` and `False`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + m[0].length - m[2].length, m[1] ? '!= ' : '== '))
        });
      }

      // == None / != None
      if ((m = l.match(/(==|!=)\s*None\b/))) {
        add({
          type: 'style', line: i + 1, col: m.index + 1,
          title: 'Compare with `None` using `is`',
          message: 'PEP 8: comparison to None should be \'if cond is None:\'',
          what: 'This line compares with `None` using `' + m[1] + '`.',
          why: 'There is only one `None` object, so the recommended (and more reliable) way to check for it is with `is` / `is not`.',
          how: 'Write `' + (m[1] === '==' ? 'is None' : 'is not None') + '`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + m[0].length, m[1] === '==' ? 'is None' : 'is not None'))
        });
      }

      // Mutable default argument.
      if ((m = l.match(/^\s*def\s+([A-Za-z_]\w*)\s*\(.*?\b([A-Za-z_]\w*)\s*=\s*(\[\s*\]|\{\s*\}|list\(\)|dict\(\))/))) {
        add({
          type: 'logical', line: i + 1, col: l.indexOf(m[2] + '') + 1,
          title: 'Mutable default argument `' + m[2] + '=' + m[3] + '`',
          message: 'No error — but values leak between calls',
          what: 'The parameter `' + m[2] + '` uses `' + m[3] + '` as its default value.',
          why: 'Python creates the default value only once, when the function is defined. Every call that uses the default shares the same list/dict, so items from earlier calls "magically" appear in later ones.',
          how: 'Use `None` as the default and create a new empty list/dict inside the function.',
          example: {
            bad: 'def ' + m[1] + '(item, ' + m[2] + '=' + m[3] + '):\n    ' + m[2] + '.append(item)',
            good: 'def ' + m[1] + '(item, ' + m[2] + '=None):\n    if ' + m[2] + ' is None:\n        ' + m[2] + ' = ' + (m[3].indexOf('{') >= 0 || m[3] === 'dict()' ? '{}' : '[]') + '\n    ' + m[2] + '.append(item)'
          }
        });
      }

      // Misspelled methods: .apend(
      const mr = /\.([A-Za-z_]\w*)\s*\(/g;
      while ((m = mr.exec(l))) {
        const name = m[1];
        if (METHODS.indexOf(name) >= 0 || defs.names.has(name) || name.length < 4) continue;
        if (new RegExp('def\\s+' + name + '\\b').test(P.masked)) continue;
        const sug = E.closest(name, METHODS, name.length >= 6 ? 2 : 1);
        if (!sug) continue;
        add({
          type: 'runtime', line: i + 1, col: m.index + 2,
          title: 'Unknown method `.' + name + '()` (did you mean `.' + sug + '()`?)',
          message: "AttributeError: object has no attribute '" + name + "'",
          what: 'The code calls `.' + name + '()`, but there is no method with that name.',
          why: 'Method names must be spelled exactly right. `.' + name + '` looks like a typo of the built-in method `.' + sug + '()`.',
          how: 'Change `.' + name + '` to `.' + sug + '`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index + 1, m.index + 1 + name.length, sug))
        });
      }
    }

    E.cl.divZero(P, 'python').forEach(add);

    /* ---------------- value/type tracking (sequential) ---------------- */
    (function types() {
      const kinds = {}, lists = {}, dicts = {};
      const reported = new Set();
      const grows = function (n) {
        return new RegExp('\\b' + n + '\\s*(\\.(append|insert|extend|update|setdefault)\\s*\\(|\\+=|\\[[^\\]]*\\]\\s*=(?!=))').test(P.masked);
      };
      for (let i = 0; i < N; i++) {
        const l = ml[i], r = raw[i];
        if (!l.trim()) continue;
        let m;

        // "text" + number
        const c1 = /(["'])[ ]*\1\s*\+\s*([A-Za-z_]\w*)\b(?![\w(\[.])/g;
        const c2 = /(?<![\w.])([A-Za-z_]\w*)\s*\+\s*[rRbBfF]?(["'])/g;
        [[c1, 2], [c2, 1]].forEach(function (pair) {
          const re = pair[0];
          let mm;
          while ((mm = re.exec(l))) {
            const name = mm[pair[1]];
            const k = kinds[name];
            if (!k || (k.t !== 'int' && k.t !== 'float')) continue;
            const pos = mm.index + mm[0].lastIndexOf(name, pair[1] === 1 ? name.length : undefined);
            const at = pair[1] === 1 ? mm.index : l.indexOf(name, mm.index + 1);
            add({
              type: 'runtime', line: i + 1, col: at + 1,
              title: 'Joining text and a number with `+`',
              message: pair[1] === 2 ? 'TypeError: can only concatenate str (not "' + k.t + '") to str' : "TypeError: unsupported operand type(s) for +: '" + k.t + "' and 'str'",
              what: '`' + name + '` holds a number (set on line ' + (k.line + 1) + '), and this line tries to glue it to text with `+`.',
              why: 'Python will not mix text (`str`) and numbers (`' + k.t + '`) with `+`, because it cannot know whether you want maths or joining. You have to convert the number to text first.',
              how: 'Wrap the number with `str()`: `str(' + name + ')`. Even easier: use an f-string such as `f"... {' + name + '} ..."`, or pass it to `print` separated by a comma.',
              fix: E.fixReplace(i + 1, E.replaceRange(r, at, at + name.length, 'str(' + name + ')'))
            });
            void pos;
          }
        });

        // input() values used as numbers
        Object.keys(kinds).forEach(function (name) {
          const k = kinds[name];
          if (k.t !== 'input' || reported.has(name)) return;
          const n = E.escRe(name);
          const tests = [
            { re: new RegExp('(?<![\\w.])' + n + '\\s*(-|/|//|%|\\*\\*)\\s*[\\w(]|[\\w)]\\s*(-|/|//|%)\\s*' + n + '\\b'), msg: "TypeError: unsupported operand type(s) for -: 'str' and 'int'", kind: 'runtime' },
            { re: new RegExp('(?<![\\w.])' + n + '\\s*\\+\\s*\\d|\\d\\s*\\+\\s*' + n + '\\b'), msg: 'TypeError: can only concatenate str (not "int") to str', kind: 'runtime' },
            { re: new RegExp('(?<![\\w.])' + n + '\\s*(<=|>=|<|>)\\s*-?\\d|\\d\\s*(<=|>=|<|>)\\s*' + n + '\\b'), msg: "TypeError: '>' not supported between instances of 'str' and 'int'", kind: 'runtime' },
            { re: new RegExp('\\brange\\s*\\(\\s*' + n + '\\s*\\)'), msg: "TypeError: 'str' object cannot be interpreted as an integer", kind: 'runtime' },
            { re: new RegExp('(?<![\\w.])' + n + '\\s*\\*\\s*\\d|\\d\\s*\\*\\s*' + n + '\\b'), msg: 'No error — but text is repeated instead of multiplied ("5" * 2 gives "55")', kind: 'logical' },
            { re: new RegExp('(?<![\\w.])' + n + '\\s*==\\s*-?\\d+\\b'), msg: 'No error — but "5" == 5 is always False', kind: 'logical' }
          ];
          const hit = tests.find(function (t) { return t.re.test(l); });
          if (!hit) return;
          reported.add(name);
          const il = ml[k.line], ir = raw[k.line];
          const s = il.indexOf('input(');
          const e = E.matchClose(il, s + 5);
          const fix = s >= 0 && e > s ? E.fixReplace(k.line + 1, ir.slice(0, s) + 'int(' + ir.slice(s, e + 1) + ')' + ir.slice(e + 1)) : null;
          add({
            type: hit.kind, line: i + 1, col: l.search(new RegExp('\\b' + n + '\\b')) + 1,
            title: 'Using `input()` text as a number',
            message: hit.msg,
            what: '`' + name + '` comes from `input()` on line ' + (k.line + 1) + ', and this line uses it in a calculation or numeric comparison.',
            why: '`input()` always returns text (a string), even when the user types digits. `"5"` is not the number `5`, so maths on it either crashes or gives surprising results.',
            how: 'Convert the input to a number when you read it, with `int(input(...))` (or `float(...)` for decimals).',
            fix: fix
          });
        });

        // Constant list index out of range / missing dict key.
        Object.keys(lists).forEach(function (name) {
          const re = new RegExp('(?<![\\w.])' + E.escRe(name) + '\\s*\\[\\s*(-?\\d+)\\s*\\]', 'g');
          let mm;
          while ((mm = re.exec(l))) {
            const idx = +mm[1], len = lists[name].n;
            if (idx < len && idx >= -len) continue;
            if (grows(name)) return;
            const bp = mm.index + mm[0].lastIndexOf(mm[1]);
            add({
              type: 'runtime', line: i + 1, col: mm.index + 1,
              title: 'List index ' + idx + ' is out of range',
              message: 'IndexError: list index out of range',
              what: '`' + name + '` has ' + len + ' item' + (len === 1 ? '' : 's') + ' (line ' + (lists[name].line + 1) + '), but this line asks for position `' + idx + '`.',
              why: 'List positions start at 0, so a list with ' + len + ' items has positions 0 to ' + (len - 1) + '. Position ' + idx + ' does not exist, so Python stops with an IndexError.',
              how: 'Use a position from 0 to ' + (len - 1) + '. To get the last item you can always use `' + name + '[-1]`.',
              fix: E.fixReplace(i + 1, E.replaceRange(r, bp, bp + mm[1].length, String(Math.max(0, len - 1))))
            });
          }
        });
        Object.keys(dicts).forEach(function (name) {
          const re = new RegExp('(?<![\\w.])' + E.escRe(name) + '\\[\\s*(["\'])(.*?)\\1\\s*\\]', 'g');
          let mm;
          while ((mm = re.exec(r))) {
            if (dicts[name].keys.indexOf(mm[2]) >= 0 || grows(name)) continue;
            if (/^\s*=(?!=)/.test(r.slice(mm.index + mm[0].length))) continue;
            add({
              type: 'runtime', line: i + 1, col: mm.index + 1,
              title: 'Key `' + mm[2] + '` is not in the dictionary',
              message: "KeyError: '" + mm[2] + "'",
              what: 'The dictionary `' + name + '` (line ' + (dicts[name].line + 1) + ') only has the keys ' + dicts[name].keys.map(function (x) { return '`' + x + '`'; }).join(', ') + ', but this line reads `' + mm[2] + '`.',
              why: 'Reading a key that does not exist with square brackets makes Python stop with a KeyError. Keys are also case-sensitive, so `"Name"` and `"name"` are different.',
              how: 'Check the spelling of the key, or use `.get()`, which returns `None` (or a default you choose) instead of crashing.',
              fix: E.fixReplace(i + 1, E.replaceRange(r, mm.index, mm.index + mm[0].length, name + '.get(' + mm[1] + mm[2] + mm[1] + ')'))
            });
          }
        });

        // Update what we know about assigned names.
        if ((m = l.match(/^\s*([A-Za-z_]\w*)\s*=(?!=)\s*(.*)$/))) {
          const name = m[1], rhs = m[2].trim();
          delete kinds[name]; delete lists[name]; delete dicts[name];
          if (/^-?\d+$/.test(rhs) || /^(int|len|sum|round|abs|ord)\s*\(/.test(rhs)) kinds[name] = { t: 'int', line: i };
          else if (/^-?\d*\.\d+$/.test(rhs) || /^float\s*\(/.test(rhs)) kinds[name] = { t: 'float', line: i };
          else if (/^input\s*\(/.test(rhs) && E.matchClose(rhs, rhs.indexOf('(')) === rhs.length - 1) kinds[name] = { t: 'input', line: i };
          else if (/^\[.*\]$/.test(rhs) && E.matchClose(rhs, 0) === rhs.length - 1) {
            lists[name] = { n: E.splitTop(rhs.slice(1, -1)).filter(function (x) { return x.trim(); }).length, line: i };
          } else if (/^\{.*\}$/.test(rhs) && E.matchClose(rhs, 0) === rhs.length - 1 && /:/.test(rhs)) {
            const keys = [];
            const kr = /(["'])(.*?)\1\s*:/g;
            let km;
            while ((km = kr.exec(r))) keys.push(km[2]);
            if (keys.length) dicts[name] = { keys: keys, line: i };
          }
        }
      }
    })();

    /* ---------------- names that are never defined ---------------- */
    (function names() {
      const counts = {};
      const pool = Array.from(defs.names.keys()).concat(BUILTIN_LIST);
      for (let i = 0; i < N; i++) {
        const l = ml[i];
        if (!l.trim() || /^\s*(import|from|global|nonlocal)\b/.test(l)) continue;
        const re = /(?<![\w.])([A-Za-z_]\w*)\b/g;
        let m;
        while ((m = re.exec(l))) {
          const name = m[1], idx = m.index;
          if (KW.has(name) || SOFT.has(name) || BUILTINS.has(name) || defs.names.has(name) || /^__\w+__$/.test(name)) continue;
          const after = l.slice(idx + name.length);
          if (/^["']/.test(after) && /^[rbfuRBFU]{1,2}$/.test(name)) continue;
          if (/^\s*=(?!=)/.test(after)) continue;
          if (skip.has(i + ':' + name)) continue;
          const sug = LITERAL_FIX[name] || E.closest(name, pool, E.maxDist(name.length));
          if (defs.star && !sug) continue;
          counts[name] = (counts[name] || 0) + 1;
          if (counts[name] > 3) continue;
          const lit = !!LITERAL_FIX[name];
          add({
            type: 'runtime', line: i + 1, col: idx + 1,
            title: lit ? '`' + name + '` should be `' + sug + '`' : sug ? 'Undefined name `' + name + '` (did you mean `' + sug + '`?)' : 'Undefined name `' + name + '`',
            message: "NameError: name '" + name + "' is not defined" + (sug ? ". Did you mean: '" + sug + "'?" : ''),
            what: lit ? 'Python does not recognise the word `' + name + '`.' : 'Python tried to use something called `' + name + '`, but no variable, function or module with that name exists.',
            why: lit
              ? 'In Python the special values are written with a capital first letter: `True`, `False` and `None`. Lowercase `true`, `false` and `null` come from languages like JavaScript and Java.'
              : sug
                ? 'Names must be created (assigned, defined with `def`, or imported) before they are used, and they are case-sensitive. `' + name + '` is very likely a typo of `' + sug + '`.'
                : 'Names must be created before they are used — by assigning a value, defining it with `def`/`class`, or importing it. It may be misspelled, or created inside a function so it is not visible here.' + (/^[A-Z]?[a-z]+$/.test(name) && name.length > 2 ? ' If you meant the text "' + name + '", put it in quotes.' : ''),
            how: sug ? 'Change `' + name + '` to `' + sug + '`.' : 'Create `' + name + '` before this line by giving it a value, check the spelling, or add the missing `import`.',
            fix: sug ? E.fixReplace(i + 1, E.replaceWord(raw[i], l, name, sug, '(?<![\\w.])')) : null,
            example: sug ? null : { bad: raw[i].trim(), good: name + ' = ...  # give it a value first\n' + raw[i].trim() }
          });
        }
      }
    })();

    /* ---------------- top-level call before the function is defined ---------------- */
    (function callBeforeDef() {
      const topDefs = {};
      ml.forEach(function (l, i) {
        const m = l.match(/^def\s+([A-Za-z_]\w*)/);
        if (m && topDefs[m[1]] == null) topDefs[m[1]] = i;
      });
      Object.keys(topDefs).forEach(function (name) {
        const d = topDefs[name];
        if (defs.names.get(name) !== d) return;
        for (let i = 0; i < d; i++) {
          const l = ml[i];
          if (!l.trim() || /^\s/.test(raw[i]) || isCont(i)) continue;
          const m = l.match(new RegExp('(?<![\\w.])' + E.escRe(name) + '\\s*\\('));
          if (!m) continue;
          add({
            type: 'runtime', line: i + 1, col: m.index + 1,
            title: 'Function `' + name + '` is called before it is defined',
            message: "NameError: name '" + name + "' is not defined",
            what: '`' + name + '()` is called on line ' + (i + 1) + ', but `def ' + name + '` only appears later, on line ' + (d + 1) + '.',
            why: 'Python runs a file from top to bottom. When it reaches this call, the `def` has not run yet, so the function does not exist.',
            how: 'Move the `def ' + name + '(...)` block above the first place you call it (or put your main code at the bottom of the file).',
            example: { bad: raw[i].trim() + '\n\ndef ' + name + '(...):\n    ...', good: 'def ' + name + '(...):\n    ...\n\n' + raw[i].trim() }
          });
          return;
        }
      });
    })();

    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
