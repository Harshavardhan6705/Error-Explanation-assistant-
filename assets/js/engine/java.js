/* Error Explanation Assistant — Java analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;
  const C = E.cl;

  const KEYWORDS = new Set(('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally ' +
    'float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super ' +
    'switch synchronized this throw throws transient try void volatile while var record yield true false null sealed permits').split(' '));
  const KNOWN = new Set(('System String Math Integer Double Boolean Character Long Float Short Byte Object Scanner ArrayList List HashMap Map HashSet Set ' +
    'Arrays Collections Random Exception RuntimeException IllegalArgumentException IllegalStateException NullPointerException ArithmeticException ' +
    'ArrayIndexOutOfBoundsException NumberFormatException IOException InterruptedException Thread StringBuilder LinkedList Iterator Optional LocalDate ' +
    'LocalDateTime Override Deprecated FunctionalInterface SuppressWarnings Comparable Comparator Runnable Iterable Number Void Queue Deque ArrayDeque ' +
    'Stack TreeMap TreeSet LinkedHashMap Objects Stream Collectors args length main T E K V').split(' '));
  const IMPORTS = {
    Scanner: 'java.util.Scanner', ArrayList: 'java.util.ArrayList', List: 'java.util.List', HashMap: 'java.util.HashMap', Map: 'java.util.Map',
    HashSet: 'java.util.HashSet', Set: 'java.util.Set', Arrays: 'java.util.Arrays', Collections: 'java.util.Collections', Random: 'java.util.Random',
    LinkedList: 'java.util.LinkedList', Iterator: 'java.util.Iterator', Queue: 'java.util.Queue', Deque: 'java.util.Deque', ArrayDeque: 'java.util.ArrayDeque',
    Stack: 'java.util.Stack', TreeMap: 'java.util.TreeMap', TreeSet: 'java.util.TreeSet', LinkedHashMap: 'java.util.LinkedHashMap', Optional: 'java.util.Optional',
    Objects: 'java.util.Objects', LocalDate: 'java.time.LocalDate', LocalDateTime: 'java.time.LocalDateTime', IOException: 'java.io.IOException'
  };
  const METHODS = {
    String: ['length', 'charAt', 'equals', 'equalsIgnoreCase', 'substring', 'indexOf', 'lastIndexOf', 'toUpperCase', 'toLowerCase', 'trim', 'strip',
      'split', 'contains', 'replace', 'replaceAll', 'isEmpty', 'isBlank', 'startsWith', 'endsWith', 'compareTo', 'compareToIgnoreCase', 'toCharArray',
      'concat', 'matches', 'repeat', 'chars', 'format', 'valueOf', 'join', 'hashCode', 'toString', 'getBytes', 'lines'],
    Scanner: ['nextInt', 'nextLine', 'next', 'nextDouble', 'nextBoolean', 'nextLong', 'nextFloat', 'nextShort', 'nextByte', 'hasNext', 'hasNextInt',
      'hasNextLine', 'hasNextDouble', 'close', 'useDelimiter'],
    ArrayList: ['add', 'get', 'set', 'remove', 'size', 'isEmpty', 'contains', 'clear', 'indexOf', 'sort', 'forEach', 'addAll', 'toArray', 'iterator',
      'stream', 'removeIf', 'subList', 'lastIndexOf', 'equals', 'toString', 'containsAll', 'removeAll'],
    Math: ['sqrt', 'pow', 'abs', 'max', 'min', 'round', 'floor', 'ceil', 'random', 'PI', 'E', 'log', 'log10', 'exp', 'sin', 'cos', 'tan', 'cbrt',
      'hypot', 'signum', 'toRadians', 'toDegrees', 'floorDiv', 'floorMod', 'addExact', 'multiplyExact']
  };
  METHODS.List = METHODS.ArrayList;
  const SPECIAL = { bool: 'boolean', string: 'String', Int: 'int', integer: 'int', Str: 'String', println: 'System.out.println', print: 'System.out.print', printf: 'System.out.printf' };

  E.register('java', function (code) {
    const P = E.prepare(code, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'"] });
    const raw = P.raw, ml = P.ml, N = raw.length;
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };
    const info = C.blockInfo(P, 'java');
    const declared = C.declaredNames(P, 'java');
    const skipTok = new Set();

    E.stringIssues(P, 'java').forEach(add);
    E.checkBrackets(P, 'java').forEach(add);

    // Collect variable types.
    const types = {};
    let m;
    const tre = /\b(String|string|Scanner|ArrayList|List|int|long|double|float|char|boolean|short|byte)\s*(<[^<>;]*>)?(\s*\[\s*\])?\s+([A-Za-z_]\w*)\s*(?=[=;,):])/g;
    while ((m = tre.exec(P.masked))) {
      const t = m[1] === 'string' ? 'String' : m[1];
      types[m[4]] = m[3] ? t + '[]' : t;
    }
    const intVars = new Set(Object.keys(types).filter(function (k) { return /^(int|long|short|byte)$/.test(types[k]); }));

    for (let i = 0; i < N; i++) {
      const l = ml[i], r = raw[i];
      if (!l.trim()) continue;

      // Multi-character char literal: 'hello'
      const cr = /'( {2,})'/g;
      while ((m = cr.exec(l))) {
        const inner = r.slice(m.index + 1, m.index + 1 + m[1].length);
        if (/^\\(u[0-9a-fA-F]{4}|[0-7]{1,3})$/.test(inner)) continue;
        add({
          type: 'compile', line: i + 1, col: m.index + 1,
          title: 'Text in single quotes',
          message: 'error: unclosed character literal',
          what: "`'" + inner + "'` puts several characters inside single quotes.",
          why: "In Java, single quotes are only for one character (`char`), like `'A'`. Text with more than one character is a `String` and must use double quotes.",
          how: 'Use double quotes: `"' + inner + '"`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + m[0].length, '"' + inner + '"'))
        });
      }

      // System.out.printIn / system.out / System.Out
      m = l.match(/(?<![\w.])([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)\s*\(/);
      if (m && (m[1] === 'System' || E.closest(m[1], ['System'], 2))) {
        const fixes = [];
        const sys = 'System';
        const seg = m[2] === 'out' || m[2] === 'err' || m[2] === 'in' ? m[2] : (E.closest(m[2], ['out', 'err'], 1) || null);
        const meth = ['println', 'print', 'printf', 'format', 'flush', 'write'].indexOf(m[3]) >= 0 ? m[3] : E.closest(m[3], ['println', 'print', 'printf'], 2);
        if (seg && meth && (m[1] !== sys || m[2] !== seg || m[3] !== meth)) {
          const before = m[1] + '.' + m[2] + '.' + m[3];
          const after = sys + '.' + seg + '.' + meth;
          if (m[1] !== sys) fixes.push('`' + m[1] + '` → `System`');
          if (m[2] !== seg) fixes.push('`' + m[2] + '` → `' + seg + '`');
          if (m[3] !== meth) fixes.push('`' + m[3] + '` → `' + meth + '`' + (m[3] === 'printIn' ? ' (that is a lowercase L, not a capital i)' : ''));
          const start = m.index;
          const len = m[0].replace(/\s*\($/, '').length;
          add({
            type: 'compile', line: i + 1, col: start + 1,
            title: 'Misspelled `' + after + '`',
            message: m[1] !== sys ? 'error: package ' + m[1] + ' does not exist' : 'error: cannot find symbol\n  symbol:   method ' + m[3] + '(String)\n  location: variable out of type PrintStream',
            what: 'This line calls `' + before + '(...)`, which does not exist.',
            why: 'Java is case-sensitive and every letter must match exactly. The correct call is `' + after + '`. ' + (m[3] === 'printIn' ? '`printIn` with a capital I is an extremely common typo — the method is `println`, short for "print line".' : ''),
            how: 'Fix the spelling: ' + fixes.join(', ') + '.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, start, start + len, after))
          });
          [m[1], m[2], m[3]].forEach(function (w) { skipTok.add(i + ':' + w); });
        }
      }

      // Method typos on typed variables: name.lenght(), sc.nextint(), Math.squareroot()
      const mr = /(?<![\w.])([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)(\s*\()?/g;
      while ((m = mr.exec(l))) {
        const obj = m[1], meth = m[2], call = !!m[3];
        const t = obj === 'Math' ? 'Math' : types[obj];
        if (!t) continue;
        const pos = m.index + m[0].indexOf(meth, obj.length);
        if (/\[\]$/.test(t)) {
          if (meth === 'length' && call) {
            add({
              type: 'compile', line: i + 1, col: pos + 1,
              title: 'Arrays use `.length` without `()`',
              message: 'error: cannot find symbol\n  symbol:   method length()',
              what: '`' + obj + '` is an array, and this line calls `' + obj + '.length()` like a method.',
              why: 'For arrays, `length` is a field (a stored value), not a method, so it has no parentheses. Strings are the opposite: they use `.length()`.',
              how: 'Write `' + obj + '.length`.',
              fix: E.fixReplace(i + 1, r.slice(0, pos + 6) + r.slice(pos + 6).replace(/^\s*\(\s*\)/, ''))
            });
          } else if (meth === 'size') {
            add({
              type: 'compile', line: i + 1, col: pos + 1,
              title: 'Arrays use `.length`, not `.size()`',
              message: 'error: cannot find symbol\n  symbol:   method size()',
              what: '`' + obj + '` is an array, but this line calls `.size()` on it.',
              why: '`.size()` belongs to collections like `ArrayList`. Plain arrays only have the `length` field.',
              how: 'Write `' + obj + '.length`.',
              fix: E.fixReplace(i + 1, r.slice(0, pos) + 'length' + r.slice(pos + 4).replace(/^\s*\(\s*\)/, ''))
            });
          }
          continue;
        }
        if (t === 'String' && meth === 'length' && !call) {
          add({
            type: 'compile', line: i + 1, col: pos + 1,
            title: 'Strings use `.length()` with parentheses',
            message: 'error: cannot find symbol\n  symbol:   variable length\n  location: variable ' + obj + ' of type String',
            what: '`' + obj + '` is a String, and this line uses `.length` without `()`.',
            why: 'For Strings, `length()` is a method, so it needs parentheses. (Arrays are the opposite: they use `.length` without parentheses.)',
            how: 'Write `' + obj + '.length()`.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, pos + 6, pos + 6, '()'))
          });
          continue;
        }
        if ((t === 'ArrayList' || t === 'List') && meth === 'length') {
          add({
            type: 'compile', line: i + 1, col: pos + 1,
            title: 'Lists use `.size()`, not `.length`',
            message: 'error: cannot find symbol\n  symbol:   ' + (call ? 'method length()' : 'variable length'),
            what: '`' + obj + '` is an ' + t + ', and this line asks for its `length`.',
            why: 'Collections like `ArrayList` report how many items they hold with the `size()` method. `length` is only for arrays and Strings.',
            how: 'Write `' + obj + '.size()`.',
            fix: E.fixReplace(i + 1, r.slice(0, pos) + 'size()' + r.slice(pos + 6).replace(/^\s*\(\s*\)/, ''))
          });
          continue;
        }
        const list = METHODS[t];
        if (!list || list.indexOf(meth) >= 0) continue;
        const sug = E.closest(meth, list, E.maxDist(meth.length));
        if (!sug) continue;
        add({
          type: 'compile', line: i + 1, col: pos + 1,
          title: 'Unknown method `' + meth + '` (did you mean `' + sug + '`?)',
          message: 'error: cannot find symbol\n  symbol:   method ' + meth + '\n  location: ' + (obj === 'Math' ? 'class Math' : 'variable ' + obj + ' of type ' + t),
          what: '`' + obj + '` is a `' + t + '`, and it has no method called `' + meth + '`.',
          why: sug.toLowerCase() === meth.toLowerCase()
            ? 'Java is case-sensitive: `' + meth + '` and `' + sug + '` are different names. Java methods use camelCase, so each new word starts with a capital letter.'
            : '`' + meth + '` looks like a typo of `' + sug + '`. Method names must match exactly.',
          how: 'Change `' + meth + '` to `' + sug + '`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + meth.length, sug))
        });
      }

      // String compared with ==
      const sr = /(?<![\w.])([A-Za-z_]\w*|"[^"]*")\s*(==|!=)\s*([A-Za-z_]\w*|"[^"]*")(?![\w(.])/g;
      while ((m = sr.exec(l))) {
        const a = m[1], b = m[3];
        const isStr = function (x) { return /^"/.test(x) || types[x] === 'String'; };
        if (!(isStr(a) && isStr(b)) || (b === 'null' || a === 'null')) continue;
        const rawExpr = r.slice(m.index, m.index + m[0].length);
        const ra = rawExpr.slice(0, rawExpr.indexOf(m[2])).trim();
        const rb = rawExpr.slice(rawExpr.indexOf(m[2]) + 2).trim();
        const target = /^"/.test(a) && !/^"/.test(b) ? b + '.equals(' + ra + ')' : ra + '.equals(' + rb + ')';
        const fixed = (m[2] === '!=' ? '!' : '') + target;
        add({
          type: 'logical', line: i + 1, col: m.index + 1,
          title: 'Strings compared with `' + m[2] + '`',
          message: 'No error — but the comparison is usually false',
          what: 'This line compares two Strings with `' + m[2] + '`.',
          why: 'For objects like Strings, `==` checks whether both sides are the *same object in memory*, not whether they contain the same text. Text typed by the user is a different object, so `==` gives false even when the words match.',
          how: 'Use `.equals()` to compare text: `' + fixed + '` (or `.equalsIgnoreCase()` to ignore capital letters).',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + m[0].length, fixed))
        });
      }

      // Type mismatches in declarations.
      if ((m = l.match(/^\s*(?:final\s+)?(int|long|short|byte|double|float|String|char|boolean)\s+([A-Za-z_]\w*)\s*=\s*(.+?)\s*;\s*$/))) {
        const t = m[1], v = m[3];
        const rv = r.slice(l.indexOf(v, l.indexOf('=')), l.indexOf(v, l.indexOf('=')) + v.length);
        let msg = null, fixed = null, why = null;
        if (/^(int|long|short|byte)$/.test(t) && /^"/.test(v)) {
          msg = 'error: incompatible types: String cannot be converted to ' + t;
          const inner = rv.slice(1, -1);
          fixed = /^-?\d+$/.test(inner) ? r.replace(rv, inner) : r.replace(new RegExp('\\b' + t + '\\b'), 'String');
          why = 'A `' + t + '` can only hold whole numbers. Anything in double quotes is text (a `String`), even if it looks like a number.';
        } else if (/^(int|long|short|byte)$/.test(t) && /^-?\d+\.\d+[dD]?$/.test(v)) {
          msg = 'error: incompatible types: possible lossy conversion from double to ' + t;
          fixed = r.replace(new RegExp('\\b' + t + '\\b'), 'double');
          why = 'An `' + t + '` can only hold whole numbers. Putting a decimal number into it would lose the part after the point, so Java refuses unless you do it on purpose.';
        } else if (t === 'float' && /^-?\d+\.\d+$/.test(v)) {
          msg = 'error: incompatible types: possible lossy conversion from double to float';
          fixed = r.replace(rv, rv + 'f');
          why = 'Decimal numbers in Java are `double` by default. To store one in a `float` you must mark it with an `f` at the end.';
        } else if (t === 'String' && /^-?\d+(\.\d+)?$/.test(v)) {
          msg = 'error: incompatible types: int cannot be converted to String';
          fixed = r.replace(rv, '"' + rv + '"');
          why = 'A `String` holds text, which must be written in double quotes. A bare number is an `int` or `double`, not text.';
        } else if (t === 'String' && /^'.'$/.test(v.replace(/ /g, 'x'))) {
          msg = 'error: incompatible types: char cannot be converted to String';
          fixed = r.replace(rv, '"' + rv.slice(1, -1) + '"');
          why = 'Single quotes create a `char` (one character). A `String` needs double quotes.';
        } else if (t === 'char' && /^"/.test(v)) {
          msg = 'error: incompatible types: String cannot be converted to char';
          fixed = rv.length === 3 ? r.replace(rv, "'" + rv.slice(1, -1) + "'") : r.replace(/\bchar\b/, 'String');
          why = 'A `char` holds exactly one character written in single quotes, like `\'A\'`. Double quotes make a `String`.';
        } else if (t === 'boolean' && /^(\d+|"[^"]*")$/.test(v)) {
          msg = 'error: incompatible types: ' + (/^"/.test(v) ? 'String' : 'int') + ' cannot be converted to boolean';
          fixed = r.replace(rv, /^(1|"true")$/.test(rv) ? 'true' : 'false');
          why = 'A `boolean` can only be `true` or `false` (without quotes). Unlike some languages, Java does not treat 1 and 0 as true and false.';
        }
        if (msg) {
          add({
            type: 'compile', line: i + 1, col: l.indexOf(v, l.indexOf('=')) + 1,
            title: 'Value does not match the type `' + t + '`',
            message: msg,
            what: 'The variable `' + m[2] + '` is declared as `' + t + '` but is given the value `' + rv + '`.',
            why: why,
            how: 'Make the value and the type match.',
            fix: E.fixReplace(i + 1, fixed)
          });
        }
      }

      // Wrong main method signature.
      if ((m = l.match(/^(\s*)((?:public|private|protected|static|final)\s+)*void\s+(main|Main)\s*\(([^)]*)\)/))) {
        const mods = (m[2] ? l.slice(m[1].length, l.indexOf('void')) : '');
        const params = m[4].replace(/\s+/g, ' ').trim();
        const goodParams = /^(final )?String ?(\[\] ?\w+|\w+ ?\[\]|\.\.\. ?\w+)$/.test(params);
        const problems = [];
        if (!/\bpublic\b/.test(mods)) problems.push('it is not `public`');
        if (!/\bstatic\b/.test(mods)) problems.push('it is not `static`');
        if (m[3] !== 'main') problems.push('it is called `Main` (capital M)');
        if (!goodParams) problems.push('its parameter is not `String[] args`');
        if (problems.length) {
          const rest = r.slice(l.indexOf(')', l.indexOf(m[3])) + 1);
          add({
            type: 'runtime', line: i + 1, col: m[1].length + 1,
            title: 'The `main` method signature is wrong',
            message: !/\bstatic\b/.test(mods) ? 'Error: Main method is not static in class, please define the main method as:\n   public static void main(String[] args)' : 'Error: Main method not found in class, please define the main method as:\n   public static void main(String[] args)',
            what: 'This looks like your program\'s starting point, but ' + problems.join(', ') + '.',
            why: 'Java only starts a program from a method that looks exactly like `public static void main(String[] args)`. The code compiles, but when you run it Java cannot find where to begin.',
            how: 'Write the line exactly as `public static void main(String[] args)`.',
            fix: E.fixReplace(i + 1, m[1] + 'public static void main(String[] args)' + rest)
          });
        }
      }
    }

    // Missing imports.
    (function () {
      const imported = new Set();
      let wildcardUtil = false, pkgLine = -1;
      ml.forEach(function (l, i) {
        const im = l.match(/^\s*import\s+([\w.]+)(\.\*)?\s*;/);
        if (im) { if (im[2]) { if (im[1] === 'java.util') wildcardUtil = true; imported.add(im[1] + '.*'); } else imported.add(im[1]); }
        if (/^\s*package\b/.test(l)) pkgLine = i;
      });
      const declaredClasses = new Set();
      const cr = /\b(?:class|interface|enum|record)\s+(\w+)/g;
      let mm;
      while ((mm = cr.exec(P.masked))) declaredClasses.add(mm[1]);
      const needed = [];
      Object.keys(IMPORTS).forEach(function (cls) {
        const full = IMPORTS[cls];
        const pkg = full.slice(0, full.lastIndexOf('.'));
        if (imported.has(full) || imported.has(pkg + '.*') || (pkg === 'java.util' && wildcardUtil) || declaredClasses.has(cls)) return;
        for (let i = 0; i < N; i++) {
          const k = ml[i].search(new RegExp('(?<![\\w.])' + cls + '\\b(?!\\s*\\.\\s*[a-z]\\w*\\s*\\()|\\bnew\\s+' + cls + '\\b|(?<![\\w.])' + cls + '\\s*\\.'));
          if (k >= 0 && !/^\s*import\b/.test(ml[i])) { needed.push({ cls: cls, full: full, line: i, col: k }); return; }
        }
      });
      if (!needed.length) return;
      const at = pkgLine >= 0 ? pkgLine + 2 : 1;
      needed.forEach(function (n) {
        add({
          type: 'compile', line: n.line + 1, col: n.col + 1,
          title: 'Missing import for `' + n.cls + '`',
          message: 'error: cannot find symbol\n  symbol:   class ' + n.cls,
          what: 'The code uses `' + n.cls + '`, but the file never imports it.',
          why: '`' + n.cls + '` is not part of the core language — it lives in the `' + n.full.slice(0, n.full.lastIndexOf('.')) + '` package. Java only knows about it after you import it at the top of the file.',
          how: 'Add `import ' + n.full + ';` at the very top of the file (above the class).',
          fix: E.fixInsert(at, 'import ' + n.full + ';')
        });
      });
    })();

    // Scanner: nextInt() followed by nextLine()
    (function () {
      const scanners = Object.keys(types).filter(function (k) { return types[k] === 'Scanner'; });
      scanners.forEach(function (sc) {
        let pending = -1;
        for (let i = 0; i < N; i++) {
          const l = ml[i];
          const num = new RegExp('\\b' + sc + '\\s*\\.\\s*(nextInt|nextDouble|nextLong|nextFloat|nextBoolean|next)\\s*\\(').test(l);
          const line = new RegExp('\\b' + sc + '\\s*\\.\\s*nextLine\\s*\\(').exec(l);
          if (line && pending >= 0) {
            add({
              type: 'logical', line: i + 1, col: line.index + 1,
              title: '`nextLine()` after `nextInt()` reads an empty line',
              message: 'No error — but the input is skipped (empty String)',
              what: '`' + sc + '.nextLine()` runs after a number was read with `nextInt()`/`nextDouble()` on line ' + (pending + 1) + '.',
              why: '`nextInt()` reads only the number and leaves the Enter key (a newline) waiting in the input. The next `nextLine()` immediately reads that leftover newline and returns an empty String, so it looks like your input was skipped.',
              how: 'Add an extra `' + sc + '.nextLine();` right after the `nextInt()` call to consume the leftover newline.',
              fix: E.fixInsert(pending + 2, E.indentOf(raw[pending]) + sc + '.nextLine(); // consume the leftover newline')
            });
            pending = -1;
          } else if (num) pending = i;
          else if (line) pending = -1;
        }
      });
    })();

    // null.method()
    (function () {
      ml.forEach(function (l, i) {
        const m = l.match(/^\s*String\s+([A-Za-z_]\w*)\s*=\s*null\s*;/);
        if (!m) return;
        const name = m[1];
        for (let j = i + 1; j < N; j++) {
          if (new RegExp('(?<![\\w.])' + name + '\\s*=(?!=)').test(ml[j])) return;
          const u = new RegExp('(?<![\\w.])' + name + '\\s*\\.\\s*\\w+\\s*\\(').exec(ml[j]);
          if (!u) continue;
          if (new RegExp(name + '\\s*!=\\s*null').test(ml.slice(i, j + 1).join(' '))) return;
          add({
            type: 'runtime', line: j + 1, col: u.index + 1,
            title: 'Calling a method on `null`',
            message: 'Exception in thread "main" java.lang.NullPointerException: Cannot invoke "String.' + (ml[j].slice(u.index).match(/\.\s*(\w+)/) || ['', 'method'])[1] + '()" because "' + name + '" is null',
            what: '`' + name + '` is set to `null` on line ' + (i + 1) + ', and this line calls a method on it.',
            why: '`null` means "no object at all". There is nothing to call the method on, so Java throws a NullPointerException and the program stops.',
            how: 'Give `' + name + '` a real value before using it (for example `""`), or check `if (' + name + ' != null)` first.',
            fix: E.fixReplace(i + 1, raw[i].replace(/=\s*null/, '= ""'))
          });
          return;
        }
      });
    })();

    // Unreachable code after return/break/continue.
    (function () {
      for (let i = 0; i < N; i++) {
        const t = ml[i].trim();
        if (!/^(return\b[^;]*|break|continue|throw\b[^;]*);$/.test(t)) continue;
        let j = i + 1;
        while (j < N && !ml[j].trim()) j++;
        if (j >= N) continue;
        const nt = ml[j].trim();
        if (/^(\}|case\b|default\b)/.test(nt)) continue;
        if ((info[j] ? info[j].depth : 0) !== (info[i] ? info[i].depth : 0)) continue;
        add({
          type: 'compile', line: j + 1, col: E.indentOf(raw[j]).length + 1,
          title: 'Code after `' + t.split(/[\s;]/)[0] + '` can never run',
          message: 'error: unreachable statement',
          what: 'This line comes right after a `' + t.split(/[\s;]/)[0] + '` statement (line ' + (i + 1) + ') in the same block.',
          why: '`' + t.split(/[\s;]/)[0] + '` immediately leaves the ' + (/^return|^throw/.test(t) ? 'method' : 'loop') + ', so nothing after it in the same block can ever execute. Java treats this as a mistake and refuses to compile.',
          how: 'Move this line above the `' + t.split(/[\s;]/)[0] + '`, or remove it if it is not needed.',
          example: { bad: raw[i].trim() + '\n' + raw[j].trim(), good: raw[j].trim() + '\n' + raw[i].trim() }
        });
      }
    })();

    // Undefined names that are one typo away from something known.
    C.unknownIdents(P, {
      declared: declared, known: KNOWN, keywords: KEYWORDS, special: SPECIAL,
      skipLine: function (l) { return /^\s*(import|package)\b/.test(l); },
      skipToken: function (name, before, after, i) {
        return skipTok.has(i + ':' + name) || (/^\s*\(/.test(after) && /^(println|print|printf)$/.test(name) && /\.\s*$/.test(before));
      },
      make: function (i, idx, name, sug) {
        const isKw = KEYWORDS.has(sug);
        const caseOnly = sug.toLowerCase() === name.toLowerCase();
        const isPrint = /^System\.out\./.test(sug);
        return {
          type: 'compile', line: i + 1, col: idx + 1,
          title: isPrint ? '`' + name + '()` needs `System.out.`' : caseOnly ? 'Wrong capitalisation: `' + name + '` should be `' + sug + '`' : isKw ? 'Misspelled keyword `' + name + '` (should be `' + sug + '`)' : 'Cannot find `' + name + '` (did you mean `' + sug + '`?)',
          message: isKw ? 'error: <identifier> expected' : 'error: cannot find symbol\n  symbol:   ' + (/^[A-Z]/.test(name) || /^\s*\w/.test(raw[i].slice(idx + name.length)) ? 'class ' : 'variable ') + name,
          what: isPrint ? '`' + name + '(...)` is called on its own.' : 'The code uses `' + name + '`, which Java does not recognise.',
          why: isPrint ? 'In Java, printing is done through the `System.out` object, so the full call is `' + sug + '(...)`. There is no standalone `' + name + '` function.'
            : caseOnly ? 'Java is case-sensitive: `' + name + '` and `' + sug + '` are different words. ' + (/^[A-Z]/.test(sug) ? 'Class names like `' + sug + '` start with a capital letter.' : 'Keywords and primitive types are always lowercase.')
            : isKw ? 'Keywords must be spelled exactly; a misspelled one is read as an unknown name.'
            : 'Every variable, method and class must be declared before it is used, and spelled exactly the same way. `' + name + '` looks like a typo of `' + sug + '`.',
          how: 'Change `' + name + '` to `' + sug + '`.',
          fix: E.fixReplace(i + 1, E.replaceWord(raw[i], ml[i], name, sug))
        };
      }
    }).forEach(add);

    C.missingSemis(P, 'java', info).forEach(add);
    C.assignInCondition(P, 'java').forEach(add);
    C.offByOne(P, 'java').forEach(add);
    C.semicolonAfterControl(P, 'java').forEach(add);
    C.divZero(P, 'java').forEach(add);
    C.badOperators(P, 'java').forEach(add);
    C.arrayBounds(P, 'java').forEach(add);
    C.intDivision(P, 'java', intVars).forEach(add);
    C.missingReturn(P, 'java').forEach(add);
    C.uninitialized(P, 'java', info).forEach(add);

    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
