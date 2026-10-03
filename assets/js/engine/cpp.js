/* Error Explanation Assistant — C++ analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;
  const C = E.cl;

  const KEYWORDS = new Set(('alignas alignof and asm auto bool break case catch char char16_t char32_t class const constexpr const_cast continue decltype ' +
    'default delete do double dynamic_cast else enum explicit export extern false float for friend goto if inline int long mutable namespace new ' +
    'noexcept not nullptr operator or private protected public register reinterpret_cast return short signed sizeof static static_assert static_cast ' +
    'struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while ' +
    'override final include define ifndef ifdef endif pragma').split(' '));
  const STD = ['cout', 'cin', 'endl', 'cerr', 'clog', 'string', 'vector', 'map', 'set', 'unordered_map', 'unordered_set', 'pair', 'make_pair', 'getline',
    'to_string', 'stoi', 'stod', 'stol', 'sort', 'swap', 'max', 'min', 'abs', 'sqrt', 'pow', 'array', 'queue', 'stack', 'deque', 'list', 'tuple',
    'fixed', 'setw', 'setprecision', 'reverse', 'find', 'count', 'accumulate', 'begin', 'end', 'move', 'unique_ptr', 'shared_ptr', 'make_unique',
    'make_shared', 'istringstream', 'ostringstream', 'stringstream', 'ifstream', 'ofstream', 'fstream', 'runtime_error', 'exception', 'numeric_limits',
    'size_t', 'boolalpha', 'ws', 'flush', 'ios', 'exit', 'rand', 'srand', 'priority_queue', 'function', 'optional', 'invalid_argument', 'out_of_range'];
  const STD_SET = new Set(STD);
  const KNOWN = new Set(STD.concat(('std main printf scanf puts gets putchar getchar malloc calloc realloc free strlen strcpy strcmp strcat memset memcpy ' +
    'time NULL EOF INT_MAX INT_MIN RAND_MAX size push_back pop_back length at data c_str empty insert erase clear front back first second ' +
    'int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t assert system').split(' ')));
  const HEADERS = {
    iostream: ['cout', 'cin', 'endl', 'cerr', 'clog'],
    vector: ['vector'],
    string: ['getline', 'to_string', 'stoi', 'stod'],
    cmath: ['sqrt', 'pow', 'ceil', 'floor', 'fabs', 'round', 'log', 'log10', 'sin', 'cos', 'tan', 'hypot'],
    iomanip: ['setw', 'setprecision', 'setfill'],
    algorithm: ['sort', 'reverse', 'find', 'count', 'max_element', 'min_element', 'binary_search'],
    map: ['map'],
    cstdlib: ['rand', 'srand'],
    cstring: ['strlen', 'strcpy', 'strcmp', 'strcat'],
    cstdio: ['printf', 'scanf', 'puts']
  };
  const DIRECTIVES = ['include', 'define', 'ifndef', 'ifdef', 'endif', 'pragma', 'undef', 'if', 'else', 'elif', 'error'];
  const SPECIAL = { String: 'string', Cout: 'cout', Cin: 'cin', Endl: 'endl', end1: 'endl', println: 'cout', print: 'cout', System: 'cout', boolean: 'bool', Bool: 'bool' };

  E.register('cpp', function (code) {
    const P = E.prepare(code, { lineComment: ['//'], blockComment: [['/*', '*/']], strings: ['"', "'"] });
    const raw = P.raw, ml = P.ml, N = raw.length;
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };
    const info = C.blockInfo(P, 'cpp');
    const declared = C.declaredNames(P, 'cpp');
    const skipTok = new Set();
    let m;

    E.stringIssues(P, 'cpp').forEach(add);
    E.checkBrackets(P, 'cpp').forEach(add);

    const hasUsingStd = /^\s*using\s+namespace\s+std\s*;/m.test(P.masked);
    const includes = {};
    let lastInclude = -1;
    ml.forEach(function (l, i) {
      const im = raw[i].match(/^\s*#\s*include\s*[<"]\s*([\w./]+)\s*[>"]/);
      if (im) { includes[im[1]] = i; lastInclude = i; }
    });

    // Preprocessor problems.
    ml.forEach(function (l, i) {
      const r = raw[i];
      let mm;
      if ((mm = r.match(/^\s*#\s*([A-Za-z_]+)/)) && DIRECTIVES.indexOf(mm[1]) < 0) {
        const sug = E.closest(mm[1], DIRECTIVES, 2);
        if (sug) {
          const pos = r.indexOf(mm[1]);
          add({
            type: 'compile', line: i + 1, col: pos + 1,
            title: 'Misspelled directive `#' + mm[1] + '`',
            message: 'error: invalid preprocessing directive #' + mm[1],
            what: 'This line starts with `#' + mm[1] + '`, which is not a known preprocessor directive.',
            why: 'Lines starting with `#` are instructions for the preprocessor, and only a fixed set of words is allowed. `#' + mm[1] + '` looks like a typo of `#' + sug + '`.',
            how: 'Change it to `#' + sug + '`.',
            fix: E.fixReplace(i + 1, E.replaceRange(r, pos, pos + mm[1].length, sug))
          });
          skipTok.add(i + ':' + mm[1]);
        }
      }
      if ((mm = r.match(/^(\s*#\s*include\s*)([A-Za-z_][\w.]*)\s*$/))) {
        add({
          type: 'compile', line: i + 1, col: mm[1].length + 1,
          title: 'Header name needs `< >`',
          message: 'error: #include expects "FILENAME" or <FILENAME>',
          what: '`#include ' + mm[2] + '` does not wrap the header name in angle brackets.',
          why: 'The preprocessor needs to know where the file name starts and ends. Standard library headers are written inside `< >`.',
          how: 'Write `#include <' + mm[2] + '>`.',
          fix: E.fixReplace(i + 1, mm[1] + '<' + mm[2] + '>')
        });
        skipTok.add(i + ':' + mm[2]);
      }
      if ((mm = r.match(/^(\s*#\s*include\s*<)(iostream|vector|string|cmath|iomanip|algorithm|fstream|sstream|map|set)\.h>/))) {
        add({
          type: 'compile', line: i + 1, col: mm[1].length + 1,
          title: 'Old-style header `<' + mm[2] + '.h>`',
          message: 'fatal error: ' + mm[2] + '.h: No such file or directory',
          what: 'This includes `<' + mm[2] + '.h>`, an old pre-standard header name.',
          why: 'Modern C++ standard headers have no `.h` at the end. Old compilers like Turbo C++ accepted `iostream.h`, but current compilers (GCC, Clang, MSVC) do not have that file.',
          how: 'Use `#include <' + mm[2] + '>` and add `using namespace std;` (or write `std::` before names).',
          fix: E.fixReplace(i + 1, r.replace(mm[2] + '.h', mm[2]))
        });
      }
    });

    // Names from std:: used without `std::` or `using namespace std;`.
    if (!hasUsingStd) {
      const firstUse = {};
      ml.forEach(function (l, i) {
        if (/^\s*#/.test(l)) return;
        const re = /(?<![\w.:>])(cout|cin|endl|cerr|string|vector|getline|map|to_string)\b/g;
        let mm;
        while ((mm = re.exec(l))) {
          if (declared.has(mm[1]) && !STD_SET.has(mm[1])) continue;
          if (mm[1] === 'string' && /#\s*include/.test(l)) continue;
          if (firstUse[mm[1]] == null) firstUse[mm[1]] = { line: i, col: mm.index };
        }
      });
      const names = Object.keys(firstUse);
      if (names.length) {
        const first = names.map(function (n) { return firstUse[n]; }).sort(function (a, b) { return a.line - b.line || a.col - b.col; })[0];
        const at = lastInclude >= 0 ? lastInclude + 2 : 1;
        add({
          type: 'compile', line: first.line + 1, col: first.col + 1,
          title: '`' + names.slice(0, 3).join('`, `') + '` not found — missing `std::`',
          message: "error: '" + raw[first.line].slice(first.col).match(/\w+/)[0] + "' was not declared in this scope; did you mean 'std::" + raw[first.line].slice(first.col).match(/\w+/)[0] + "'?",
          what: 'The code uses ' + names.map(function (n) { return '`' + n + '`'; }).join(', ') + ' without saying they come from the standard library.',
          why: 'Everything in the C++ standard library lives in a "namespace" called `std`. You either write the full name (`std::cout`) or add `using namespace std;` once near the top so the short names work.',
          how: 'Add `using namespace std;` after your `#include` lines (or write `std::` before each name).',
          fix: E.fixInsert(at, 'using namespace std;')
        });
      }
    }

    // Missing #include for well-known functions.
    Object.keys(HEADERS).forEach(function (h) {
      if (includes[h] != null || includes['bits/stdc++.h'] != null) return;
      if (h === 'string' && includes.iostream != null) return;
      if (h === 'cstdio' && includes['stdio.h'] != null) return;
      if (h === 'cmath' && includes['math.h'] != null) return;
      for (let i = 0; i < N; i++) {
        if (/^\s*#/.test(ml[i])) continue;
        const re = new RegExp('(?<![\\w.>])(?:std::)?(' + HEADERS[h].join('|') + ')\\b' + (h === 'iostream' || h === 'vector' || h === 'map' ? '' : '\\s*\\('));
        const mm = re.exec(ml[i]);
        if (!mm || declared.has(mm[1]) && !STD_SET.has(mm[1])) continue;
        if (h === 'map' && !/\bmap\s*</.test(ml[i])) continue;
        if (h === 'vector' && !/\bvector\s*</.test(ml[i])) continue;
        const at = lastInclude >= 0 ? lastInclude + 2 : 1;
        add({
          type: 'compile', line: i + 1, col: mm.index + 1,
          title: 'Missing `#include <' + h + '>`',
          message: "error: '" + mm[1] + "' was not declared in this scope",
          what: 'The code uses `' + mm[1] + '`, but the header that provides it, `<' + h + '>`, is not included.',
          why: 'C++ only knows about library features after you include the header file where they are declared. `' + mm[1] + '` is declared in `<' + h + '>`.',
          how: 'Add `#include <' + h + '>` at the top of the file.',
          fix: E.fixInsert(lastInclude >= 0 ? lastInclude + 2 : 1, '#include <' + h + '>')
        });
        void at;
        return;
      }
    });

    for (let i = 0; i < N; i++) {
      const l = ml[i], r = raw[i];
      if (!l.trim() || /^\s*#/.test(l)) continue;

      // cout >> / cin <<
      if (/\b(?:std::)?cout\s*>>/.test(l) || /\b(?:std::)?cin\s*<</.test(l)) {
        const isOut = /\bcout\b/.test(l);
        const wrong = isOut ? '>>' : '<<', right = isOut ? '<<' : '>>';
        const pos = l.indexOf(wrong);
        let s = r;
        const re = new RegExp(E.escRe(wrong), 'g');
        let mm;
        const hits = [];
        while ((mm = re.exec(l))) hits.push(mm.index);
        for (let k = hits.length - 1; k >= 0; k--) s = E.replaceRange(s, hits[k], hits[k] + 2, right);
        add({
          type: 'compile', line: i + 1, col: pos + 1,
          title: '`' + (isOut ? 'cout' : 'cin') + '` uses `' + right + '`, not `' + wrong + '`',
          message: "error: no match for 'operator" + wrong + "' (operand types are 'std::" + (isOut ? 'ostream' : 'istream') + "' and ...)",
          what: '`' + (isOut ? 'cout' : 'cin') + '` is used with `' + wrong + '`.',
          why: 'Think of the arrows as showing which way the data flows. Output goes *into* `cout` (`cout << value`), and input comes *out of* `cin` into your variable (`cin >> variable`).',
          how: 'Use `' + right + '` with `' + (isOut ? 'cout' : 'cin') + '`.',
          fix: E.fixReplace(i + 1, s)
        });
      }

      // void main
      if ((m = l.match(/^(\s*)void\s+main\s*\(/))) {
        add({
          type: 'compile', line: i + 1, col: m[1].length + 1,
          title: '`main` must return `int`',
          message: "error: '::main' must return 'int'",
          what: '`main` is declared as `void main()`.',
          why: 'The C++ standard requires `main` to return an `int` — a status code that tells the operating system whether the program succeeded (0 means success). Some old compilers allowed `void main`, modern ones reject it.',
          how: 'Write `int main()`. You can add `return 0;` at the end (it is optional for `main`).',
          fix: E.fixReplace(i + 1, r.replace(/\bvoid(\s+main)/, 'int$1'))
        });
      }

      // 'hello' multi-character literal
      const cr = /'( {2,})'/g;
      while ((m = cr.exec(l))) {
        const inner = r.slice(m.index + 1, m.index + 1 + m[1].length);
        if (/^\\(x[0-9a-fA-F]+|[0-7]{1,3}|u[0-9a-fA-F]{4})$/.test(inner)) continue;
        add({
          type: 'warning', line: i + 1, col: m.index + 1,
          title: 'Text in single quotes',
          message: 'warning: multi-character character constant [-Wmultichar]',
          what: "`'" + inner + "'` puts several characters inside single quotes.",
          why: "Single quotes are only for one character (`char`), like `'A'`. With several characters you get a strange number instead of text, and comparisons or printing behave oddly.",
          how: 'Use double quotes for text: `"' + inner + '"`.',
          fix: E.fixReplace(i + 1, E.replaceRange(r, m.index, m.index + m[0].length, '"' + inner + '"'))
        });
      }
    }

    // Class/struct without `;`
    (info.classNoSemi || []).forEach(function (c) {
      add({
        type: 'compile', line: c.line, col: c.col,
        title: 'Missing `;` after class/struct definition',
        message: "error: expected ';' after class definition",
        what: 'The class or struct that starts on line ' + c.open + ' ends with `}` but no semicolon.',
        why: 'In C++ a class or struct definition is a statement, so its closing brace must be followed by `;`. (Functions do not need one, which makes this easy to forget.)',
        how: 'Write `};` instead of `}`.',
        fix: E.fixReplace(c.line, E.replaceRange(raw[c.line - 1], c.col, c.col, ';'))
      });
    });

    // new without delete / delete vs delete[]
    (function () {
      const arrays = {}, singles = {};
      ml.forEach(function (l, i) {
        const re = /\b([A-Za-z_]\w*)\s*=\s*new\s+[\w:<>]+\s*(\[)?/g;
        let mm;
        while ((mm = re.exec(l))) (mm[2] ? arrays : singles)[mm[1]] = i;
      });
      const text = P.masked;
      Object.keys(arrays).forEach(function (n) {
        const d = new RegExp('\\bdelete\\s+' + n + '\\b').exec(text);
        if (d) {
          let line = text.slice(0, d.index).split('\n').length - 1;
          add({
            type: 'warning', line: line + 1, col: 1,
            title: 'Use `delete[]` for arrays',
            message: "warning: 'delete' applied to a pointer that was allocated with 'new[]'; did you mean 'delete[]'? [-Wmismatched-new-delete]",
            what: '`' + n + '` was created with `new ...[ ]` (an array) on line ' + (arrays[n] + 1) + ', but it is freed with plain `delete`.',
            why: 'Memory created with `new[]` must be released with `delete[]`. Using the wrong form is undefined behavior and can corrupt memory.',
            how: 'Write `delete[] ' + n + ';`.',
            fix: E.fixReplace(line + 1, raw[line].replace(new RegExp('\\bdelete\\s+' + n + '\\b'), 'delete[] ' + n))
          });
        } else if (!new RegExp('\\bdelete\\s*\\[\\s*\\]\\s*' + n + '\\b').test(text)) leak(n, arrays[n], true);
      });
      Object.keys(singles).forEach(function (n) {
        if (!new RegExp('\\bdelete\\s+' + n + '\\b').test(text) && !/\b(return|unique_ptr|shared_ptr)\b/.test(ml[singles[n]])) leak(n, singles[n], false);
      });
      function leak(n, i, arr) {
        add({
          type: 'warning', line: i + 1, col: 1,
          title: 'Memory from `new` is never freed',
          message: 'No compiler error — memory leak',
          what: '`' + n + '` gets memory with `new` here, but there is no matching `delete' + (arr ? '[]' : '') + ' ' + n + ';` anywhere.',
          why: 'Memory created with `new` stays reserved until you release it. If you never `delete` it, the program "leaks" memory, which adds up in long-running programs or loops.',
          how: 'Free it with `delete' + (arr ? '[]' : '') + ' ' + n + ';` when you are done — or better, use `' + (arr ? 'std::vector' : 'std::unique_ptr') + '`, which cleans up automatically.',
          example: { bad: raw[i].trim() + '\n// ... use ' + n + ' ...', good: raw[i].trim() + '\n// ... use ' + n + ' ...\ndelete' + (arr ? '[]' : '') + ' ' + n + ';' }
        });
      }
    })();

    // getline after cin >>
    (function () {
      let pending = -1;
      for (let i = 0; i < N; i++) {
        const l = ml[i];
        const gl = /\bgetline\s*\(\s*(?:std::)?cin\b/.exec(l);
        if (gl && pending >= 0) {
          add({
            type: 'logical', line: i + 1, col: gl.index + 1,
            title: '`getline` after `cin >>` reads an empty line',
            message: 'No error — but the input is skipped (empty string)',
            what: '`getline(cin, ...)` runs after a value was read with `cin >>` on line ' + (pending + 1) + '.',
            why: '`cin >>` stops reading at the Enter key and leaves that newline waiting. `getline` then immediately reads the leftover newline and returns an empty string, so it looks like the input was skipped.',
            how: 'Add `cin.ignore();` after the `cin >>` line to throw away the leftover newline.',
            fix: E.fixInsert(pending + 2, E.indentOf(raw[pending]) + 'cin.ignore(); // discard the leftover newline')
          });
          pending = -1;
        } else if (/\bcin\s*>>/.test(l)) pending = i;
        else if (gl || /\bcin\.ignore\b/.test(l)) pending = -1;
      }
    })();

    const intVars = new Set();
    ml.forEach(function (l) {
      const mm = l.match(/^\s*(?:const\s+)?(?:unsigned\s+)?(?:int|long|short|size_t)\s+([^;()]+);/);
      if (mm) E.splitTop(mm[1]).forEach(function (p) { const nm = p.match(/^\s*([A-Za-z_]\w*)(?!\s*\[)/); if (nm) intVars.add(nm[1]); });
      const fm = l.match(/\bfor\s*\(\s*int\s+([A-Za-z_]\w*)/);
      if (fm) intVars.add(fm[1]);
    });

    C.unknownIdents(P, {
      declared: declared, known: KNOWN, keywords: KEYWORDS, special: SPECIAL, std: STD_SET,
      skipLine: function (l, i) { return /^\s*#/.test(raw[i]); },
      skipToken: function (name, before, after, i) { return skipTok.has(i + ':' + name); },
      make: function (i, idx, name, sug, isStd) {
        const isKw = KEYWORDS.has(sug);
        const caseOnly = sug.toLowerCase() === name.toLowerCase();
        return {
          type: 'compile', line: i + 1, col: idx + 1,
          title: caseOnly ? 'Wrong capitalisation: `' + name + '` should be `' + sug + '`' : isKw ? 'Misspelled keyword `' + name + '` (should be `' + sug + '`)' : '`' + name + '` was not declared (did you mean `' + sug + '`?)',
          message: isStd ? "error: '" + name + "' is not a member of 'std'; did you mean '" + sug + "'?" : "error: '" + name + "' was not declared in this scope; did you mean '" + sug + "'?",
          what: 'The code uses `' + name + '`, which the compiler does not recognise.',
          why: caseOnly ? 'C++ is case-sensitive: `' + name + '` and `' + sug + '` are different names. Standard library names and keywords are all lowercase.'
            : isKw ? 'Keywords and type names must be spelled exactly.'
            : 'Every name must be declared before it is used, with exactly the same spelling. `' + name + '` looks like a typo of `' + sug + '`.' + (name === 'end1' ? ' (`endl` ends with a lowercase L, not the digit 1.)' : ''),
          how: 'Change `' + name + '` to `' + sug + '`.',
          fix: E.fixReplace(i + 1, E.replaceWord(raw[i], ml[i], name, sug, '(?<![\\w.])'))
        };
      }
    }).forEach(add);

    C.missingSemis(P, 'cpp', info).forEach(add);
    C.assignInCondition(P, 'cpp').forEach(add);
    C.offByOne(P, 'cpp').forEach(add);
    C.semicolonAfterControl(P, 'cpp').forEach(add);
    C.divZero(P, 'cpp').forEach(add);
    C.badOperators(P, 'cpp').forEach(add);
    C.arrayBounds(P, 'cpp').forEach(add);
    C.intDivision(P, 'cpp', intVars).forEach(add);
    C.missingReturn(P, 'cpp').forEach(add);
    C.uninitialized(P, 'cpp', info).forEach(add);

    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
