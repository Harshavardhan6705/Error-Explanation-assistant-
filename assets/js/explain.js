/* Error Explanation Assistant — explains a REAL execution error.
 *
 * 1. Parse the actual error output (traceback, exception, compiler diagnostic, runtime trap).
 * 2. Look for a static-analysis finding that describes the same problem on the same line
 *    (it has the most specific explanation and an exact fix).
 * 3. Otherwise use the error knowledge base below (per language, keyed on the real message).
 * 4. Build the corrected program when a safe fix is known, plus a simple example.
 */
(function (root) {
  'use strict';
  const E = root.EEA;
  const X = (root.EEAExplain = {});

  /* ------------------------------------------------------------------ *
   * Parsing the real error output
   * ------------------------------------------------------------------ */
  function parsePython(r, code) {
    const raw = r.raw || '';
    const lines = raw.split('\n');
    let line = null, col = null, codeLine = null, caret = null;
    lines.forEach((l, i) => {
      const m = /File "(?:main\.py|<exec>|<string>)", line (\d+)/.exec(l);
      if (m) {
        line = +m[1];
        codeLine = lines[i + 1] != null && !/^\s*File /.test(lines[i + 1]) ? lines[i + 1] : null;
        caret = lines[i + 2] != null && /^\s*[\^~]+\s*$/.test(lines[i + 2]) ? lines[i + 2] : null;
      }
    });
    let last = '';
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() && !/^\s*[\^~]+\s*$/.test(lines[i])) { last = lines[i].trim(); break; }
    const m = /^([A-Za-z_][\w.]*(?:Error|Exception|Warning|Exit|Interrupt|Iteration))(?::\s?(.*))?$/.exec(last) || /^([A-Za-z_]\w*)(?::\s?(.*))?$/.exec(last);
    let type = r.errorType || (m ? m[1] : 'Error');
    let message = m ? (m[2] || '') : last;
    if (codeLine && caret && line && code) {
      const src = code.split('\n')[line - 1] || '';
      const shown = codeLine.replace(/^\s+/, '');
      const shift = codeLine.length - shown.length;
      const k = caret.search(/[\^~]/) - shift;
      const at = src.indexOf(shown.trim());
      if (k >= 0 && at >= 0) col = at + k + 1;
    }
    if (r.timeout) { type = 'TimeLimitExceeded'; message = 'The program ran for too long and was stopped.'; }
    return { type, message, line, col };
  }

  function parseJs(r) {
    if (r.timeout) return { type: 'TimeLimitExceeded', message: 'The program ran for too long and was stopped.' };
    const e = r.error || {};
    return { type: e.name || 'Error', message: e.message || '', line: e.line || null, col: e.col || null };
  }

  function parseCpp(r) {
    if (r.timeout) return { type: 'TimeLimitExceeded', message: 'The program ran for more than 5 seconds and was stopped.' };
    if (r.phase === 'compile') {
      const text = r.raw || '';
      const m = /main\.cpp:(\d+):(\d+):\s*(?:fatal\s+)?error:\s*(.+)/.exec(text);
      if (m) return { type: 'Compilation Error', message: m[3].trim(), line: +m[1], col: +m[2] };
      const ld = /wasm-ld: error: (?:[^:]*: )?(.+)/.exec(text);
      if (ld) return { type: 'Linker Error', message: ld[1].trim() };
      return { type: 'Compilation Error', message: text.split('\n')[0] };
    }
    if (r.trap) return { type: 'Runtime Error', message: r.trap };
    return { type: 'Runtime Error', message: 'Program exited with code ' + r.exitCode, exitCode: r.exitCode };
  }

  function parseJava(r) {
    if (r.timeout) return { type: 'TimeLimitExceeded', message: 'The program ran for more than 5 seconds and was stopped.' };
    const text = r.raw || '';
    if (r.phase === 'compile') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = /^([\w$]+\.java):(\d+):\s*error:\s*(.+)$/.exec(lines[i]);
        if (!m) continue;
        let col = null, extra = [];
        for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
          if (/^\s*\^\s*$/.test(lines[j])) col = lines[j].indexOf('^') + 1;
          else if (/^\s*(symbol|location)\s*:/.test(lines[j])) extra.push(lines[j].trim());
          else if (/\.java:\d+:/.test(lines[j])) break;
        }
        return { type: 'Compilation Error', message: m[3].trim(), line: +m[2], col, details: extra };
      }
      return { type: 'Compilation Error', message: lines[0] || 'Compilation failed' };
    }
    const ex = /Exception in thread "main" ([\w.$]+)(?::\s*(.*))?/.exec(text) || /^([\w.$]+(?:Exception|Error))(?::\s*(.*))?/m.exec(text);
    if (ex) {
      const full = ex[1];
      const loc = /\((?:[\w$]+)\.java:(\d+)\)/.exec(text);
      return { type: full.split('.').pop(), fullType: full, message: (ex[2] || '').trim(), line: loc ? +loc[1] : null };
    }
    if (/Main method not found/.test(text)) return { type: 'MainMethodNotFound', message: 'Main method not found' };
    const ec = /exited with code (\d+)/.exec(text);
    return { type: 'Runtime Error', message: ec ? 'Program exited with code ' + ec[1] : text.split('\n')[0], exitCode: ec ? +ec[1] : undefined };
  }

  X.parse = function (lang, result, code) {
    if (lang === 'python') return parsePython(result, code);
    if (lang === 'javascript') return parseJs(result);
    if (lang === 'cpp') return parseCpp(result);
    if (lang === 'java') return parseJava(result);
    return { type: 'Error', message: result.raw || '' };
  };

  /* ------------------------------------------------------------------ *
   * Helpers for building corrected code
   * ------------------------------------------------------------------ */
  function identifiers(code, lang) {
    const opts = lang === 'python' ? { lineComment: ['#'], strings: ['"', "'"], triple: true } : { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'", '`'] };
    const m = E.mask(code, opts).masked.match(/[A-Za-z_$][\w$]*/g) || [];
    return Array.from(new Set(m));
  }
  function closestName(name, code, lang, extra) {
    const pool = identifiers(code, lang).filter((w) => w !== name).concat(extra || []);
    return E.closest(name, pool, E.maxDist(name.length));
  }
  /** Replace whole-word occurrences of `from` on one line (outside strings). */
  function renameOnLine(code, line, from, to, lang) {
    const lines = code.split('\n');
    const opts = lang === 'python' ? { lineComment: ['#'], strings: ['"', "'"] } : { lineComment: ['//'], strings: ['"', "'", '`'] };
    const masked = E.mask(lines[line - 1] || '', opts).masked;
    lines[line - 1] = E.replaceWord(lines[line - 1] || '', masked, from, to, '(?<![\\w$.])');
    return { code: lines.join('\n'), changed: [line] };
  }
  function insertBefore(code, line, text) {
    const lines = code.split('\n');
    const ind = E.indentOf(lines[line - 1] || '');
    const add = text.split('\n').map((t) => ind + t);
    lines.splice(line - 1, 0, ...add);
    return { code: lines.join('\n'), changed: add.map((_, i) => line + i) };
  }
  function replaceLine(code, line, text) {
    const lines = code.split('\n');
    const add = Array.isArray(text) ? text : [text];
    lines.splice(line - 1, 1, ...add);
    return { code: lines.join('\n'), changed: add.map((_, i) => line + i) };
  }
  function insertAt(code, line, col, text) {
    const lines = code.split('\n');
    const s = lines[line - 1] || '';
    lines[line - 1] = s.slice(0, col) + text + s.slice(col);
    return { code: lines.join('\n'), changed: [line] };
  }
  /** Wrap a C-style statement that divides by a variable in `if (divisor != 0) { ... } else { ... }`. */
  function guardDivision(ctx, printStmt) {
    if (!ctx.line) return null;
    const src = ctx.lines[ctx.line - 1] || '';
    if (!/;\s*(\/\/.*)?$/.test(src)) return null;
    const m = /(?<![\/*])[\/%]\s*([A-Za-z_]\w*(?:\.\w+|\[[^\]]*\])*)/.exec(src.replace(/"(?:\\.|[^"\\])*"/g, (s) => ' '.repeat(s.length)));
    if (!m) return null;
    const ind = E.indentOf(src), one = ctx.indentUnit || '    ';
    return replaceLine(ctx.code, ctx.line, [ind + 'if (' + m[1] + ' != 0) {', ind + one + src.trim(), ind + '} else {', ind + one + printStmt, ind + '}']);
  }
  function lineText(ctx, n) { return (ctx.lines[(n || ctx.line) - 1] || '').trim(); }
  function guessValue(name, lang) {
    const numeric = /^(n|i|j|k|x|y|z|num|number|count|total|sum|age|score|value|amount|price|qty|size|len|length|max|min|avg|average|result|index|a|b|c)\d*$/i.test(name);
    if (numeric) return '0';
    return lang === 'python' ? '"Alex"' : '"Alex"';
  }
  function afterIncludesLine(code) {
    const lines = code.split('\n');
    let last = 0;
    lines.forEach((l, i) => { if (/^\s*#\s*include\b/.test(l)) last = i + 1; });
    return last + 1;
  }

  /* ------------------------------------------------------------------ *
   * Knowledge base — every entry is matched against "Type: message"
   * Fields: re, what, why, how (strings or functions of ctx), fix(ctx), ex {bad, good}
   * ------------------------------------------------------------------ */
  const TLE = {
    re: /^TimeLimitExceeded/,
    label: 'Time Limit Exceeded',
    what: 'The program kept running for too long, so it was stopped automatically.',
    why: 'This almost always means an infinite loop: a loop whose condition never becomes false (for example, a counter that is never changed), or a recursive function that never stops. It can also happen if the program waits for input that was not provided.',
    how: 'Check every loop: make sure the variable in its condition changes inside the loop so the condition eventually becomes false. For recursion, make sure there is a base case that stops it.',
    ex: {
      python: { bad: 'i = 0\nwhile i < 5:\n    print(i)', good: 'i = 0\nwhile i < 5:\n    print(i)\n    i += 1   # move towards the end' },
      javascript: { bad: 'let i = 0;\nwhile (i < 5) {\n  console.log(i);\n}', good: 'let i = 0;\nwhile (i < 5) {\n  console.log(i);\n  i++; // move towards the end\n}' },
      java: { bad: 'int i = 0;\nwhile (i < 5) {\n    System.out.println(i);\n}', good: 'int i = 0;\nwhile (i < 5) {\n    System.out.println(i);\n    i++; // move towards the end\n}' },
      cpp: { bad: 'int i = 0;\nwhile (i < 5) {\n    cout << i << endl;\n}', good: 'int i = 0;\nwhile (i < 5) {\n    cout << i << endl;\n    i++; // move towards the end\n}' }
    }
  };

  const KB = {
    python: [
      TLE,
      {
        re: /^NameError: name '(\w+)' is not defined/,
        what: (c) => 'The program tried to use `' + c.m[1] + '`, but nothing with that name was created before this line.',
        why: (c) => (c.sug ? 'Python looks for a variable, function or module called `' + c.m[1] + '` and cannot find one. Names are case-sensitive, and this looks like a typo of `' + c.sug + '`.'
          : 'Python runs your code from top to bottom. When it reached this line, no variable, function or import called `' + c.m[1] + '` existed yet. You may have forgotten to create it, spelled it differently, or meant to write text in quotes.'),
        how: (c) => c.sug ? 'Change `' + c.m[1] + '` to `' + c.sug + '`.' : 'Create `' + c.m[1] + '` (give it a value) before you use it — or, if you meant the word itself, put it in quotes: `"' + c.m[1] + '"`.',
        sug: (c) => (/Did you mean: '(\w+)'/.exec(c.message) || [])[1] || closestName(c.m[1], c.code, 'python', ['print', 'input', 'len', 'range', 'str', 'int', 'float', 'list', 'dict', 'True', 'False', 'None']),
        fix: (c) => c.line ? (c.sug ? renameOnLine(c.code, c.line, c.m[1], c.sug, 'python') : insertBefore(c.code, c.line, c.m[1] + ' = ' + guessValue(c.m[1], 'python'))) : null,
        ex: { bad: 'print(score)', good: 'score = 10\nprint(score)' }
      },
      {
        re: /^ZeroDivisionError/,
        what: 'The program tried to divide a number by zero.',
        why: 'Dividing by zero has no answer in mathematics, so Python stops the program with a ZeroDivisionError. This happens with `/`, `//` and `%`.',
        how: (c) => c.literal ? 'Divide by a number that is not zero.' : 'Check that the divisor is not zero before dividing, using an `if` statement.',
        fix: (c) => {
          if (!c.line) return null;
          const src = c.lines[c.line - 1];
          const m = /(\/\/?|%)\s*([A-Za-z_][\w.\[\]()]*|0(?:\.0*)?)\b/.exec(src);
          if (!m) return null;
          if (/^0/.test(m[2])) { c.literal = true; return replaceLine(c.code, c.line, src.replace(m[0], m[1] + ' 2') + '  # divide by a non-zero number'); }
          const ind = E.indentOf(src);
          return replaceLine(c.code, c.line, [ind + 'if ' + m[2] + ' != 0:', '    ' + src, ind + 'else:', ind + '    print("Cannot divide by zero")']);
        },
        ex: { bad: 'total = 100\npeople = 0\nprint(total / people)', good: 'total = 100\npeople = 0\nif people != 0:\n    print(total / people)\nelse:\n    print("Nobody to share with")' }
      },
      {
        re: /^TypeError: can only concatenate str \(not "(\w+)"\) to str/,
        what: (c) => 'The program tried to join text and a `' + c.m[1] + '` value with `+`.',
        why: 'With text (strings), `+` glues pieces together. Python refuses to glue a number onto text because it cannot guess whether you want maths or text — so you must convert the number to text first.',
        how: 'Wrap the number in `str()`, or use an f-string such as `f"Age: {age}"`, or pass the values to `print` separated by commas.',
        fix: (c) => {
          if (!c.line) return null;
          const src = c.lines[c.line - 1];
          const re = /(["'][^"']*["']\s*\+\s*)([A-Za-z_]\w*(?:\([^()]*\))?)(?![\w"'(])|(?<![\w"'])([A-Za-z_]\w*)(\s*\+\s*["'])/;
          const m = re.exec(src);
          if (!m) return null;
          const fixed = m[2] ? src.replace(m[0], m[1] + 'str(' + m[2] + ')') : src.replace(m[0], 'str(' + m[3] + ')' + m[4]);
          return replaceLine(c.code, c.line, fixed);
        },
        ex: { bad: 'age = 15\nprint("Age: " + age)', good: 'age = 15\nprint("Age: " + str(age))\nprint(f"Age: {age}")' }
      },
      {
        re: /^TypeError: (?:unsupported operand type\(s\) for [^:]+: '(str)' and '(int|float)'|unsupported operand type\(s\) for [^:]+: '(int|float)' and '(str)'|'[<>]=?' not supported between instances of 'str' and '(?:int|float)'|'[<>]=?' not supported between instances of '(?:int|float)' and 'str'|'str' object cannot be interpreted as an integer)/,
        what: 'The program tried to do maths (or a number comparison) with a text value.',
        why: 'One of the values is text (`str`) — very often because it came from `input()`. `input()` always returns text, even when the user types digits, so `"5" - 1` or `"5" > 3` does not work.',
        how: 'Convert the text to a number first, for example `int(input(...))` or `float(...)`.',
        fix: (c) => {
          const vars = (c.lines[c.line - 1] || '').match(/[A-Za-z_]\w*/g) || [];
          for (let i = 0; i < c.lines.length; i++) {
            const m = /^(\s*)([A-Za-z_]\w*)\s*=\s*(input\(.*\))\s*$/.exec(c.lines[i]);
            if (m && vars.indexOf(m[2]) >= 0) return replaceLine(c.code, i + 1, m[1] + m[2] + ' = int(' + m[3] + ')');
          }
          return null;
        },
        ex: { bad: 'age = input("Age: ")\nprint(age + 1)', good: 'age = int(input("Age: "))\nprint(age + 1)' }
      },
      {
        re: /^TypeError: '(\w+)' object is not callable/,
        what: (c) => 'The program used `( )` to call something that is a `' + c.m[1] + '`, not a function.',
        why: 'Parentheses after a name mean "run this function". Usually a variable has the same name as a function (for example a variable called `sum` or `list`), so the function was replaced by a plain value — or a `*` was forgotten in maths like `2(3 + 4)`.',
        how: 'Rename the variable so it does not hide the built-in function, or add the missing operator (`2 * (3 + 4)`).',
        ex: { bad: 'sum = 10\nprint(sum([1, 2, 3]))', good: 'total = 10\nprint(sum([1, 2, 3]))' }
      },
      {
        re: /^TypeError: '(\w+)' object is not subscriptable/,
        what: (c) => 'The program used square brackets `[ ]` on a `' + c.m[1] + '` value.',
        why: (c) => 'Square brackets pick an item out of a list, string or dictionary. A `' + c.m[1] + '` has no items to pick' + (c.m[1] === 'NoneType' ? ' — `None` usually means a function returned nothing (no `return`).' : '.'),
        how: 'Check what type the variable really holds. Convert it (for example `str(number)[0]`) or use the correct list variable.',
        ex: { bad: 'n = 2024\nprint(n[0])', good: 'n = 2024\nprint(str(n)[0])' }
      },
      {
        re: /^TypeError: (\w+)\(\) missing (\d+) required positional arguments?: (.+)/,
        what: (c) => '`' + c.m[1] + '()` was called without enough values. It still needs: ' + c.m[3] + '.',
        why: 'When a function is defined with parameters, every call must provide a value for each one (unless the parameter has a default value).',
        how: (c) => 'Pass the missing value(s) when you call `' + c.m[1] + '()`, or give the parameter a default value in the `def` line.',
        ex: { bad: 'def greet(name):\n    print("Hi", name)\n\ngreet()', good: 'def greet(name):\n    print("Hi", name)\n\ngreet("Sam")' }
      },
      {
        re: /^TypeError: (\S+)\(\) takes (\d+) positional arguments? but (\d+) (?:was|were) given/,
        what: (c) => '`' + c.m[1] + '()` accepts ' + c.m[2] + ' value(s), but ' + c.m[3] + ' were passed in.',
        why: 'The number of values in the call must match the parameters in the `def`. For methods inside a class, Python passes the object itself automatically, so a method needs `self` as its first parameter.',
        how: 'Remove the extra values from the call — or, for a method, add `self` as the first parameter.',
        ex: { bad: 'class Dog:\n    def bark():\n        print("Woof")\n\nDog().bark()', good: 'class Dog:\n    def bark(self):\n        print("Woof")\n\nDog().bark()' }
      },
      {
        re: /^TypeError: object of type '(\w+)' has no len\(\)/,
        what: (c) => '`len()` was used on a `' + c.m[1] + '` value.',
        why: '`len()` counts the items in something that has items — a string, list, tuple or dictionary. A plain number has no length.',
        how: 'Use `len()` only on collections or text. For the number of digits, use `len(str(number))`.',
        ex: { bad: 'n = 12345\nprint(len(n))', good: 'n = 12345\nprint(len(str(n)))' }
      },
      {
        re: /^TypeError: '(\w+)' object is not iterable/,
        what: (c) => 'The program tried to loop over a `' + c.m[1] + '` value.',
        why: '`for` loops (and functions like `list()` or `sum()`) need something with several items, like a list, string or `range()`. A single number has nothing to loop over.',
        how: 'Use `range(n)` to repeat something n times, or loop over the actual list.',
        ex: { bad: 'for i in 5:\n    print(i)', good: 'for i in range(5):\n    print(i)' }
      },
      {
        re: /^TypeError/,
        what: 'An operation was used with a type of value that does not support it.',
        why: 'Every value in Python has a type (text, number, list, …) and each operation only works with certain types — for example you cannot add a list to a number.',
        how: 'Look at the values used on this line, print their types with `type(value)`, and convert them so they match.',
        ex: { bad: 'print([1, 2] + 3)', good: 'print([1, 2] + [3])' }
      },
      {
        re: /^IndexError: (list|string|tuple) index out of range/,
        what: (c) => 'The program asked for a position that does not exist in a ' + c.m[1] + '.',
        why: 'Positions (indexes) start at 0. A list with 3 items has positions 0, 1 and 2 — asking for position 3 (or more) is outside the list. This often happens in loops that go one step too far.',
        how: 'Use a position from 0 to `len(...) - 1`. Use `[-1]` for the last item, and loop with `for item in my_list:` or `range(len(my_list))`.',
        ex: { bad: 'colors = ["red", "green", "blue"]\nprint(colors[3])', good: 'colors = ["red", "green", "blue"]\nprint(colors[2])   # or colors[-1]' }
      },
      {
        re: /^IndexError: pop from empty list/,
        what: 'The program called `.pop()` on a list that has no items left.',
        why: '`.pop()` removes and returns the last item, but an empty list has nothing to remove.',
        how: 'Check that the list is not empty first: `if my_list: item = my_list.pop()`.',
        ex: { bad: 'stack = []\nstack.pop()', good: 'stack = []\nif stack:\n    stack.pop()' }
      },
      {
        re: /^KeyError: (.+)/,
        what: (c) => 'The program looked up the key ' + c.m[1] + ' in a dictionary, but that key does not exist.',
        why: 'Square brackets `d[key]` only work for keys that are already in the dictionary. Keys are also case-sensitive, so `"Name"` and `"name"` are different.',
        how: 'Check the spelling of the key, add the key first, or use `d.get(key)` which returns `None` instead of crashing.',
        ex: { bad: 'person = {"name": "Sam"}\nprint(person["age"])', good: 'person = {"name": "Sam"}\nprint(person.get("age", "unknown"))' }
      },
      {
        re: /^ValueError: invalid literal for int\(\) with base 10: (.+)/,
        what: (c) => '`int()` was asked to turn ' + c.m[1] + ' into a whole number, but that text is not a whole number.',
        why: '`int()` only understands text made of digits, like `"42"`. Letters, empty text and decimals such as `"3.5"` cannot be converted. With `input()`, this means the user typed something unexpected.',
        how: 'Make sure the input is a whole number (check the Program input box), use `float()` for decimals, or catch the error with `try` / `except ValueError`.',
        ex: { bad: 'n = int("abc")', good: 'text = "abc"\ntry:\n    n = int(text)\nexcept ValueError:\n    print("Please enter a whole number")' }
      },
      {
        re: /^ValueError: could not convert string to float: (.+)/,
        what: (c) => '`float()` could not turn ' + c.m[1] + ' into a number.',
        why: 'Only text that looks like a number (for example `"3.14"`) can be converted. Commas, letters or empty text cause this error.',
        how: 'Check the text or input value, or catch the error with `try` / `except ValueError`.',
        ex: { bad: 'price = float("12,50")', good: 'price = float("12.50")' }
      },
      {
        re: /^ValueError: (too many values to unpack|not enough values to unpack)/,
        what: 'The number of variables on the left side does not match the number of values on the right side.',
        why: 'When you write `a, b = values`, Python needs exactly as many values as there are variables.',
        how: 'Use the same number of variables as values (or check what the value really contains).',
        ex: { bad: 'a, b = [1, 2, 3]', good: 'a, b, c = [1, 2, 3]' }
      },
      {
        re: /^ValueError/,
        what: 'A function received a value of the right type but with an unsuitable value.',
        why: 'For example `int("hello")` gets text (the right type), but that text cannot be turned into a number.',
        how: 'Check the value that is passed in on this line. If it comes from the user, validate it or use `try` / `except ValueError`.',
        ex: { bad: 'import math\nprint(math.sqrt(-1))', good: 'import math\nprint(math.sqrt(16))' }
      },
      {
        re: /^AttributeError: '(\w+)' object has no attribute '(\w+)'/,
        what: (c) => 'The program used `.' + c.m[2] + '` on a `' + c.m[1] + '` value, but that type has no such method or property.',
        why: (c) => c.m[1] === 'NoneType' ? 'The value is `None`, which usually means a function returned nothing (it has no `return`) or a method like `.sort()` changed a list in place and returned `None`.'
          : c.sug ? 'Method names must be spelled exactly. `.' + c.m[2] + '` looks like a typo of `.' + c.sug + '`.' : 'Each type has its own methods. A `' + c.m[1] + '` does not have `.' + c.m[2] + '` — maybe the variable holds a different type than you expected.',
        how: (c) => c.sug ? 'Change `.' + c.m[2] + '` to `.' + c.sug + '`.' : 'Check the spelling and the type of the value (print `type(value)`).',
        sug: (c) => (/Did you mean: '(\w+)'/.exec(c.message) || [])[1],
        fix: (c) => c.sug && c.line ? (function () { const ls = c.lines.slice(); ls[c.line - 1] = ls[c.line - 1].replace('.' + c.m[2], '.' + c.sug); return { code: ls.join('\n'), changed: [c.line] }; })() : null,
        ex: { bad: 'items = []\nitems.push(3)', good: 'items = []\nitems.append(3)' }
      },
      {
        re: /^SyntaxError: invalid character '(.)' \(U\+(201[89CD])\)/,
        what: (c) => 'The line contains a curly “smart” quote `' + c.m[1] + '` instead of a normal quote.',
        why: 'Word processors and some websites turn quotes into curly ones. Python only accepts straight quotes `"` and `\'`.',
        how: 'Replace the curly quotes with straight quotes.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'")) : null,
        ex: { bad: 'print(“Hello”)', good: 'print("Hello")' }
      },
      {
        re: /^SyntaxError: Missing parentheses in call to 'print'/,
        what: '`print` was used without parentheses.',
        why: 'In Python 3, `print` is a function, so what you print must be inside `( )`. The old style without parentheses is from Python 2.',
        how: 'Write `print("...")` with parentheses.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/print\s+(.*?)\s*$/, 'print($1)')) : null,
        ex: { bad: 'print "Hello"', good: 'print("Hello")' }
      },
      {
        re: /^SyntaxError: expected ':'/,
        what: 'A line that starts a block (`if`, `for`, `while`, `def`, `class`, `else` …) is missing its colon `:`.',
        why: 'The colon tells Python "the indented lines below belong to this line". Without it, Python cannot understand the structure.',
        how: 'Add `:` at the end of the line.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/\s*(#.*)?$/, (m, cm) => ':' + (cm ? '  ' + cm : ''))) : null,
        ex: { bad: 'if age > 18\n    print("Adult")', good: 'if age > 18:\n    print("Adult")' }
      },
      {
        re: /^SyntaxError: (unterminated string literal|unterminated triple-quoted string literal|EOL while scanning)/,
        what: 'A piece of text (a string) starts with a quote but never ends with a matching quote.',
        why: 'Text must begin and end with the same kind of quote. An apostrophe inside single quotes (`\'It\'s\'`) also ends the string too early.',
        how: 'Add the missing closing quote — or use double quotes around text that contains an apostrophe.',
        ex: { bad: "print('It's sunny)", good: 'print("It\'s sunny")' }
      },
      {
        re: /^SyntaxError: '([(\[{])' was never closed/,
        what: (c) => 'A bracket `' + c.m[1] + '` was opened but never closed.',
        why: 'Every opening bracket needs a matching closing bracket. Python reached the end of the line (or file) still waiting for it.',
        how: (c) => 'Add the missing `' + { '(': ')', '[': ']', '{': '}' }[c.m[1]] + '` where the expression should end.',
        ex: { bad: 'print("Total:", sum([1, 2, 3])', good: 'print("Total:", sum([1, 2, 3]))' }
      },
      {
        re: /^SyntaxError: unmatched '([)\]}])'/,
        what: (c) => 'There is a closing `' + c.m[1] + '` without a matching opening bracket.',
        why: 'Brackets come in pairs. An extra closing bracket usually means one too many was typed.',
        how: 'Remove the extra bracket or add the missing opening one.',
        ex: { bad: 'print("Hi"))', good: 'print("Hi")' }
      },
      {
        re: /^SyntaxError: invalid syntax\. Maybe you meant '==' or ':=' instead of '='\?|^SyntaxError: cannot assign to/,
        what: 'A single `=` was used where a comparison was expected.',
        why: 'A single `=` stores a value. To check whether two values are equal you need `==`.',
        how: 'Use `==` inside conditions.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/^(\s*(?:if|elif|while)\b[^=]*?[^=!<>])=(?!=)/, '$1==')) : null,
        ex: { bad: 'if x = 5:\n    print("five")', good: 'if x == 5:\n    print("five")' }
      },
      {
        re: /^SyntaxError/,
        what: 'Python could not understand the code on this line — it breaks the grammar rules of the language.',
        why: 'Syntax errors are found before the program starts. Common causes are a missing colon, quote, bracket or comma, a misspelled keyword, or symbols from another language (`&&`, `++`, `{ }`).',
        how: 'Look carefully at the marked spot and the end of the previous line. Compare with a correct example below.',
        ex: { bad: 'for i in range(3)\n    print(i)', good: 'for i in range(3):\n    print(i)' }
      },
      {
        re: /^IndentationError: expected an indented block/,
        what: 'A line that ends with `:` is not followed by an indented block.',
        why: 'Python uses indentation (spaces at the start of a line) to group code. After `if`, `for`, `def` and other lines ending in `:`, the next line must be indented further.',
        how: 'Indent the lines that belong to the block by 4 spaces (or write `pass` for an empty block).',
        fix: (c) => c.line ? (function () { const prev = c.lines.slice(0, c.line - 1).reverse().find((l) => l.trim()) || ''; return replaceLine(c.code, c.line, E.indentOf(prev) + '    ' + c.lines[c.line - 1].trim()); })() : null,
        ex: { bad: 'def hello():\nprint("Hi")', good: 'def hello():\n    print("Hi")' }
      },
      {
        re: /^IndentationError: unexpected indent/,
        what: 'This line is indented more than it should be.',
        why: 'Extra indentation is only allowed after a line ending in `:`. Anywhere else, Python treats the extra spaces as a mistake.',
        how: 'Remove the extra spaces so the line lines up with the code around it.',
        fix: (c) => c.line ? (function () { const prev = c.lines.slice(0, c.line - 1).reverse().find((l) => l.trim()) || ''; return replaceLine(c.code, c.line, E.indentOf(prev) + c.lines[c.line - 1].trim()); })() : null,
        ex: { bad: 'x = 1\n    print(x)', good: 'x = 1\nprint(x)' }
      },
      {
        re: /^(IndentationError|TabError)/,
        what: 'The indentation of this line does not line up with the lines around it.',
        why: 'Every line in a block must use exactly the same indentation, and you should not mix tabs and spaces.',
        how: 'Use 4 spaces per level and line this up with the block it belongs to.',
        ex: { bad: 'if True:\n    a = 1\n  b = 2', good: 'if True:\n    a = 1\n    b = 2' }
      },
      {
        re: /^ModuleNotFoundError: No module named '([\w.]+)'/,
        what: (c) => 'The program tried to import `' + c.m[1] + '`, which is not available.',
        why: (c) => 'Either the module name is misspelled, or it is an extra package that must be installed. This assistant runs Python inside your browser with the standard library only, so packages like `numpy` or `requests` are not available here.' + (c.m[1] === 'Math' ? ' (Module names are case-sensitive — it is `math`.)' : ''),
        how: 'Check the spelling, or use modules from the standard library (math, random, datetime, …).',
        ex: { bad: 'import Math', good: 'import math\nprint(math.sqrt(16))' }
      },
      {
        re: /^RecursionError/,
        what: 'A function kept calling itself until Python ran out of room.',
        why: 'A recursive function needs a "base case" — a condition where it stops calling itself. Without it (or if the base case is never reached), the calls never end.',
        how: 'Add or fix the base case so that every call moves closer to it.',
        ex: { bad: 'def count(n):\n    print(n)\n    count(n - 1)', good: 'def count(n):\n    if n == 0:\n        return\n    print(n)\n    count(n - 1)' }
      },
      {
        re: /^EOFError/,
        what: 'The program asked for input with `input()`, but there was no input left to read.',
        why: 'Programs here cannot pause and ask you while they run. Instead, everything the program will read must be typed into the **Program input** box before you press Run — one value per line.',
        how: 'Open "Program input" under the editor and type one line for each `input()` call, then run again.',
        ex: { bad: '# Program input box is empty\nname = input("Name: ")', good: '# Program input box contains:  Sam\nname = input("Name: ")\nprint("Hi", name)' }
      },
      {
        re: /^UnboundLocalError: (?:cannot access local variable|local variable) '(\w+)'/,
        what: (c) => 'Inside a function, `' + c.m[1] + '` was used before it got a value in that function.',
        why: (c) => 'Because the function assigns to `' + c.m[1] + '` somewhere, Python treats it as a new local variable for the whole function — so the outer variable with the same name is hidden.',
        how: (c) => 'Pass the value in as a parameter and return the result — or write `global ' + c.m[1] + '` at the top of the function.',
        ex: { bad: 'count = 0\ndef add():\n    count += 1', good: 'count = 0\ndef add():\n    global count\n    count += 1' }
      },
      {
        re: /^FileNotFoundError/,
        what: 'The program tried to open a file that does not exist.',
        why: 'The file name or folder may be wrong. Also, programs here run in a sandbox with an empty filesystem — only files your program creates itself exist.',
        how: 'Check the file name, or create/write the file in your program before reading it.',
        ex: { bad: 'open("data.txt").read()', good: 'with open("data.txt", "w") as f:\n    f.write("hello")\nprint(open("data.txt").read())' }
      }
    ],

    javascript: [
      TLE,
      {
        re: /^ReferenceError: (document|window|alert|localStorage|navigator|location) is not defined/,
        what: (c) => 'The program uses `' + c.m[1] + '`, which only exists inside a web page.',
        why: 'JavaScript programs here run like a console program (similar to Node.js), without a web page around them, so browser features such as `document` are not available.',
        how: 'To work with a page, choose **HTML** as the language and put your code in a `<script>` tag. For console programs, use `console.log()` to show output.',
        ex: { bad: 'document.getElementById("out").textContent = "Hi";', good: '// Console program:\nconsole.log("Hi");' }
      },
      {
        re: /^ReferenceError: Cannot access '(\w+)' before initialization/,
        what: (c) => '`' + c.m[1] + '` was used before the line that creates it with `let` or `const`.',
        why: 'Variables declared with `let`/`const` exist from their declaration line onward. Using them earlier is not allowed.',
        how: (c) => 'Move the declaration of `' + c.m[1] + '` above the line where it is first used.',
        ex: { bad: 'console.log(total);\nlet total = 5;', good: 'let total = 5;\nconsole.log(total);' }
      },
      {
        re: /^ReferenceError: ([\w$]+) is not defined/,
        what: (c) => 'The program used `' + c.m[1] + '`, but no variable or function with that name exists.',
        why: (c) => c.sug ? 'Names are case-sensitive and must match exactly. `' + c.m[1] + '` looks like a typo of `' + c.sug + '`.' : 'Every variable must be declared (with `let`, `const` or `function`) before it is used. JavaScript looked for `' + c.m[1] + '` and could not find it.',
        how: (c) => c.sug ? 'Change `' + c.m[1] + '` to `' + c.sug + '`.' : 'Declare `' + c.m[1] + '` with a value before this line, for example `let ' + c.m[1] + ' = ...;`.',
        sug: (c) => closestName(c.m[1], c.code, 'javascript', ['console', 'Math', 'JSON', 'Number', 'String', 'parseInt', 'parseFloat', 'true', 'false', 'null']),
        fix: (c) => c.line ? (c.sug ? renameOnLine(c.code, c.line, c.m[1], c.sug, 'javascript') : insertBefore(c.code, c.line, 'let ' + c.m[1] + ' = ' + guessValue(c.m[1], 'javascript') + ';')) : null,
        ex: { bad: 'console.log(username);', good: 'let username = "Sam";\nconsole.log(username);' }
      },
      {
        re: /^TypeError: Assignment to constant variable/,
        what: 'The program tried to change a variable that was declared with `const`.',
        why: '`const` means the variable can never be given a new value after it is created.',
        how: 'If the value needs to change, declare it with `let` instead of `const`.',
        fix: (c) => {
          const lines = c.lines;
          const name = c.line ? ((lines[c.line - 1].match(/([A-Za-z_$][\w$]*)\s*(?:[-+*/%]?=|\+\+|--)/) || [])[1]) : null;
          if (!name) return null;
          for (let i = 0; i < lines.length; i++) {
            if (new RegExp('\\bconst\\s+' + name + '\\b').test(lines[i])) return replaceLine(c.code, i + 1, lines[i].replace(new RegExp('\\bconst(\\s+' + name + ')\\b'), 'let$1'));
          }
          return null;
        },
        ex: { bad: 'const score = 1;\nscore = 2;', good: 'let score = 1;\nscore = 2;' }
      },
      {
        re: /^TypeError: (.+) is not a function/,
        what: (c) => '`' + c.m[1] + '` was called like a function, but it is not one.',
        why: 'Either the name is misspelled (for example `console.Log` or `.foreach`), or the variable holds something that is not a function (a number, text or `undefined`).',
        how: 'Check the spelling and capitalisation of the method name, and make sure the value really is a function.',
        ex: { bad: '[1, 2, 3].foreach(n => console.log(n));', good: '[1, 2, 3].forEach(n => console.log(n));' }
      },
      {
        re: /^TypeError: Cannot (read|set) properties of (undefined|null) \((?:reading|setting) '([^']+)'\)/,
        what: (c) => 'The program tried to ' + c.m[1] + ' `.' + c.m[3] + '` on a value that is `' + c.m[2] + '`.',
        why: (c) => '`' + c.m[2] + '` means "no value". You cannot get a property from nothing. Common causes: an array index that does not exist, an object property that was never set, or a function that returned nothing.',
        how: 'Make sure the value exists before using it — check with an `if`, or use optional chaining: `value?.' + 'property`.',
        ex: { bad: 'const users = [];\nconsole.log(users[0].name);', good: 'const users = [];\nif (users[0]) {\n  console.log(users[0].name);\n}\n// or: console.log(users[0]?.name);' }
      },
      {
        re: /^TypeError: (.+) is not iterable/,
        what: (c) => 'The program tried to loop over `' + c.m[1] + '`, which is not a list-like value.',
        why: '`for...of`, spread `...` and destructuring need an iterable value such as an array or string.',
        how: 'Loop over an array, or use `Object.keys(obj)` / `Object.entries(obj)` for objects.',
        ex: { bad: 'const n = 5;\nfor (const x of n) {}', good: 'for (let x = 0; x < 5; x++) {}' }
      },
      {
        re: /^TypeError/,
        what: 'A value was used in a way its type does not allow.',
        why: 'For example calling something that is not a function, or reading a property of `undefined`.',
        how: 'Check the value on this line with `console.log(value, typeof value)` to see what it really contains.',
        ex: { bad: 'let n = 5;\nn.toUpperCase();', good: 'let n = 5;\nString(n).toUpperCase();' }
      },
      {
        re: /^SyntaxError: Identifier '(\w+)' has already been declared/,
        what: (c) => '`' + c.m[1] + '` is declared twice in the same block.',
        why: 'With `let`, `const` and `class`, each name can only be declared once per block.',
        how: (c) => 'Remove the second `let`/`const` (to reuse the variable) or give the new variable a different name.',
        ex: { bad: 'let x = 1;\nlet x = 2;', good: 'let x = 1;\nx = 2;' }
      },
      {
        re: /^SyntaxError: (missing \) after argument list|Unexpected end of input|Unexpected token '?[)}\]]'?)/,
        what: 'A bracket or brace is missing or extra.',
        why: 'Every `(`, `[` and `{` needs a matching `)`, `]` and `}`. JavaScript reached a point where the brackets do not match.',
        how: 'Count the brackets on this line and the lines above it, and add the missing one.',
        ex: { bad: 'console.log("Hi";', good: 'console.log("Hi");' }
      },
      {
        re: /^SyntaxError: (Invalid or unexpected token|Unterminated template)/,
        what: 'There is a character JavaScript does not understand — often a missing closing quote.',
        why: 'Strings must start and end with the same quote. Curly “smart” quotes or a `#` comment (from Python) also cause this.',
        how: 'Close the string with the matching quote and use straight quotes `"` or `\'`.',
        ex: { bad: 'console.log("Hello);', good: 'console.log("Hello");' }
      },
      {
        re: /^SyntaxError: await is only valid/,
        what: '`await` was used outside an `async` function.',
        why: '`await` pauses a function until a Promise is ready, which is only allowed inside `async` functions.',
        how: 'Add `async` in front of the function that uses `await`.',
        ex: { bad: 'function load() {\n  const r = await fetch(url);\n}', good: 'async function load() {\n  const r = await fetch(url);\n}' }
      },
      {
        re: /^SyntaxError/,
        what: 'JavaScript could not understand the code — it breaks the grammar rules of the language.',
        why: 'Common causes are a missing bracket, quote or comma, a misspelled keyword (`fucntion`), or syntax from another language.',
        how: 'Look at the marked line and the line before it. Compare with the example below.',
        ex: { bad: 'if (x > 5 {\n  console.log(x);\n}', good: 'if (x > 5) {\n  console.log(x);\n}' }
      },
      {
        re: /^RangeError: Maximum call stack size exceeded/,
        what: 'A function kept calling itself until JavaScript ran out of room.',
        why: 'Recursive functions need a stopping condition (base case). Without it, the calls never end.',
        how: 'Add a base case that returns without calling the function again.',
        ex: { bad: 'function down(n) {\n  console.log(n);\n  down(n - 1);\n}', good: 'function down(n) {\n  if (n < 0) return;\n  console.log(n);\n  down(n - 1);\n}' }
      },
      {
        re: /^RangeError/,
        what: 'A number was outside the range that a function accepts.',
        why: 'For example `new Array(-1)` or `toFixed(200)` ask for impossible sizes.',
        how: 'Check the numbers passed in on this line.',
        ex: { bad: 'const a = new Array(-1);', good: 'const a = new Array(3);' }
      },
      {
        re: /^(Error|Uncaught \(in promise\))/,
        what: 'The program threw an error (with `throw`, or from a rejected Promise) and nothing caught it.',
        why: 'When an error is thrown and there is no `try` / `catch` around it, the program stops.',
        how: 'Fix the condition that causes the error, or wrap the risky code in `try { ... } catch (err) { ... }`.',
        ex: { bad: 'throw new Error("Something went wrong");', good: 'try {\n  riskyTask();\n} catch (err) {\n  console.log("Handled:", err.message);\n}' }
      }
    ],

    java: [
      TLE,
      {
        re: /^Compilation Error: ';' expected/,
        what: 'A statement does not end with a semicolon `;`.',
        why: 'In Java, every statement must end with `;` — like a full stop at the end of a sentence. Without it, the compiler cannot tell where one statement ends and the next begins.',
        how: 'Add `;` at the end of the statement (where the `^` points).',
        fix: (c) => c.line ? (c.col ? insertAt(c.code, c.line, c.col - 1, ';') : replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/\s*$/, ';'))) : null,
        ex: { bad: 'int x = 5\nSystem.out.println(x);', good: 'int x = 5;\nSystem.out.println(x);' }
      },
      {
        re: /^Compilation Error: cannot find symbol/,
        what: (c) => 'The compiler found a name it does not know: `' + c.sym + '`.',
        why: (c) => c.importOf ? '`' + c.sym + '` is a class from the Java library, but it must be imported before you can use it.'
          : c.sug ? 'Java is case-sensitive and every name must be spelled exactly as declared. `' + c.sym + '` looks like a typo of `' + c.sug + '`.'
          : 'Every variable, method and class must be declared before it is used. `' + c.sym + '` was never declared, or it was declared inside a different block (for example inside a loop) so it is not visible here.',
        how: (c) => c.importOf ? 'Add `import ' + c.importOf + ';` at the top of the file.' : c.sug ? 'Change `' + c.sym + '` to `' + c.sug + '`.' : 'Declare `' + c.sym + '` with a type and value before using it (for example `int ' + c.sym + ' = 0;`), or fix the spelling.',
        prep: (c) => {
          const d = (c.details || []).join(' ');
          const m = /symbol:\s*(?:variable|method|class)\s+([\w$]+)/.exec(d);
          c.sym = m ? m[1] : 'name';
          const IMPORTS = { Scanner: 'java.util.Scanner', ArrayList: 'java.util.ArrayList', List: 'java.util.List', HashMap: 'java.util.HashMap', Map: 'java.util.Map', Random: 'java.util.Random', Arrays: 'java.util.Arrays', HashSet: 'java.util.HashSet', Set: 'java.util.Set', Collections: 'java.util.Collections' };
          c.importOf = IMPORTS[c.sym];
          if (!c.importOf) {
            const extra = { printIn: 'println', system: 'System', string: 'String', Sytem: 'System' };
            c.sug = extra[c.sym] || closestName(c.sym, c.code, 'java', ['System', 'String', 'Math', 'Integer', 'Double', 'println', 'print', 'length', 'equals', 'nextInt', 'nextLine']);
          }
        },
        fix: (c) => {
          if (c.importOf) return insertBefore(c.code, 1, 'import ' + c.importOf + ';');
          if (c.sug && c.line) return renameOnLine(c.code, c.line, c.sym, c.sug, 'java');
          return null;
        },
        ex: { bad: 'int total = 5;\nSystem.out.println(totl);', good: 'int total = 5;\nSystem.out.println(total);' }
      },
      {
        re: /^Compilation Error: incompatible types: possible lossy conversion from (\w+) to (\w+)/,
        what: (c) => 'A `' + c.m[1] + '` value is being stored in a `' + c.m[2] + '` variable.',
        why: (c) => 'A `' + c.m[2] + '` cannot hold everything a `' + c.m[1] + '` can (for example the decimals), so information could be lost. Java refuses unless you say it on purpose.',
        how: (c) => 'Change the variable type to `' + c.m[1] + '`, or convert explicitly with a cast: `(' + c.m[2] + ') value`.',
        ex: { bad: 'int price = 9.99;', good: 'double price = 9.99;' }
      },
      {
        re: /^Compilation Error: incompatible types: (\w+(?:\[\])?) cannot be converted to (\w+(?:\[\])?)/,
        what: (c) => 'A `' + c.m[1] + '` value is used where a `' + c.m[2] + '` is required.',
        why: (c) => 'Java checks types when compiling: each variable can only hold values of its declared type.' + (c.m[2] === 'boolean' ? ' Conditions in `if`/`while` must be true/false — a single `=` (assignment) inside a condition is a common cause; use `==` to compare.' : c.m[1] === 'String' ? ' Anything in double quotes is a String, even if it looks like a number.' : ''),
        how: (c) => c.m[2] === 'boolean' ? 'Use `==` to compare inside the condition.' : 'Make the value match the type — change the variable type, or convert the value (for example `Integer.parseInt("5")` or `String.valueOf(5)`).',
        fix: (c) => c.m[2] === 'boolean' && c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/(\b(?:if|while)\s*\([^=()]*?[^=!<>])=(?!=)/, '$1==')) : null,
        ex: { bad: 'int age = "15";', good: 'int age = 15;\nString text = "15";' }
      },
      {
        re: /^Compilation Error: missing return statement/,
        what: 'A method that promises to return a value can reach its end without a `return`.',
        why: 'Java checks that every possible path through a non-void method ends with `return`. Often an `if` returns a value, but nothing is returned when the condition is false.',
        how: 'Add a `return` at the end of the method (or an `else` branch that returns).',
        ex: { bad: 'static String grade(int s) {\n    if (s >= 90) {\n        return "A";\n    }\n}', good: 'static String grade(int s) {\n    if (s >= 90) {\n        return "A";\n    }\n    return "B";\n}' }
      },
      {
        re: /^Compilation Error: variable (\w+) might not have been initialized/,
        what: (c) => '`' + c.m[1] + '` is used before it has been given a value.',
        why: 'Local variables in Java do not get an automatic starting value, and the compiler refuses to read a variable that might be empty.',
        how: (c) => 'Give `' + c.m[1] + '` a starting value where you declare it, for example `int ' + c.m[1] + ' = 0;`.',
        fix: (c) => {
          for (let i = 0; i < c.lines.length; i++) {
            const m = new RegExp('^(\\s*)(int|long|double|float|boolean|char|String|short)\\s+' + c.m[1] + '\\s*;').exec(c.lines[i]);
            if (m) {
              const def = { int: '0', long: '0', short: '0', double: '0.0', float: '0.0f', boolean: 'false', char: "' '", String: '""' }[m[2]];
              return replaceLine(c.code, i + 1, c.lines[i].replace(new RegExp(c.m[1] + '\\s*;'), c.m[1] + ' = ' + def + ';'));
            }
          }
          return null;
        },
        ex: { bad: 'int sum;\nsum = sum + 5;', good: 'int sum = 0;\nsum = sum + 5;' }
      },
      {
        re: /^Compilation Error: unreachable statement/,
        what: 'This line can never run.',
        why: 'It comes right after a `return`, `break`, `continue` or `throw` in the same block, which always leaves the block first.',
        how: 'Move the line above the `return`/`break`, or delete it.',
        ex: { bad: 'return total;\nSystem.out.println("done");', good: 'System.out.println("done");\nreturn total;' }
      },
      {
        re: /^Compilation Error: (?:'\)' expected|'\(' expected|'\]' expected|reached end of file while parsing|'\{' expected|class, interface, enum, or record expected|class, interface, or enum expected)/,
        what: 'A bracket or brace is missing (or there is an extra one).',
        why: 'Every `(`, `{` and `[` needs its matching closing partner. When one is missing, the compiler reaches a spot where the code no longer makes sense.',
        how: 'Check the brackets on this line and the lines above. Lining up each `}` with the line that opened the block makes this easy to spot.',
        ex: { bad: 'if (x > 5 {\n    System.out.println(x);\n}', good: 'if (x > 5) {\n    System.out.println(x);\n}' }
      },
      {
        re: /^Compilation Error: (unclosed string literal|unclosed character literal|empty character literal)/,
        what: 'A string or character is missing its closing quote.',
        why: 'Strings use double quotes `"text"`, and characters use single quotes with exactly one character `\'A\'`.',
        how: 'Add the closing quote, and use double quotes for text longer than one character.',
        ex: { bad: 'String name = "Sam;\nchar c = \'hello\';', good: 'String name = "Sam";\nchar c = \'h\';' }
      },
      {
        re: /^Compilation Error: non-static (method|variable) (\w+)/,
        what: (c) => '`main` (which is `static`) uses `' + c.m[2] + '`, which is not static.',
        why: 'Static methods belong to the class, not to an object, so they cannot use non-static members directly.',
        how: (c) => 'Make `' + c.m[2] + '` static, or create an object and call it through the object.',
        ex: { bad: 'void greet() { }\npublic static void main(String[] a) { greet(); }', good: 'static void greet() { }\npublic static void main(String[] a) { greet(); }' }
      },
      {
        re: /^Compilation Error: (?:class (\w+) is public, should be declared in a file named)/,
        what: (c) => 'The public class `' + c.m[1] + '` must be in a file called `' + c.m[1] + '.java`.',
        why: 'Java requires the file name to match the public class name exactly (including capital letters).',
        how: 'Rename the class or the file so they match.',
        ex: { bad: '// file: Main.java\npublic class Hello { }', good: '// file: Hello.java\npublic class Hello { }' }
      },
      {
        re: /^Compilation Error: (not a statement|illegal start of expression|<identifier> expected|else without if|illegal start of type)/,
        what: 'The compiler found code in a place where it does not make sense.',
        why: 'Common causes: a missing bracket or semicolon on the line before, code written outside a method, a misspelled keyword, or a stray `;` after an `if (...)`.',
        how: 'Check this line and the one before it. Make sure statements are inside a method and brackets are balanced.',
        ex: { bad: 'public class Main {\n    System.out.println("Hi");\n}', good: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hi");\n    }\n}' }
      },
      {
        re: /^Compilation Error: (bad operand types for binary operator|incomparable types|(\w+) cannot be dereferenced)/,
        what: 'An operator or method was used with a type that does not support it.',
        why: 'For example `int` values have no methods (`5.length()`), and `&&` only works with booleans.',
        how: 'Check the types of the values on this line and convert them if needed (for example `String.valueOf(n).length()`).',
        ex: { bad: 'int n = 123;\nSystem.out.println(n.length());', good: 'int n = 123;\nSystem.out.println(String.valueOf(n).length());' }
      },
      {
        re: /^Compilation Error: method (\w+) in class (\w+) cannot be applied to given types/,
        what: (c) => '`' + c.m[1] + '` was called with the wrong number or types of arguments.',
        why: 'A method call must pass exactly the parameters the method declares, in the same order and types.',
        how: 'Compare the call with the method definition and pass matching values.',
        ex: { bad: 'static int add(int a, int b) { return a + b; }\nadd(5);', good: 'static int add(int a, int b) { return a + b; }\nadd(5, 3);' }
      },
      {
        re: /^Compilation Error: variable (\w+) is already defined/,
        what: (c) => '`' + c.m[1] + '` is declared twice in the same method.',
        why: 'Each variable name can only be declared once in the same scope.',
        how: (c) => 'Remove the type from the second declaration to reuse `' + c.m[1] + '`, or use a different name.',
        ex: { bad: 'int x = 1;\nint x = 2;', good: 'int x = 1;\nx = 2;' }
      },
      {
        re: /^Compilation Error/,
        what: 'The Java compiler found a problem and could not build your program.',
        why: 'Java checks the whole program (types, names, brackets, semicolons) before running it. The message above says exactly what it did not accept.',
        how: 'Go to the marked line, read the compiler message, and compare your code with the example below.',
        ex: { bad: 'String s = 5', good: 'String s = "5";' }
      },
      {
        re: /^ArithmeticException/,
        what: 'The program divided a whole number by zero.',
        why: 'Dividing by zero has no answer. For whole numbers (`int`, `long`), Java stops the program with an ArithmeticException.',
        how: 'Check that the divisor is not zero before dividing.',
        fix: (c) => guardDivision(c, 'System.out.println("Cannot divide by zero");'),
        ex: { bad: 'int people = 0;\nSystem.out.println(100 / people);', good: 'int people = 0;\nif (people != 0) {\n    System.out.println(100 / people);\n} else {\n    System.out.println("Cannot divide by zero");\n}' }
      },
      {
        re: /^(ArrayIndexOutOfBoundsException|StringIndexOutOfBoundsException|IndexOutOfBoundsException)/,
        what: 'The program asked for a position that does not exist in an array, list or string.',
        why: 'Positions start at 0, so an array of length 3 has positions 0, 1 and 2. Loops that use `<=` instead of `<` often go one step too far.',
        how: 'Use positions from 0 to `length - 1`, and loop with `i < array.length`.',
        ex: { bad: 'int[] a = {1, 2, 3};\nfor (int i = 0; i <= a.length; i++) {\n    System.out.println(a[i]);\n}', good: 'int[] a = {1, 2, 3};\nfor (int i = 0; i < a.length; i++) {\n    System.out.println(a[i]);\n}' }
      },
      {
        re: /^NullPointerException/,
        what: 'The program used an object that is `null` (has no value).',
        why: '`null` means "no object". Calling a method or reading a field on `null` is impossible, so Java throws a NullPointerException.',
        how: 'Make sure the variable is given a real object before it is used, or check `if (x != null)` first.',
        ex: { bad: 'String name = null;\nSystem.out.println(name.length());', good: 'String name = "Sam";\nSystem.out.println(name.length());' }
      },
      {
        re: /^NumberFormatException/,
        what: 'The program tried to convert text into a number, but the text is not a valid number.',
        why: '`Integer.parseInt` and `Double.parseDouble` only understand text like `"42"` or `"3.5"`. Letters, spaces or empty text cause this exception.',
        how: 'Check the text first, or catch the exception with `try { ... } catch (NumberFormatException e) { ... }`.',
        ex: { bad: 'int n = Integer.parseInt("12a");', good: 'int n = Integer.parseInt("12");' }
      },
      {
        re: /^(InputMismatchException|NoSuchElementException)/,
        what: (c) => c.m[1] === 'InputMismatchException' ? 'The program expected a number, but the input contained something else.' : 'The program tried to read input, but there was no input left.',
        why: 'Programs here cannot pause to ask you. Everything `Scanner` reads must be typed into the **Program input** box before you run — in the order the program reads it, one value per line or separated by spaces.',
        how: 'Open "Program input" under the editor and enter the values your program reads (numbers for `nextInt()`), then run again.',
        ex: { bad: '// Program input box is empty\nint age = sc.nextInt();', good: '// Program input box contains:  15\nint age = sc.nextInt();' }
      },
      {
        re: /^StackOverflowError/,
        what: 'A method kept calling itself until the program ran out of memory for calls.',
        why: 'Recursive methods need a base case — a condition where they stop calling themselves.',
        how: 'Add or fix the base case so every call moves closer to it.',
        ex: { bad: 'static int f(int n) {\n    return n * f(n - 1);\n}', good: 'static int f(int n) {\n    if (n <= 1) return 1;\n    return n * f(n - 1);\n}' }
      },
      {
        re: /^ClassCastException/,
        what: 'The program tried to treat an object as a type it is not.',
        why: 'A cast like `(String) obj` only works if `obj` really is that type.',
        how: 'Check the real type with `instanceof` before casting.',
        ex: { bad: 'Object o = 5;\nString s = (String) o;', good: 'Object o = 5;\nString s = String.valueOf(o);' }
      },
      {
        re: /^MainMethodNotFound/,
        what: 'Java could not find where to start your program.',
        why: 'A Java program starts from a method written exactly as `public static void main(String[] args)`.',
        how: 'Add (or fix) the main method in your class.',
        ex: { bad: 'public class Main {\n    void main() { }\n}', good: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hi");\n    }\n}' }
      },
      {
        re: /Exception|Error/,
        what: 'The program stopped because of an exception that nothing caught.',
        why: 'An exception is Java\'s way of reporting a problem while the program runs. If it is not caught with `try`/`catch`, the program stops.',
        how: 'Read the exception name and message above, fix the condition that causes it, or handle it with `try`/`catch`.',
        ex: { bad: 'Object o = null;\no.toString();', good: 'Object o = "value";\nSystem.out.println(o.toString());' }
      }
    ],

    cpp: [
      TLE,
      {
        re: /^Compilation Error: use of undeclared identifier '(cout|cin|endl|cerr|string|vector|getline)'/,
        what: (c) => '`' + c.m[1] + '` is used without saying it comes from the standard library.',
        why: 'Everything in the C++ standard library lives in the `std` namespace. You must either write `std::' + 'cout` or add `using namespace std;` once near the top of the file. (`#include <iostream>` is also needed for `cout`.)',
        how: 'Add `using namespace std;` after your `#include` lines (or write `std::` before the name).',
        fix: (c) => /using\s+namespace\s+std/.test(c.code) ? null : insertBefore(c.code, afterIncludesLine(c.code), 'using namespace std;'),
        ex: { bad: '#include <iostream>\n\nint main() {\n    cout << "Hi";\n}', good: '#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hi";\n}' }
      },
      {
        re: /^Compilation Error: unknown type name 'string'/,
        what: '`string` is used without `std::`.',
        why: 'The `string` type lives in the `std` namespace.',
        how: 'Add `using namespace std;` after the includes (and `#include <string>`), or write `std::string`.',
        fix: (c) => /using\s+namespace\s+std/.test(c.code) ? null : insertBefore(c.code, afterIncludesLine(c.code), 'using namespace std;'),
        ex: { bad: 'string name = "Sam";', good: 'std::string name = "Sam";' }
      },
      {
        re: /^Compilation Error: use of undeclared identifier '(\w+)'(?:; did you mean '([\w:]+)'\?)?/,
        what: (c) => 'The compiler does not know the name `' + c.m[1] + '`.',
        why: (c) => c.sug ? 'Names must be declared before use and spelled exactly. The compiler suggests `' + c.sug + '`.' : 'Every variable and function must be declared before it is used, with the exact same spelling (C++ is case-sensitive).',
        how: (c) => c.sug ? 'Change `' + c.m[1] + '` to `' + c.sug + '`.' : 'Declare `' + c.m[1] + '` before this line (for example `int ' + c.m[1] + ' = 0;`) or fix the spelling.',
        sug: (c) => c.m[2] || closestName(c.m[1], c.code, 'cpp', ['cout', 'cin', 'endl', 'main', 'string', 'vector', 'return']),
        fix: (c) => c.line ? (c.sug ? renameOnLine(c.code, c.line, c.m[1], c.sug, 'cpp') : insertBefore(c.code, c.line, 'int ' + c.m[1] + ' = 0;')) : null,
        ex: { bad: 'int total = 5;\ncout << totl;', good: 'int total = 5;\ncout << total;' }
      },
      {
        re: /^Compilation Error: expected ';'/,
        what: 'A statement is missing its semicolon `;`.',
        why: 'In C++, every statement ends with `;`. Without it the compiler joins two statements together and gets confused.',
        how: 'Add `;` at the end of the statement (the compiler shows exactly where).',
        fix: (c) => c.line && c.col ? insertAt(c.code, c.line, c.col - 1, ';') : null,
        ex: { bad: 'cout << "Hi" << endl\nreturn 0;', good: 'cout << "Hi" << endl;\nreturn 0;' }
      },
      {
        re: /^Compilation Error: invalid operands to binary expression \('(?:std::)?(?:basic_)?ostream|^Compilation Error: invalid operands to binary expression \('(?:std::)?(?:basic_)?istream/,
        what: 'An input/output operator points the wrong way.',
        why: 'Output goes into `cout` with `<<` (`cout << value`), and input comes out of `cin` with `>>` (`cin >> variable`). Mixing them up has no meaning.',
        how: 'Use `<<` with `cout` and `>>` with `cin`.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, /cout/.test(c.lines[c.line - 1]) ? c.lines[c.line - 1].replace(/>>/g, '<<') : c.lines[c.line - 1].replace(/<</g, '>>')) : null,
        ex: { bad: 'cout >> "Hello";\ncin << age;', good: 'cout << "Hello";\ncin >> age;' }
      },
      {
        re: /^Compilation Error: '(.+)' file not found/,
        what: (c) => 'The header `' + c.m[1] + '` in an `#include` line does not exist.',
        why: (c) => /\.h$/.test(c.m[1]) && /iostream|vector|string/.test(c.m[1]) ? 'Old compilers used `iostream.h`, but modern C++ headers have no `.h` at the end.' : 'The header name is probably misspelled.',
        how: 'Use the correct header name, for example `#include <iostream>`.',
        fix: (c) => c.line && /\.h>/.test(c.lines[c.line - 1]) ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/(iostream|vector|string|cmath)\.h/, '$1')) : null,
        ex: { bad: '#include <iostream.h>', good: '#include <iostream>' }
      },
      {
        re: /^Compilation Error: 'main' must return 'int'/,
        what: '`main` is declared as `void main()`.',
        why: 'The C++ standard requires `main` to return an `int` status code to the operating system.',
        how: 'Write `int main()` instead.',
        fix: (c) => c.line ? replaceLine(c.code, c.line, c.lines[c.line - 1].replace(/\bvoid(\s+main)/, 'int$1')) : null,
        ex: { bad: 'void main() { }', good: 'int main() {\n    return 0;\n}' }
      },
      {
        re: /^Compilation Error: no member named '(\w+)' in '([\w:]+)'(?:; did you mean '(\w+)'\?)?/,
        what: (c) => '`' + c.m[2] + '` has no member called `' + c.m[1] + '`.',
        why: (c) => c.m[3] ? 'The compiler suggests `' + c.m[3] + '` — probably a typo.' : 'Member names must match exactly (including capital letters).',
        how: (c) => c.m[3] ? 'Change `' + c.m[1] + '` to `' + c.m[3] + '`.' : 'Check the spelling of the member name.',
        fix: (c) => c.m[3] && c.line ? renameOnLine(c.code, c.line, c.m[1], c.m[3], 'cpp') : null,
        ex: { bad: 'string s = "hi";\ncout << s.lenght();', good: 'string s = "hi";\ncout << s.length();' }
      },
      {
        re: /^Compilation Error: (?:cannot initialize a variable of type|assigning to) '([^']+)' (?:with an|from)/,
        what: (c) => 'A value of the wrong type is stored in a `' + c.m[1] + '` variable.',
        why: 'Each variable can only hold values of its type. Text in double quotes is a string, not a number.',
        how: 'Change the variable type or the value so they match.',
        ex: { bad: 'int age = "15";', good: 'int age = 15;' }
      },
      {
        re: /^Compilation Error: (expected expression|expected '[)}\]]'|extraneous closing brace|expected unqualified-id|expected '\('|expected '\{')/,
        what: 'A bracket, brace or part of an expression is missing.',
        why: 'Every `(`, `{` and `[` needs a matching partner, and operators need values on both sides.',
        how: 'Check the brackets on this line and the line before it.',
        ex: { bad: 'if (x > 5 {\n    cout << x;\n}', good: 'if (x > 5) {\n    cout << x;\n}' }
      },
      {
        re: /^Compilation Error: (?:no matching function for call to '(\w+)'|too (?:few|many) arguments to function call)/,
        what: 'A function was called with the wrong number or types of arguments.',
        why: 'A call must pass exactly the parameters the function declares.',
        how: 'Compare the call with the function definition and pass matching values.',
        ex: { bad: 'int add(int a, int b) { return a + b; }\nadd(5);', good: 'int add(int a, int b) { return a + b; }\nadd(5, 3);' }
      },
      {
        re: /^Compilation Error: redefinition of '(\w+)'/,
        what: (c) => '`' + c.m[1] + '` is declared twice.',
        why: 'Each name can only be declared once in the same scope.',
        how: 'Remove the type from the second declaration to reuse the variable, or use a different name.',
        ex: { bad: 'int x = 1;\nint x = 2;', good: 'int x = 1;\nx = 2;' }
      },
      {
        re: /^Compilation Error: missing terminating/,
        what: 'A string or character is missing its closing quote.',
        why: 'Text must start and end with the same quote character.',
        how: 'Add the missing closing quote.',
        ex: { bad: 'cout << "Hello;', good: 'cout << "Hello";' }
      },
      {
        re: /^Compilation Error: cannot use 'throw' with exceptions disabled|exceptions disabled/,
        what: 'The program uses C++ exceptions (`throw` / `try` / `catch`).',
        why: 'Programs here are compiled to WebAssembly with exceptions turned off, so `throw` is not supported in this sandbox.',
        how: 'Report problems with return values or messages instead of exceptions (for example print an error and `return 1;`).',
        ex: { bad: 'throw runtime_error("bad input");', good: 'cerr << "bad input" << endl;\nreturn 1;' }
      },
      {
        re: /^Linker Error: undefined symbol: (main|__main_argc_argv|__main_void)/,
        what: 'The program has no `main` function.',
        why: 'A C++ program starts from `int main()`. Without it there is nothing to run.',
        how: 'Add an `int main() { ... }` function.',
        ex: { bad: 'void hello() { }', good: 'int main() {\n    return 0;\n}' }
      },
      {
        re: /^Linker Error: undefined symbol: (.+)/,
        what: (c) => 'The function `' + c.m[1] + '` is declared but never defined (it has no body).',
        why: 'A declaration like `int f();` only promises that the function exists. The linker could not find the actual code.',
        how: 'Write the body of the function, or fix the spelling so the call matches the definition.',
        ex: { bad: 'int square(int n);\nint main() { return square(3); }', good: 'int square(int n) { return n * n; }\nint main() { return square(3); }' }
      },
      {
        re: /^Compilation Error/,
        what: 'The C++ compiler found a problem and could not build your program.',
        why: 'C++ checks names, types, brackets and semicolons before the program can run. The message above says exactly what was not accepted.',
        how: 'Go to the marked line, read the compiler message, and compare your code with the example below.',
        ex: { bad: 'int x = 5\ncout << x;', good: 'int x = 5;\ncout << x;' }
      },
      {
        re: /^Runtime Error: integer divide by zero/,
        label: 'Division by zero',
        what: 'The program divided a whole number by zero.',
        why: 'Dividing by zero has no answer. For integers this crashes the program (on a normal computer you would see "Floating point exception").',
        how: 'Check that the divisor is not zero before dividing.',
        fix: (c) => guardDivision(c, /using\s+namespace\s+std/.test(c.code) ? 'cout << "Cannot divide by zero" << endl;' : 'std::cout << "Cannot divide by zero" << std::endl;'),
        ex: { bad: 'int people = 0;\ncout << 100 / people;', good: 'int people = 0;\nif (people != 0) {\n    cout << 100 / people;\n} else {\n    cout << "Cannot divide by zero";\n}' }
      },
      {
        re: /^Runtime Error: out of bounds memory access/,
        label: 'Invalid memory access',
        what: 'The program read or wrote memory outside of what it owns.',
        why: 'This usually comes from an array index that is too big or negative, or from using an invalid pointer. On a normal computer this is a "segmentation fault".',
        how: 'Check array indexes (valid ones are 0 to size − 1) and make sure pointers point to real data.',
        ex: { bad: 'int a[3] = {1, 2, 3};\ncout << a[100000];', good: 'int a[3] = {1, 2, 3};\ncout << a[2];' }
      },
      {
        re: /^Runtime Error: stack overflow/,
        label: 'Stack overflow',
        what: 'The program ran out of memory for function calls.',
        why: 'Usually a recursive function that never reaches its base case, or a very large local array.',
        how: 'Add or fix the base case of the recursion; use `vector` for very large arrays.',
        ex: { bad: 'int f(int n) { return n * f(n - 1); }', good: 'int f(int n) {\n    if (n <= 1) return 1;\n    return n * f(n - 1);\n}' }
      },
      {
        re: /^Runtime Error: (unreachable|out of memory)/,
        label: 'Program aborted',
        what: 'The program stopped abnormally (it was aborted or ran out of memory).',
        why: 'Common causes are a failed `assert`, calling `abort()`, using too much memory (the limit here is 64 MB), or code that would throw an exception.',
        how: 'Check assertions, large allocations and loops that keep adding data.',
        ex: { bad: 'vector<int> v;\nwhile (true) v.push_back(1);', good: 'vector<int> v;\nfor (int i = 0; i < 100; i++) v.push_back(1);' }
      },
      {
        re: /^Runtime Error: Program exited with code (\d+)/,
        label: 'Non-zero exit code',
        what: (c) => 'The program finished with exit code ' + c.m[1] + ' instead of 0.',
        why: '`return 0;` from `main` means success. Any other value (or `exit(n)`) tells the system something went wrong.',
        how: 'If this is intentional, nothing is broken. Otherwise make `main` end with `return 0;`.',
        ex: { bad: 'int main() {\n    return 1;\n}', good: 'int main() {\n    return 0;\n}' }
      }
    ]
  };

  /* ------------------------------------------------------------------ *
   * Matching a static-analysis finding to the real error
   * ------------------------------------------------------------------ */
  const KEYWORDS = {
    python: (p) => [p.type],
    javascript: (p) => [p.type],
    java: (p) => (p.type === 'Compilation Error' ? ['error:'] : [p.type, 'Exception']),
    cpp: (p) => (p.type === 'Compilation Error' ? ['error:']
      : /divide by zero/.test(p.message) ? ['Floating point exception']
      : /out of bounds/.test(p.message) ? ['past the end', 'Undefined behavior'] : ['\u0000'])
  };
  function matchStatic(lang, p, issues, phase) {
    let best = null, bestScore = 0;
    const keys = KEYWORDS[lang] ? KEYWORDS[lang](p) : [p.type];
    issues.forEach((it) => {
      if (it.severity === 'info') return;
      let s = 0;
      const typeHit = keys.some((k) => k && (it.message || '').indexOf(k) >= 0);
      if (typeHit) s += 3;
      if (p.line && it.line === p.line) s += 3;
      else if (p.line && Math.abs(it.line - p.line) === 1 && phase === 'compile') s += 1;
      // Prefer issues whose message mentions the same detail (e.g. the variable name).
      const name = (/'([\w$.]+)'/.exec(p.message) || [])[1];
      if (name && ((it.title || '') + (it.message || '')).indexOf(name) >= 0) s += 2;
      if (phase === 'compile' && (it.type === 'compile' || it.type === 'syntax')) s += 1;
      if (phase === 'runtime' && it.type === 'runtime') s += 1;
      if (!p.line && typeHit) s += 2;
      if (s > bestScore) { bestScore = s; best = it; }
    });
    return bestScore >= 6 ? best : null;
  }

  /** Guess the line of a Java runtime exception (CheerpJ reports no line numbers). */
  function guessJavaLine(p, code) {
    const masked = E.mask(code, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'"] }).masked.split('\n');
    const find = (re) => { for (let i = 0; i < masked.length; i++) if (re.test(masked[i])) return i + 1; return null; };
    if (p.type === 'ArithmeticException') return find(/(?<![\/*])[\/%]\s*(?!\s*[1-9])[A-Za-z_(0]/);
    if (/IndexOutOfBounds/.test(p.type)) return find(/\[[^\]]+\]/);
    if (p.type === 'NumberFormatException') return find(/\b(parseInt|parseDouble|valueOf|parseLong)\s*\(/);
    if (/InputMismatch|NoSuchElement/.test(p.type)) return find(/\.\s*next\w*\s*\(/);
    if (p.type === 'ClassCastException') return find(/\(\s*[A-Z]\w*\s*\)\s*\w/);
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Public: build the explanation
   * ------------------------------------------------------------------ */
  X.explain = function (lang, code, result, staticIssues) {
    const p = X.parse(lang, result, code);
    const phase = result.phase || 'runtime';
    const issues = staticIssues || [];
    if (lang === 'java' && !p.line && phase === 'runtime') { p.line = guessJavaLine(p, code) || null; p.lineGuessed = !!p.line; }
    if (lang === 'cpp' && !p.line && phase === 'runtime' && !result.timeout) {
      const kind = /divide by zero/.test(p.message) ? 'ArithmeticException' : /out of bounds/.test(p.message) ? 'ArrayIndexOutOfBoundsException' : null;
      if (kind) { p.line = guessJavaLine({ type: kind }, code) || null; p.lineGuessed = !!p.line; }
    }

    const ctx = { code, lines: code.split('\n'), line: p.line, col: p.col, type: p.type, message: p.message, details: p.details };
    const out = {
      type: p.type, message: p.message, line: p.line, col: p.col, lineGuessed: !!p.lineGuessed,
      raw: result.raw || '', phase, label: null, source: 'kb'
    };

    let st = (p.type === 'TimeLimitExceeded') ? null : matchStatic(lang, p, issues, phase);
    if (st && !p.line) { out.line = ctx.line = st.line; out.lineGuessed = true; }

    const key = (p.type + ': ' + p.message).replace(/^Runtime Error: Runtime Error/, 'Runtime Error');
    const entry = (KB[lang] || []).find((k) => k.re.test(key)) || null;
    if (entry) {
      ctx.m = key.match(entry.re) || [];
      if (entry.prep) entry.prep(ctx);
      if (entry.sug) ctx.sug = entry.sug(ctx);
      if (entry.label) out.label = entry.label;
    }
    const val = (f) => (typeof f === 'function' ? f(ctx) : f);

    if (st) {
      out.source = 'static';
      out.what = st.what; out.why = st.why; out.how = st.how;
      if (st.fix) {
        const res = E.applyFixes(code, [st]);
        out.fix = { code: res.code, changed: changedLines(st.fix) };
      }
      if (!out.fix && entry && entry.fix) {
        let f = null;
        try { f = entry.fix(ctx); } catch (e) { f = null; }
        if (f && f.code !== code) { out.fix = f; if (ctx.literal) out.how = val(entry.how); }
      }
      if (!out.fix && st.example) out.example = st.example;
    } else if (entry) {
      out.what = val(entry.what); out.why = val(entry.why); out.how = val(entry.how);
      let f = null;
      try { f = entry.fix ? entry.fix(ctx) : null; } catch (e) { f = null; }
      if (f && f.code !== code) out.fix = f;
      // `how` may depend on information discovered while building the fix (e.g. literal zero).
      out.how = val(entry.how);
    } else {
      out.source = 'generic';
      out.what = 'The program stopped with this error: `' + (p.message || p.type) + '`.';
      out.why = 'The message above is the exact error reported while ' + (phase === 'compile' ? 'compiling' : 'running') + ' your program.';
      out.how = 'Go to the marked line, read the message carefully and compare your code with a working example.';
    }
    if (entry && entry.ex) {
      const ex = entry.ex[lang] || entry.ex;
      if (ex && ex.bad) out.simple = ex;
    }
    out.where = whereText(out, lang);
    return out;
  };

  function changedLines(fix) {
    if (fix.insert) return fix.lines.map((_, i) => fix.line + i);
    return fix.lines.map((_, i) => fix.line + i);
  }

  function whereText(o, lang) {
    if (!o.line) {
      if (o.type === 'TimeLimitExceeded') return 'Somewhere in a loop or recursive function — the program never finished.';
      if (lang === 'cpp' && o.phase === 'runtime') return 'While the program was running (WebAssembly does not report the exact line). Look at divisions, array indexes and loops.';
      if (lang === 'java' && o.phase === 'runtime') return 'Inside your program while it was running (the in-browser Java runtime does not report line numbers).';
      return 'The error was reported for the program as a whole.';
    }
    return 'Line ' + o.line + (o.col ? ', column ' + o.col : '') + (o.lineGuessed ? ' (most likely location)' : '');
  }
})(window);
