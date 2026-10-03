/*!
 * Error Explanation Assistant — analysis engine core.
 * Shared helpers used by every language analyzer. No dependencies; runs in the
 * browser (window.EEA) and in Node (globalThis.EEA) for testing.
 *
 * An issue object looks like:
 * {
 *   type: 'syntax' | 'compile' | 'runtime' | 'logical' | 'warning' | 'style',
 *   line: 1-based line number, col?: 1-based column,
 *   title, message (what the compiler/interpreter would print),
 *   what, why, how  (beginner explanations; `backticks` render as code),
 *   fix?:     { line, endLine?, lines: [...] }          replace a range of lines
 *          or { line, insert: true, lines: [...] }      insert lines before `line`
 *   example?: { bad, good }                             shown when no automatic fix
 *   tip?: string
 * }
 */
(function (root) {
  'use strict';

  const E = (root.EEA = root.EEA || {});
  const analyzers = {};

  E.TYPES = {
    syntax:  { label: 'Syntax Error',      severity: 'error' },
    compile: { label: 'Compilation Error', severity: 'error' },
    runtime: { label: 'Runtime Error',     severity: 'error' },
    logical: { label: 'Logical Error',     severity: 'warning' },
    warning: { label: 'Warning',           severity: 'warning' },
    style:   { label: 'Best Practice',     severity: 'info' }
  };
  const SEV_RANK = { error: 0, warning: 1, info: 2 };

  E.LANGS = {
    python:     { label: 'Python',     ext: ['py', 'pyw'] },
    java:       { label: 'Java',       ext: ['java'] },
    cpp:        { label: 'C++',        ext: ['cpp', 'cc', 'cxx', 'c', 'h', 'hpp'] },
    javascript: { label: 'JavaScript', ext: ['js', 'mjs', 'cjs', 'jsx'] },
    html:       { label: 'HTML',       ext: ['html', 'htm'] },
    css:        { label: 'CSS',        ext: ['css'] }
  };

  E.register = function (lang, fn) { analyzers[lang] = fn; };

  /** Run one analyzer and return the raw (un-normalised) issue list. */
  E.run = function (lang, code) {
    const fn = analyzers[lang];
    if (!fn) return [];
    try { return fn(code) || []; }
    catch (err) {
      if (root.console) console.error('[Error Explanation Assistant] ' + lang + ' analyzer failed:', err);
      return [];
    }
  };

  /** Public entry point: analyse `code` written in `lang`. */
  E.analyze = function (code, lang) {
    code = String(code || '').replace(/\r\n?/g, '\n');
    if (!code.trim()) return [];
    return E.finalize(E.run(lang, code));
  };

  E.finalize = function (list) {
    const seen = new Set();
    const out = [];
    // A broken string makes everything after it on that line unreliable.
    const blocked = new Set();
    list.forEach(function (it) { if (it && it.blocksLine) blocked.add(it.line); });
    list.forEach(function (it) {
      if (!it) return;
      if (blocked.has(it.line) && !it.blocksLine) return;
      const key = it.line + '|' + it.title;
      if (seen.has(key)) return;
      seen.add(key);
      const t = E.TYPES[it.type] || E.TYPES.warning;
      it.typeLabel = t.label;
      it.severity = it.severity || t.severity;
      out.push(it);
    });
    out.sort(function (a, b) {
      return a.line - b.line || SEV_RANK[a.severity] - SEV_RANK[b.severity];
    });
    return out;
  };

  /* ------------------------------------------------------------------ *
   * Fix application (used by the UI for "corrected code")
   * ------------------------------------------------------------------ */
  E.applyFixes = function (code, issues) {
    const lines = code.replace(/\r\n?/g, '\n').split('\n');
    const fixes = issues.filter(function (i) { return i.fix; }).map(function (i) { return i.fix; });
    fixes.sort(function (a, b) {
      return b.line - a.line || (a.insert ? 1 : 0) - (b.insert ? 1 : 0);
    });
    const used = [];
    let applied = 0;
    fixes.forEach(function (f) {
      if (f.insert) {
        lines.splice(f.line - 1, 0, ...f.lines);
        applied++;
        return;
      }
      const s = f.line, e = f.endLine || f.line;
      if (used.some(function (r) { return !(e < r[0] || s > r[1]); })) return;
      used.push([s, e]);
      lines.splice(s - 1, e - s + 1, ...f.lines);
      applied++;
    });
    return { code: lines.join('\n'), applied: applied, total: fixes.length };
  };

  /* ------------------------------------------------------------------ *
   * Text helpers
   * ------------------------------------------------------------------ */

  /**
   * Blank out comments and string contents (keeping quotes, newlines and
   * column positions) so pattern checks never trip over text inside them.
   */
  E.mask = function (code, o) {
    const n = code.length;
    const out = code.split('');
    const unterminated = [];
    const inside = [false];
    const lc = o.lineComment || [];
    const bc = o.blockComment || [];
    const qs = o.strings || [];
    let i = 0, line = 0, ls = 0;

    function blank(from, to) {
      for (let k = from; k < to && k < n; k++) {
        if (code[k] === '\n') { line++; ls = k + 1; inside[line] = true; }
        else out[k] = ' ';
      }
    }

    while (i < n) {
      const c = code[i];
      if (c === '\n') { line++; ls = i + 1; inside[line] = false; i++; continue; }
      let hit = false;

      for (let b = 0; b < bc.length && !hit; b++) {
        const a = bc[b][0], z = bc[b][1];
        if (code.startsWith(a, i)) {
          let j = code.indexOf(z, i + a.length);
          if (j < 0) {
            unterminated.push({ kind: 'comment', line: line + 1, col: i - ls + 1, token: a, close: z });
            j = n;
          } else j += z.length;
          blank(i, j);
          i = j;
          hit = true;
        }
      }
      if (hit) continue;

      for (let k = 0; k < lc.length; k++) {
        if (code.startsWith(lc[k], i)) {
          let j = code.indexOf('\n', i);
          if (j < 0) j = n;
          blank(i, j);
          i = j;
          hit = true;
          break;
        }
      }
      if (hit) continue;

      if (o.triple && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
        const q = code.substr(i, 3);
        const l0 = line + 1, c0 = i - ls + 1;
        const j = code.indexOf(q, i + 3);
        if (j < 0) {
          unterminated.push({ kind: 'string', line: l0, col: c0, token: q, triple: true });
          blank(i + 3, n);
          i = n;
        } else {
          blank(i + 3, j);
          i = j + 3;
        }
        continue;
      }

      if (qs.indexOf(c) >= 0) {
        const l0 = line + 1, c0 = i - ls + 1;
        let j = i + 1, closed = false;
        while (j < n) {
          const d = code[j];
          if (d === '\\') { j += 2; continue; }
          if (d === c) { closed = true; break; }
          if (d === '\n' && c !== '`') break;
          j++;
        }
        if (j > n) j = n;
        if (closed) { blank(i + 1, j); i = j + 1; }
        else {
          unterminated.push({ kind: 'string', line: l0, col: c0, token: c });
          blank(i + 1, j);
          i = j;
        }
        continue;
      }
      i++;
    }
    return { masked: out.join(''), unterminated: unterminated, inside: inside };
  };

  E.prepare = function (code, opts) {
    const r = E.mask(code, opts);
    const raw = code.split('\n');
    const inside = r.inside;
    for (let k = 0; k < raw.length; k++) inside[k] = !!inside[k];
    return { code: code, raw: raw, masked: r.masked, ml: r.masked.split('\n'), unterminated: r.unterminated, inside: inside };
  };

  /** Bracket depth at the start and end of every (masked) line. */
  E.depths = function (ml, open, close) {
    open = open || '([{';
    close = close || ')]}';
    const start = [], end = [];
    let d = 0;
    ml.forEach(function (l) {
      start.push(d);
      for (let k = 0; k < l.length; k++) {
        if (open.indexOf(l[k]) >= 0) d++;
        else if (close.indexOf(l[k]) >= 0) d = Math.max(0, d - 1);
      }
      end.push(d);
    });
    return { start: start, end: end };
  };

  /** Index of the bracket that closes the one at `openIdx` (or -1). */
  E.matchClose = function (s, openIdx) {
    const o = s[openIdx];
    const c = { '(': ')', '[': ']', '{': '}' }[o];
    let d = 0;
    for (let k = openIdx; k < s.length; k++) {
      if (s[k] === o) d++;
      else if (s[k] === c) { d--; if (d === 0) return k; }
    }
    return -1;
  };

  /** Split on commas that are not nested inside brackets. */
  E.splitTop = function (s) {
    const parts = [];
    let d = 0, cur = '';
    for (let k = 0; k < s.length; k++) {
      const ch = s[k];
      if ('([{'.indexOf(ch) >= 0) d++;
      else if (')]}'.indexOf(ch) >= 0) d--;
      if (ch === ',' && d === 0) { parts.push(cur); cur = ''; }
      else cur += ch;
    }
    parts.push(cur);
    return parts;
  };

  E.codeEnd = function (maskedLine) { return maskedLine.replace(/\s+$/, '').length; };
  E.indentOf = function (s) { return (s.match(/^[ \t]*/) || [''])[0]; };
  E.indentWidth = function (s) {
    let w = 0;
    for (const ch of E.indentOf(s)) w += ch === '\t' ? 4 : 1;
    return w;
  };
  E.replaceRange = function (s, a, b, rep) { return s.slice(0, a) + rep + s.slice(b); };
  E.insertAtCodeEnd = function (rawLine, maskedLine, str) {
    const e = E.codeEnd(maskedLine);
    return rawLine.slice(0, e) + str + rawLine.slice(e);
  };
  E.escRe = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };

  E.fixReplace = function (line, text) {
    return { line: line, lines: Array.isArray(text) ? text : [text] };
  };
  E.fixInsert = function (before, lines) {
    return { line: before, insert: true, lines: Array.isArray(lines) ? lines : [lines] };
  };

  /** Replace every occurrence of `word` (found via the masked line) in the raw line. */
  E.replaceWord = function (rawLine, maskedLine, word, rep, lookbehind) {
    const re = new RegExp((lookbehind || '(?<![\\w$.])') + E.escRe(word) + '(?![\\w$])', 'g');
    const hits = [];
    let m;
    while ((m = re.exec(maskedLine))) hits.push(m.index);
    let s = rawLine;
    for (let k = hits.length - 1; k >= 0; k--) s = E.replaceRange(s, hits[k], hits[k] + word.length, rep);
    return s;
  };

  /* Optimal-string-alignment distance (Levenshtein + adjacent swaps). */
  E.osa = function (a, b, max) {
    if (Math.abs(a.length - b.length) > (max == null ? 99 : max)) return 99;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[a.length][b.length];
  };

  /** How many typos we tolerate for a word of this length. 0.5 = case-only. */
  E.maxDist = function (len) { return len <= 3 ? 0.5 : len <= 5 ? 1 : 2; };

  /** Closest word in `pool`, preferring case-only differences. */
  E.closest = function (word, pool, max) {
    const lw = word.toLowerCase();
    let best = null, bd = Infinity;
    for (const w of pool) {
      if (!w || w === word) continue;
      const lv = w.toLowerCase();
      const d = lv === lw ? 0.5 : E.osa(lw, lv, Math.ceil(max));
      if (d < bd) { bd = d; best = w; if (d === 0.5) break; }
    }
    return bd <= max ? best : null;
  };

  /* ------------------------------------------------------------------ *
   * Shared checks: brackets and strings
   * ------------------------------------------------------------------ */
  const PAIR = { '(': ')', '[': ']', '{': '}' };
  const RPAIR = { ')': '(', ']': '[', '}': '{' };
  const BNAME = { '(': 'parenthesis', ')': 'parenthesis', '[': 'square bracket', ']': 'square bracket', '{': 'curly brace', '}': 'curly brace' };
  const KIND = { python: 'syntax', javascript: 'syntax', java: 'compile', cpp: 'compile', css: 'syntax', html: 'syntax' };
  E.kindFor = function (lang) { return KIND[lang] || 'syntax'; };

  function bracketMsg(lang, kind, a, b) {
    switch (lang) {
      case 'python':
        if (kind === 'unclosed') return "SyntaxError: '" + a + "' was never closed";
        if (kind === 'unexpected') return "SyntaxError: unmatched '" + a + "'";
        return "SyntaxError: closing parenthesis '" + b + "' does not match opening parenthesis '" + a + "'";
      case 'javascript':
        if (kind === 'unclosed') {
          return a === '(' ? 'SyntaxError: missing ) after argument list'
            : a === '[' ? 'SyntaxError: missing ] after element list'
            : 'SyntaxError: Unexpected end of input';
        }
        return "SyntaxError: Unexpected token '" + (kind === 'unexpected' ? a : b) + "'";
      case 'java':
        if (kind === 'unclosed') return a === '{' ? 'error: reached end of file while parsing' : "error: '" + PAIR[a] + "' expected";
        if (kind === 'unexpected') return a === '}' ? 'error: class, interface, enum, or record expected' : 'error: illegal start of expression';
        return "error: '" + PAIR[a] + "' expected";
      case 'cpp':
        if (kind === 'unclosed') return a === '{' ? "error: expected '}' at end of input" : "error: expected '" + PAIR[a] + "' before ';' token";
        if (kind === 'unexpected') return a === '}' ? "error: expected declaration before '}' token" : "error: expected primary-expression before '" + a + "' token";
        return "error: expected '" + PAIR[a] + "' before '" + b + "' token";
      default:
        if (kind === 'unclosed') return 'Unclosed ' + BNAME[a] + " '" + a + "'";
        if (kind === 'unexpected') return "Unexpected '" + a + "'";
        return "Expected '" + PAIR[a] + "' but found '" + b + "'";
    }
  }

  function unclosedFix(P, s, lang) {
    const close = PAIR[s.ch];
    if (s.ch === '{' && lang !== 'python') {
      let last = P.raw.length;
      while (last > 1 && !P.raw[last - 1].trim()) last--;
      return E.fixInsert(last + 1, E.indentOf(P.raw[s.line - 1]) + '}');
    }
    let li = s.line - 1;
    while (li + 1 < P.ml.length && /[,(\[]\s*$/.test(P.ml[li]) && P.ml[li + 1].trim()) li++;
    const m = P.ml[li];
    let pos = E.codeEnd(m);
    const tm = m.slice(0, pos).match(/\s*[:;{]$/);
    if (tm && (li !== s.line - 1 || pos - tm[0].length >= s.col)) pos -= tm[0].length;
    return E.fixReplace(li + 1, E.replaceRange(P.raw[li], pos, pos, close));
  }

  function unclosedIssue(P, s, lang) {
    const block = s.ch === '{' && lang !== 'python' && lang !== 'javascript-obj';
    return {
      type: KIND[lang], line: s.line, col: s.col,
      title: 'Missing closing ' + BNAME[s.ch] + " '" + PAIR[s.ch] + "'",
      message: bracketMsg(lang, 'unclosed', s.ch),
      what: 'You opened a ' + BNAME[s.ch] + ' `' + s.ch + '` here, but it is never closed with `' + PAIR[s.ch] + '`.',
      why: block
        ? 'Curly braces mark the start and end of a block of code (a function, loop, class or rule). Every `{` needs a matching `}`, otherwise the computer reaches the end of the file still waiting for the block to finish.'
        : 'Brackets always come in pairs. When an opening `' + s.ch + '` has no partner, the ' + (lang === 'python' ? 'interpreter' : 'compiler') + ' cannot tell where your expression ends, so it keeps reading the following code as part of it.',
      how: block
        ? 'Add a `}` where the block should end. Lining up each `}` with the line that opened the block makes missing braces easy to spot.'
        : 'Add the missing `' + PAIR[s.ch] + '` where the expression should end. Tip: most editors highlight the matching bracket when you place the cursor next to one.',
      fix: unclosedFix(P, s, lang)
    };
  }

  E.checkBrackets = function (P, lang) {
    const raw = P.raw, ml = P.ml, issues = [], stack = [];
    const type = KIND[lang];
    ml.forEach(function (l, li) {
      for (let ci = 0; ci < l.length; ci++) {
        const ch = l[ci];
        if (PAIR[ch]) { stack.push({ ch: ch, line: li + 1, col: ci + 1 }); continue; }
        if (!RPAIR[ch]) continue;
        const top = stack[stack.length - 1];
        if (top && top.ch === RPAIR[ch]) { stack.pop(); continue; }
        if (!top) {
          let fixed = E.replaceRange(raw[li], ci, ci + 1, '');
          issues.push({
            type: type, line: li + 1, col: ci + 1,
            title: 'Extra closing ' + BNAME[ch] + " '" + ch + "'",
            message: bracketMsg(lang, 'unexpected', ch),
            what: 'There is a closing `' + ch + '` that has no matching opening `' + RPAIR[ch] + '` before it.',
            why: 'Brackets always come in pairs. A closing bracket without a partner usually means one too many was typed, or the opening one was deleted by accident.',
            how: 'Remove the extra `' + ch + '`, or add the missing `' + RPAIR[ch] + '` where the group should start.',
            fix: fixed.trim() ? E.fixReplace(li + 1, fixed.replace(/\s+$/, '')) : { line: li + 1, lines: [] }
          });
          continue;
        }
        // A different opener is on top. If the right opener is deeper in the stack,
        // everything above it was simply never closed.
        let deeper = -1;
        for (let k = stack.length - 2; k >= 0; k--) if (stack[k].ch === RPAIR[ch]) { deeper = k; break; }
        if (deeper >= 0) {
          while (stack.length - 1 > deeper) issues.push(unclosedIssue(P, stack.pop(), lang));
          stack.pop();
        } else {
          issues.push({
            type: type, line: li + 1, col: ci + 1,
            title: "Mismatched brackets: '" + top.ch + "' closed with '" + ch + "'",
            message: bracketMsg(lang, 'mismatch', top.ch, ch),
            what: 'The ' + BNAME[top.ch] + ' `' + top.ch + '` opened on line ' + top.line + ' is closed with `' + ch + '` instead of `' + PAIR[top.ch] + '`.',
            why: 'Each kind of bracket must be closed by its own partner: `(` with `)`, `[` with `]` and `{` with `}`. Mixing them up confuses the ' + (lang === 'python' ? 'interpreter' : 'parser') + ' about where each group ends.',
            how: 'Replace `' + ch + '` with `' + PAIR[top.ch] + '`.',
            fix: E.fixReplace(li + 1, E.replaceRange(raw[li], ci, ci + 1, PAIR[top.ch]))
          });
          stack.pop();
        }
      }
    });
    stack.forEach(function (s) { issues.push(unclosedIssue(P, s, lang)); });
    return issues;
  };

  const STRING_MSG = {
    python: function (u) { return u.triple ? 'SyntaxError: unterminated triple-quoted string literal (detected at line ' + u.line + ')' : 'SyntaxError: unterminated string literal (detected at line ' + u.line + ')'; },
    javascript: function (u) { return u.token === '`' ? 'SyntaxError: Unterminated template literal' : 'SyntaxError: Invalid or unexpected token'; },
    java: function (u) { return u.token === "'" ? 'error: unclosed character literal' : 'error: unclosed string literal'; },
    cpp: function (u) { return 'error: missing terminating ' + u.token + ' character'; },
    css: function () { return 'Unclosed string'; }
  };

  function stringFix(P, u) {
    const li = u.line - 1, r = P.raw[li];
    if (u.triple) return { fix: E.fixReplace(u.line, r.replace(/\s+$/, '') + u.token) };
    if (u.token === "'") {
      const first = r.indexOf("'"), last = r.lastIndexOf("'");
      const inner = r.slice(first + 1, last);
      if (last > first && /\w'\w/.test(inner) && inner.indexOf('"') < 0) {
        return {
          apostrophe: true,
          fix: E.fixReplace(u.line, r.slice(0, first) + '"' + inner + '"' + r.slice(last + 1))
        };
      }
    }
    const rest = r.slice(u.col);
    const m = rest.match(/[)\]};,:]*\s*$/);
    const pos = u.col + rest.length - (m ? m[0].length : 0);
    return { fix: E.fixReplace(u.line, E.replaceRange(r, pos, pos, u.token)) };
  }

  E.stringIssues = function (P, lang) {
    const type = KIND[lang];
    return P.unterminated.map(function (u) {
      if (u.kind === 'comment') {
        return {
          type: type, line: u.line, col: u.col,
          title: 'Comment is never closed',
          message: lang === 'css' ? 'Unclosed comment' : lang === 'cpp' ? 'error: unterminated comment' : lang === 'java' ? 'error: unclosed comment' : 'SyntaxError: Invalid or unexpected token',
          what: 'A comment starts with `' + u.token + '` here, but the closing `' + u.close + '` is missing.',
          why: 'Everything after `' + u.token + '` is treated as a comment until `' + u.close + '` appears. Without it, all the code below is silently ignored.',
          how: 'Add `' + u.close + '` where the comment should end.',
          fix: E.fixReplace(u.line, P.raw[u.line - 1].replace(/\s+$/, '') + ' ' + u.close)
        };
      }
      const f = stringFix(P, u);
      const base = { blocksLine: true };
      const q = u.token;
      const isChar = (lang === 'java' || lang === 'cpp') && q === "'";
      if (f.apostrophe) {
        return {
          blocksLine: base.blocksLine,
          type: type, line: u.line, col: u.col,
          title: 'Apostrophe ends the string early',
          message: (STRING_MSG[lang] || STRING_MSG.css)(u),
          what: 'Your text contains an apostrophe (like in `It\'s`) inside a string that also uses single quotes `\'...\'`.',
          why: 'The apostrophe is the same character as the quote that started the string, so the ' + (lang === 'python' ? 'interpreter' : 'parser') + ' thinks the string ends there. The rest of the text then looks like broken code.',
          how: 'Wrap the text in double quotes `"..."` instead, or escape the apostrophe as `\\\'`.',
          fix: f.fix
        };
      }
      return {
        blocksLine: base.blocksLine,
        type: type, line: u.line, col: u.col,
        title: isChar ? 'Unclosed character literal' : 'String is missing its closing quote',
        message: (STRING_MSG[lang] || STRING_MSG.css)(u),
        what: 'A ' + (isChar ? 'character' : 'string') + ' starts with `' + q + '` here but never ends with a matching `' + q + '`.',
        why: 'Text values must start and end with the same quote character. ' +
          (q === '`' ? 'A template literal runs until the next backtick, so the rest of the file is swallowed.' : 'Strings cannot run past the end of the line, so the ' + (lang === 'python' ? 'interpreter' : 'compiler') + ' stops here confused.'),
        how: 'Add the closing `' + q + '` at the end of the text.',
        fix: f.fix
      };
    });
  };

  /* ------------------------------------------------------------------ *
   * Shared checks for C-style languages (JavaScript, Java, C++)
   * ------------------------------------------------------------------ */
  const C = (E.cl = {});

  /** Kind/depth of the curly-brace block each line starts in. */
  C.blockInfo = function (P, lang) {
    const ml = P.ml, info = [], stack = [];
    let prevCode = '';
    ml.forEach(function (l, li) {
      info.push({ depth: stack.length, kind: stack.length ? stack[stack.length - 1].kind : null, stack: stack.slice() });
      for (let k = 0; k < l.length; k++) {
        if (l[k] === '{') {
          let before = l.slice(0, k).trim();
          if (!before) before = prevCode;
          let kind = 'block';
          if (/\benum\b/.test(before)) kind = 'enum';
          else if (/\b(class|interface|record)\b/.test(before) || (lang === 'cpp' && /\b(struct|union)\b/.test(before) && !/\)/.test(before))) kind = 'class';
          else if (/(=|\breturn|\[\s*\]|,|\(|\{|:|\?)\s*$/.test(before) && !/\)\s*$/.test(before) && !/->\s*$/.test(before)) kind = 'init';
          else if (/=>\s*$/.test(before) || /->\s*$/.test(before)) kind = 'block';
          stack.push({ kind: kind, line: li + 1, col: k + 1 });
        } else if (l[k] === '}') {
          const top = stack.pop();
          if (top) top.closeLine = li + 1;
          if (top && top.kind === 'class' && lang === 'cpp') {
            const rest = l.slice(k + 1);
            let next = '';
            for (let j = li + 1; j < ml.length; j++) if (ml[j].trim()) { next = ml[j].trim(); break; }
            if (!/^\s*[\w\s,*&]*;/.test(rest) && !/^;/.test(next)) {
              (info.classNoSemi = info.classNoSemi || []).push({ line: li + 1, col: k + 1, open: top.line });
            }
          }
        }
      }
      if (l.trim()) prevCode = l.trim();
    });
    return info;
  };

  C.offByOne = function (P, lang) {
    const out = [];
    P.ml.forEach(function (l, i) {
      const m = l.match(/\bfor\s*\(([^;]*);\s*([A-Za-z_$][\w$]*)\s*<=\s*([A-Za-z_$][\w$.]*?)\s*(\.length\b(?!\s*\()|\.size\s*\(\s*\)|\.length\s*\(\s*\))\s*;/);
      if (!m) return;
      const k = l.indexOf('<=', l.indexOf(';', m.index));
      const arr = m[3], len = arr + m[4].replace(/\s+/g, '');
      const msg = {
        java: 'Exception in thread "main" java.lang.ArrayIndexOutOfBoundsException: Index ' + '<n> out of bounds for length <n>',
        cpp: 'Undefined behavior: reading past the end of the container',
        javascript: arr + '[' + len + '] is undefined'
      }[lang];
      out.push({
        type: lang === 'javascript' ? 'logical' : 'runtime', line: i + 1, col: k + 1,
        title: 'Loop goes one step too far (off-by-one)',
        message: msg.replace(/<n> out of bounds for length <n>/, 'N out of bounds for length N'),
        what: 'The loop condition `' + m[2] + ' <= ' + len + '` lets `' + m[2] + '` reach `' + len + '`, which is one past the last valid index.',
        why: 'Indexes start at 0, so a collection with 3 items has indexes 0, 1 and 2. On the final pass `' + arr + '[' + len + ']` does not exist' +
          (lang === 'java' ? ', and Java stops the program with an exception.' : lang === 'cpp' ? '; C++ does not check this and silently reads garbage memory or crashes.' : ', so JavaScript returns `undefined` and your result becomes `NaN` or wrong.'),
        how: 'Use `<` instead of `<=` so the loop stops at the last valid index.',
        fix: E.fixReplace(i + 1, E.replaceRange(P.raw[i], k, k + 2, '<'))
      });
    });
    return out;
  };

  C.semicolonAfterControl = function (P, lang) {
    const out = [];
    const hasDo = /\bdo\b/.test(P.masked);
    P.ml.forEach(function (l, i) {
      const m = l.match(/^(\s*(?:\}\s*)?(?:else\s+)?)(if|for|while)\s*\(/);
      if (!m) return;
      const open = l.indexOf('(', m[0].length - 1);
      const close = E.matchClose(l, open);
      if (close < 0) return;
      const rest = l.slice(close + 1);
      if (!/^\s*;/.test(rest)) return;
      if (m[2] === 'while' && hasDo) {
        let prev = '';
        for (let j = i - 1; j >= 0; j--) if (P.ml[j].trim()) { prev = P.ml[j].trim(); break; }
        if (/^\s*\}/.test(l) || /\}$/.test(prev)) return;
      }
      const semi = close + 1 + rest.indexOf(';');
      out.push({
        type: 'logical', line: i + 1, col: semi + 1,
        title: 'Stray semicolon after `' + m[2] + '(...)`',
        message: lang === 'cpp' ? 'warning: suggest braces around empty body in an ‘' + m[2] + '’ statement [-Wempty-body]' : lang === 'java' ? 'warning: empty statement after ' + m[2] : 'No error is shown — the code runs, but not the way you expect',
        what: 'There is a `;` right after the `' + m[2] + '(...)` condition.',
        why: 'A semicolon ends a statement, so this `' + m[2] + '` controls an empty statement. ' +
          (m[2] === 'if' ? 'The block on the next lines then runs every time, whether the condition is true or not.' : 'The loop body is empty, so the block below runs only once (or the loop never ends).'),
        how: 'Delete the semicolon so the block below belongs to the `' + m[2] + '`.',
        fix: E.fixReplace(i + 1, (P.raw[i].slice(0, semi) + P.raw[i].slice(semi + 1)).replace(/\s+$/, ''))
      });
    });
    return out;
  };

  /** Position of a bare assignment `=` at depth 0 inside a condition string, or -1. */
  C.bareAssign = function (cond) {
    let d = 0;
    for (let k = 0; k < cond.length; k++) {
      const ch = cond[k];
      if ('([{'.indexOf(ch) >= 0) d++;
      else if (')]}'.indexOf(ch) >= 0) d--;
      else if (ch === '=' && d === 0) {
        const p = cond[k - 1] || '', n = cond[k + 1] || '';
        if ('=!<>+-*/%&|^:'.indexOf(p) >= 0 || n === '=' || n === '>') continue;
        return k;
      }
    }
    return -1;
  };

  C.assignInCondition = function (P, lang) {
    const out = [];
    P.ml.forEach(function (l, i) {
      const re = /\b(if|while)\s*\(/g;
      let m;
      while ((m = re.exec(l))) {
        const open = m.index + m[0].length - 1;
        const close = E.matchClose(l, open);
        if (close < 0) continue;
        const cond = l.slice(open + 1, close);
        const k = C.bareAssign(cond);
        if (k < 0) continue;
        const pos = open + 1 + k;
        const lhs = cond.slice(0, k).trim(), rhs = cond.slice(k + 1).trim();
        const eq = lang === 'javascript' ? '===' : '==';
        const boolRhs = /^(true|false)$/.test(rhs);
        const javaCompile = lang === 'java' && !boolRhs;
        out.push({
          type: javaCompile ? 'compile' : 'logical', line: i + 1, col: pos + 1,
          title: 'Assignment `=` used instead of comparison `' + eq + '`',
          message: javaCompile ? 'error: incompatible types: int cannot be converted to boolean'
            : lang === 'cpp' ? 'warning: suggest parentheses around assignment used as truth value [-Wparentheses]'
            : 'No error is shown — but the condition is wrong',
          what: 'Inside the `' + m[1] + '` condition, `' + lhs + ' = ' + rhs + '` uses a single `=`.',
          why: 'A single `=` means "store this value", not "check if equal". ' +
            (javaCompile ? 'Java requires a true/false (boolean) condition, and an assignment of a number is not one, so it refuses to compile.'
              : 'The condition changes `' + lhs + '` to `' + rhs + '` and then tests that value, so it is ' + (/^(0|false|null|""|'')$/.test(rhs) ? 'always false' : 'almost always true') + ' and your variable is overwritten.'),
          how: 'Use `' + eq + '` to compare values.',
          fix: E.fixReplace(i + 1, E.replaceRange(P.raw[i], pos, pos + 1, eq))
        });
      }
    });
    return out;
  };

  C.divZero = function (P, lang) {
    const out = [];
    const re = lang === 'python' ? /(?<![\/*])(\/\/?|%)\s*0(?![.\dxXbBoOjJeE])/ : /(?<![\/*])(\/|%)\s*0(?![.\dxXbBfFlLuU])/;
    P.ml.forEach(function (l, i) {
      const m = l.match(re);
      if (!m) return;
      const r = P.raw[i].trim();
      const good = {
        python: 'if divisor != 0:\n    result = total / divisor\nelse:\n    print("Cannot divide by zero")',
        javascript: 'if (divisor !== 0) {\n  result = total / divisor;\n} else {\n  console.log("Cannot divide by zero");\n}',
        java: 'if (divisor != 0) {\n    result = total / divisor;\n} else {\n    System.out.println("Cannot divide by zero");\n}',
        cpp: 'if (divisor != 0) {\n    result = total / divisor;\n} else {\n    cout << "Cannot divide by zero" << endl;\n}'
      }[lang];
      out.push({
        type: lang === 'javascript' ? 'logical' : 'runtime', line: i + 1, col: m.index + 1,
        title: 'Division by zero',
        message: {
          python: 'ZeroDivisionError: division by zero',
          javascript: 'No error — the result silently becomes Infinity or NaN',
          java: 'Exception in thread "main" java.lang.ArithmeticException: / by zero',
          cpp: 'Floating point exception (core dumped)'
        }[lang],
        what: 'This line divides (or takes the remainder) by the number `0`.',
        why: 'Dividing by zero has no mathematical answer. ' + {
          python: 'Python stops the program with a ZeroDivisionError.',
          javascript: 'JavaScript does not crash; it returns `Infinity` (or `NaN` for `0/0`), which quietly breaks later calculations.',
          java: 'For whole numbers (`int`), Java throws an ArithmeticException and the program stops.',
          cpp: 'In C++ this is undefined behavior — usually the program crashes.'
        }[lang],
        how: 'Make sure the divisor is not zero. If it comes from user input or a calculation, check it with an `if` before dividing.',
        example: { bad: r, good: good }
      });
    });
    return out;
  };

  /** `=<` / `=>` / `=!` typos for compiled C-style languages. */
  C.badOperators = function (P, lang) {
    const out = [];
    P.ml.forEach(function (l, i) {
      const re = lang === 'javascript' ? /=<|(?<![=!<>])=!(?=\s*[\w(])/g : /=<|(?<![=!<>-])=>|(?<![=!<>])=!(?=\s*[\w(])/g;
      const hits = [];
      let m;
      while ((m = re.exec(l))) hits.push({ i: m.index, op: m[0] });
      if (!hits.length) return;
      let s = P.raw[i];
      for (let k = hits.length - 1; k >= 0; k--) {
        const rep = hits[k].op === '=<' ? '<=' : hits[k].op === '=>' ? '>=' : '!=';
        s = E.replaceRange(s, hits[k].i, hits[k].i + 2, rep);
      }
      const op = hits[0].op;
      const right = op === '=<' ? '<=' : op === '=>' ? '>=' : '!=';
      out.push({
        type: op === '=!' ? 'logical' : E.kindFor(lang), line: i + 1, col: hits[0].i + 1,
        title: 'Operator written backwards: `' + op + '`',
        message: op === '=!' ? 'No error — but `x =! y` means "x = !y"' : lang === 'python' ? 'SyntaxError: invalid syntax' : lang === 'java' ? 'error: illegal start of expression' : lang === 'cpp' ? "error: expected primary-expression before '<' token" : "SyntaxError: Unexpected token '<'",
        what: 'You wrote `' + op + '`, but the operator is spelled `' + right + '`.',
        why: 'Comparison operators always put the `=` last: `<=`, `>=`, `!=`. ' + (op === '=!' ? 'Written as `=!` it becomes an assignment of the opposite value, which silently changes your variable.' : 'The reversed form is not a valid operator.'),
        how: 'Swap the two characters to `' + right + '`.',
        fix: E.fixReplace(i + 1, s)
      });
    });
    return out;
  };

  /**
   * Missing semicolons for Java/C++. Uses heuristics so multi-line statements,
   * declarations followed by `{` and array initialisers are not flagged.
   */
  C.missingSemis = function (P, lang, info) {
    const ml = P.ml, out = [];
    const d = E.depths(ml, '([', ')]');
    let stmtStart = 0;
    const nextCode = function (i) {
      for (let j = i + 1; j < ml.length; j++) if (ml[j].trim()) return ml[j].trim();
      return '';
    };
    for (let i = 0; i < ml.length; i++) {
      const t = ml[i].trim();
      if (d.start[i] === 0) stmtStart = i;
      if (!t) continue;
      if (lang === 'cpp' && /^#/.test(t)) continue;
      if (/^@/.test(t)) continue;
      if (d.end[i] > 0) continue;
      const head = ml[stmtStart].trim();
      const kind = info[stmtStart] ? info[stmtStart].kind : null;
      if (kind === 'init' || kind === 'enum') continue;
      if (/(\+\+|--)$/.test(t) === false && /[;{},(\[:?+\-*\/%=<>&|!.\\^~]$/.test(t)) continue;
      if (/^(\}\s*)?(else\b|if\b|for\b|while\b|do\b|switch\b|try\b|catch\b|finally\b|case\b|default\b|else\s+if\b)/.test(head) && !/^\}\s*while\b/.test(head)) continue;
      if (/^(\w+\s+)*(class|interface|enum|struct|namespace|union|record)\b/.test(head) || /^template\b/.test(head)) continue;
      if (/^(public|private|protected)\s*$/.test(t)) continue;
      const nx = nextCode(i);
      if (/^(\{|\.|\+|-(?!-)|\*|\/|&&|\|\||\?|:|<<|>>|\)|,|throws\b|->)/.test(nx)) continue;
      if (/\)\s*(const|override|noexcept|final)?\s*$/.test(t) && /^(public|private|protected|static|final|abstract|virtual|inline|void|int|double|float|char|bool|boolean|long|short|String|string|auto|unsigned|[A-Z]\w*)\b/.test(head) && /^\{/.test(nx)) continue;
      if (lang === 'java' && /^(package|import)\b/.test(t) === false && /\)\s*throws\s+[\w.,\s]+$/.test(t)) continue;
      const end = E.codeEnd(ml[i]);
      const nextTok = (nx.match(/^([A-Za-z_]\w*|\S)/) || ['end of input'])[0];
      out.push({
        type: 'compile', line: i + 1, col: end + 1,
        title: 'Missing semicolon `;`',
        message: lang === 'java' ? "error: ';' expected" : "error: expected ';' before '" + nextTok + "'",
        what: 'This statement does not end with a semicolon.',
        why: 'In ' + (lang === 'java' ? 'Java' : 'C++') + ', every statement must end with `;` — it works like a full stop at the end of a sentence. Without it, the compiler joins this line with the next one and gets confused.',
        how: 'Add `;` at the end of the line.',
        fix: E.fixReplace(i + 1, E.insertAtCodeEnd(P.raw[i], ml[i], ';'))
      });
    }
    return out;
  };

  /** Array/list literal sizes, then constant indexes that are out of range. */
  C.arrayBounds = function (P, lang) {
    const ml = P.ml, out = [], sizes = {};
    ml.forEach(function (l, i) {
      let m;
      if (lang === 'java' && (m = l.match(/\b([A-Za-z_]\w*)\s*=\s*new\s+\w+\s*\[\s*(\d+)\s*\]/))) sizes[m[1]] = { n: +m[2], line: i };
      if ((lang === 'java' || lang === 'cpp') && (m = l.match(/\b([A-Za-z_]\w*)\s*(?:\[\s*\d*\s*\])?\s*=\s*\{([^{}]*)\}/))) {
        const n = E.splitTop(m[2]).filter(function (x) { return x.trim(); }).length;
        if (!sizes[m[1]] || sizes[m[1]].line !== i) sizes[m[1]] = { n: n, line: i };
      }
      if (lang === 'cpp' && (m = l.match(/^\s*(?:const\s+)?[A-Za-z_][\w:<>]*\s+([A-Za-z_]\w*)\s*\[\s*(\d+)\s*\]\s*(?:;|=)/))) sizes[m[1]] = { n: +m[2], line: i };
      if (lang === 'javascript' && (m = l.match(/\b(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[([^\[\]]*)\]\s*;?\s*$/))) {
        sizes[m[1]] = { n: E.splitTop(m[2]).filter(function (x) { return x.trim(); }).length, line: i };
      }
    });
    Object.keys(sizes).forEach(function (name) {
      const s = sizes[name];
      if (lang === 'javascript' && new RegExp('\\b' + E.escRe(name) + '\\s*\\.\\s*(push|unshift|splice|concat)\\b|\\b' + E.escRe(name) + '\\s*=(?!=)').test(ml.filter(function (_, k) { return k !== s.line; }).join('\n'))) return;
      const re = new RegExp('(?<![\\w$.])' + E.escRe(name) + '\\s*\\[\\s*(-?\\d+)\\s*\\]', 'g');
      ml.forEach(function (l, i) {
        if (i === s.line) return;
        let m;
        while ((m = re.exec(l))) {
          const idx = +m[1];
          if (idx < s.n && idx >= 0) continue;
          const after = l.slice(m.index + m[0].length);
          if (lang === 'javascript' && /^\s*=(?!=)/.test(after)) continue;
          const bp = m.index + m[0].lastIndexOf(m[1]);
          const last = Math.max(0, s.n - 1);
          out.push({
            type: lang === 'javascript' ? 'logical' : 'runtime', line: i + 1, col: m.index + 1,
            title: 'Index ' + idx + ' is outside the array `' + name + '`',
            message: lang === 'java' ? 'Exception in thread "main" java.lang.ArrayIndexOutOfBoundsException: Index ' + idx + ' out of bounds for length ' + s.n
              : lang === 'cpp' ? 'Undefined behavior: array index ' + idx + ' is past the end of the array (size ' + s.n + ')'
              : name + '[' + idx + '] is undefined',
            what: '`' + name + '` has ' + s.n + ' element' + (s.n === 1 ? '' : 's') + ' (created on line ' + (s.line + 1) + '), but the code asks for index `' + idx + '`.',
            why: 'Indexes start at 0, so the valid positions are 0 to ' + last + '. ' +
              (lang === 'java' ? 'Asking for any other index makes Java throw an exception and stop.'
                : lang === 'cpp' ? 'C++ does not check this for you: it reads whatever memory comes next, giving garbage values or a crash.'
                : 'JavaScript gives back `undefined` instead of a value, which leads to `NaN` or "cannot read properties of undefined" errors later.'),
            how: 'Use an index between 0 and ' + last + '. The last element is at index ' + last + (lang === 'java' ? ' (`' + name + '.length - 1`).' : lang === 'javascript' ? ' (`' + name + '.length - 1`).' : '.'),
            fix: E.fixReplace(i + 1, E.replaceRange(P.raw[i], bp, bp + m[1].length, String(last)))
          });
        }
      });
    });
    return out;
  };

  /** int / int stored in a double/float. */
  C.intDivision = function (P, lang, intVars) {
    const out = [];
    const isInt = function (x) {
      x = x.trim();
      return /^\d+$/.test(x) || intVars.has(x) || /\.(length|size\(\)|length\(\))$/.test(x);
    };
    P.ml.forEach(function (l, i) {
      const m = l.match(/\b(double|float)\s+([A-Za-z_]\w*)\s*=\s*([A-Za-z_][\w.]*(?:\(\))?|\d+)\s*\/\s*([A-Za-z_][\w.]*(?:\(\))?|\d+)\s*;/);
      if (!m || !isInt(m[3]) || !isInt(m[4])) return;
      const pos = l.indexOf(m[3], l.indexOf('=', m.index));
      const cast = lang === 'cpp' ? 'static_cast<' + m[1] + '>(' + m[3] + ')' : '(' + m[1] + ') ' + m[3];
      out.push({
        type: 'logical', line: i + 1, col: pos + 1,
        title: 'Integer division loses the decimal part',
        message: 'No error — but the result is rounded down',
        what: '`' + m[3] + ' / ' + m[4] + '` divides two whole numbers (integers), then stores the answer in the ' + m[1] + ' `' + m[2] + '`.',
        why: 'When both sides of `/` are integers, ' + (lang === 'java' ? 'Java' : 'C++') + ' does integer division and throws away the decimals (7 / 2 gives 3, not 3.5). Storing that in a ' + m[1] + ' afterwards is too late — the decimals are already gone.',
        how: 'Convert one side to ' + m[1] + ' before dividing, for example `' + cast + ' / ' + m[4] + '`.',
        fix: E.fixReplace(i + 1, E.replaceRange(P.raw[i], pos, pos + m[3].length, cast))
      });
    });
    return out;
  };

  const DEFAULTS = {
    int: '0', long: '0', short: '0', byte: '0', size_t: '0', unsigned: '0',
    double: '0.0', float: '0.0f', boolean: 'false', bool: 'false', char: "' '", String: '""', string: '""'
  };
  C.defaultFor = function (type, lang) {
    return DEFAULTS[type] || (lang === 'java' ? 'null' : '{}');
  };

  /** Non-void methods/functions where the end of the body can be reached without `return`. */
  C.missingReturn = function (P, lang) {
    const ml = P.ml, out = [], masked = P.masked;
    const lineStart = [0];
    for (let k = 0; k < masked.length; k++) if (masked[k] === '\n') lineStart.push(k + 1);
    const header = /^\s*(?:(?:public|private|protected|static|final|abstract|synchronized|inline|virtual|constexpr|friend)\s+)*([A-Za-z_][\w:<>,\[\]]*(?:\s*[*&])?)\s+[*&]?([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(?:const\s*)?(?:throws\s+[\w.,\s]+)?\s*(\{)?\s*$/;
    const notTypes = /^(return|new|else|if|while|for|switch|case|throw|delete|do|void|goto|using|typedef|class|struct|public|private|protected|static|final|abstract|synchronized|inline|virtual|constexpr|friend|explicit)$/;
    for (let i = 0; i < ml.length; i++) {
      const m = ml[i].match(header);
      if (!m) continue;
      const type = m[1].replace(/\s+/g, '');
      if (notTypes.test(type) || notTypes.test(m[2]) || /^(if|while|for|switch|catch)$/.test(m[2])) continue;
      if (lang === 'cpp' && m[2] === 'main') continue;
      if (/\babstract\b/.test(ml[i])) continue;
      let openIdx = -1;
      if (m[4]) openIdx = lineStart[i] + ml[i].lastIndexOf('{');
      else {
        let j = i + 1;
        while (j < ml.length && !ml[j].trim()) j++;
        if (j < ml.length && /^\s*\{/.test(ml[j])) openIdx = lineStart[j] + ml[j].indexOf('{');
      }
      if (openIdx < 0) continue;
      const closeIdx = E.matchClose(masked, openIdx);
      if (closeIdx < 0) continue;
      const body = masked.slice(openIdx + 1, closeIdx);
      let closeLine = 0;
      while (closeLine + 1 < lineStart.length && lineStart[closeLine + 1] <= closeIdx) closeLine++;
      // Walk the top-level statements of the body.
      let depth = 0, lastKind = null, chainElse = false;
      body.split('\n').forEach(function (bl) {
        let t = bl.trim();
        if (!t) return;
        let k = 0;
        while (t[k] === '}') { depth--; k++; }
        const rest = t.slice(k).trim();
        if (depth === 0 && rest) {
          if (k > 0 && /^else\b/.test(rest)) { if (!/^else\s+if\b/.test(rest)) chainElse = true; }
          else if (k === 0) {
            lastKind = /^return\b/.test(rest) ? 'return' : /^throw\b/.test(rest) ? 'throw'
              : /^if\b/.test(rest) ? 'if' : /^(while\s*\(\s*true\s*\)|for\s*\(\s*;\s*;\s*\))/.test(rest) ? 'forever'
              : /^(switch|try)\b/.test(rest) ? 'other-ok' : /^else\b/.test(rest) ? lastKind : 'stmt';
            if (/^if\b/.test(rest)) chainElse = false;
            if (/^else\b/.test(rest) && !/^else\s+if\b/.test(rest)) chainElse = true;
          }
        }
        for (; k < t.length; k++) { if (t[k] === '{') depth++; else if (t[k] === '}') depth--; }
      });
      const ok = lastKind === 'return' || lastKind === 'throw' || lastKind === 'forever' || lastKind === 'other-ok' || (lastKind === 'if' && chainElse);
      if (ok) continue;
      const hasAny = /\breturn\b/.test(body);
      const closeRaw = P.raw[closeLine];
      const def = C.defaultFor(type.replace(/[*&]/g, '').replace(/^std::/, ''), lang);
      const fix = /^\s*\}\s*$/.test(closeRaw)
        ? E.fixInsert(closeLine + 1, E.indentOf(closeRaw) + '    return ' + def + ';  // TODO: return the real result')
        : null;
      out.push({
        type: lang === 'java' ? 'compile' : 'warning', line: closeLine + 1, col: 1,
        title: 'Function `' + m[2] + '` can finish without returning a value',
        message: lang === 'java' ? 'error: missing return statement' : "warning: control reaches end of non-void function [-Wreturn-type]",
        what: '`' + m[2] + '` promises to return a `' + type + '`, but ' + (hasAny ? 'some paths through it (for example when no `if` matches) reach the closing `}` without a `return`.' : 'it never uses `return`.'),
        why: lang === 'java'
          ? 'Java checks that every possible path through a non-void method ends with `return`. If one path can skip it, the compiler refuses to build your program.'
          : 'C++ compiles this, but if the end of the function is reached the "returned" value is garbage (undefined behavior), which causes confusing bugs.',
        how: 'Make sure every path returns a value — usually by adding a final `return` (or an `else` branch) before the closing `}`.',
        fix: fix,
        example: fix ? null : { bad: '}', good: '    return ' + def + ';\n}' }
      });
    }
    return out;
  };

  /** Local variables declared without a value and read before being assigned. */
  C.uninitialized = function (P, lang, info) {
    const ml = P.ml, out = [];
    ml.forEach(function (l, i) {
      const m = l.match(/^\s*(?:const\s+)?(int|long|double|float|char|bool|boolean|short|String)\s+([A-Za-z_]\w*)\s*;/);
      if (!m) return;
      const inf = info[i];
      if (!inf || inf.kind === 'class' || inf.kind === 'init' || inf.depth === 0) return;
      if (lang === 'java' && inf.depth < 2) return;
      const name = m[2];
      const re = new RegExp('(?<![\\w$.])' + E.escRe(name) + '(?![\\w$])', 'g');
      for (let j = i + 1; j < ml.length; j++) {
        if (info[j] && info[j].depth < inf.depth) return;
        re.lastIndex = 0;
        const mm = re.exec(ml[j]);
        if (!mm) continue;
        const before = ml[j].slice(0, mm.index), after = ml[j].slice(mm.index + name.length);
        if (/^\s*=(?!=)/.test(after)) return;
        if (lang === 'cpp' && (/>>\s*$/.test(before) || /&\s*$/.test(before) || /getline\s*\([^,]*,\s*$/.test(before))) return;
        const def = C.defaultFor(m[1], lang);
        out.push({
          type: lang === 'java' ? 'compile' : 'logical', line: j + 1, col: mm.index + 1,
          title: 'Variable `' + name + '` is used before it has a value',
          message: lang === 'java' ? 'error: variable ' + name + ' might not have been initialized' : "warning: '" + name + "' is used uninitialized [-Wuninitialized]",
          what: '`' + name + '` is declared on line ' + (i + 1) + ' without a starting value, and this line reads it before anything is stored in it.',
          why: lang === 'java'
            ? 'Java does not give local variables an automatic starting value, and refuses to compile code that might read an empty variable.'
            : 'C++ does not set local variables to 0 for you. Until you assign something, the variable holds leftover "garbage" memory, so calculations like `' + name + ' += ...` give random results.',
          how: 'Give `' + name + '` a starting value when you declare it, for example `' + m[1] + ' ' + name + ' = ' + def + ';`.',
          fix: E.fixReplace(i + 1, P.raw[i].replace(new RegExp('\\b' + E.escRe(name) + '\\s*;'), name + ' = ' + def + ';'))
        });
        return;
      }
    });
    return out;
  };

  /**
   * Identifiers that are not declared anywhere but are one typo away from a
   * declared/known name. Only near-misses are reported to avoid false alarms.
   */
  C.unknownIdents = function (P, cfg) {
    const issues = [], counts = {};
    const pool = Array.from(new Set([].concat(Array.from(cfg.declared), Array.from(cfg.known), Array.from(cfg.keywords))));
    P.ml.forEach(function (l, i) {
      if (cfg.skipLine && cfg.skipLine(l, i)) return;
      const re = /(?<![\w$.#@])([A-Za-z_$][\w$]*)/g;
      let m;
      while ((m = re.exec(l))) {
        const name = m[1], idx = m.index;
        if (/^\d/.test(name)) continue;
        if (cfg.keywords.has(name) || cfg.known.has(name) || cfg.declared.has(name)) continue;
        const before = l.slice(0, idx), after = l.slice(idx + name.length);
        if (/(->|\?\.)\s*$/.test(before)) continue;
        let usePool = pool, isStd = false;
        if (/::\s*$/.test(before)) {
          if (!cfg.std || !/\bstd\s*::\s*$/.test(before) || cfg.std.has(name)) continue;
          usePool = Array.from(cfg.std);
          isStd = true;
        }
        if (cfg.skipToken && cfg.skipToken(name, before, after, i)) continue;
        const sug = (cfg.special && Object.prototype.hasOwnProperty.call(cfg.special, name) && cfg.special[name]) || E.closest(name, usePool, E.maxDist(name.length));
        if (!sug) continue;
        counts[name] = (counts[name] || 0) + 1;
        if (counts[name] > 3) continue;
        issues.push(cfg.make(i, idx, name, sug, isStd));
      }
    });
    return issues;
  };

  /** Declared names in C-style code (variables, params, functions, classes). */
  C.declaredNames = function (P, lang) {
    const set = new Set();
    const text = P.masked;
    const add = function (n) { if (n && /^[A-Za-z_$][\w$]*$/.test(n)) set.add(n); };
    const addList = function (s) {
      E.splitTop(s).forEach(function (p) {
        p = p.replace(/=.*$/s, '').replace(/\.\.\./g, '').replace(/[{}\[\]()]/g, ' ').trim();
        if (!p) return;
        p.split(/[\s,:]+/).forEach(function (w, k, arr) {
          if (lang === 'javascript') add(w);
          else if (k === arr.length - 1) add(w.replace(/[*&]/g, ''));
        });
      });
    };
    let m;
    if (lang === 'javascript') {
      const r1 = /\b(?:let|const|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/g;
      while ((m = r1.exec(text))) add(m[1]);
      const r2 = /\b(?:let|const|var)\s*([{\[][^=]*?[}\]])\s*=/g;
      while ((m = r2.exec(text))) m[1].replace(/[{}\[\]]/g, ' ').split(',').forEach(function (p) { const a = p.split(':'); add((a[1] || a[0]).replace(/=.*/, '').replace(/\.\.\./, '').trim()); });
      const r3 = /\bfunction\b\s*\*?\s*[\w$]*\s*\(([^()]*)\)/g;
      while ((m = r3.exec(text))) addList(m[1]);
      const r4 = /\(([^()]*)\)\s*=>/g;
      while ((m = r4.exec(text))) addList(m[1]);
      const r5 = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*=>/g;
      while ((m = r5.exec(text))) add(m[1]);
      const r6 = /^\s*(?:async\s+|static\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{/gm;
      while ((m = r6.exec(text))) { add(m[1]); addList(m[2]); }
      const r7 = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g;
      while ((m = r7.exec(text))) add(m[1]);
      const r8 = /\bimport\s+(.+?)\s+from\b/g;
      while ((m = r8.exec(text))) m[1].replace(/[{}*]/g, ' ').split(/[\s,]+/).forEach(function (w) { if (w !== 'as') add(w); });
      const r9 = /^\s*([A-Za-z_$][\w$]*)\s*=(?!=)/gm;
      while ((m = r9.exec(text))) add(m[1]);
      const r10 = /\b([A-Za-z_$][\w$]*)\s*:/g;
      while ((m = r10.exec(text))) add(m[1]);
    } else {
      const decl = /(?:^|[^\w.])(?!(?:return|new|else|case|throw|delete|goto|typedef|using|namespace|throws|import|package|extends|implements|instanceof)\b)([A-Za-z_][\w:]*(?:\s*<[^<>;()]*(?:<[^<>;()]*>[^<>;()]*)*>)?(?:\s*\[\s*\])*)\s*[*&]*\s+[*&]?\s*([A-Za-z_]\w*)\s*(?=[=;,)\[(:{])/g;
      while ((m = decl.exec(text))) { add(m[2]); decl.lastIndex = m.index + m[0].length - m[2].length; }
      const multi = /^\s*(?:(?:const|static|final|unsigned|signed|long)\s+)*(?:int|long|double|float|char|bool|boolean|short|byte|String|string|auto|var|size_t)\b(?:\s*\[\s*\])*\s+([^;]+);/gm;
      while ((m = multi.exec(text))) E.splitTop(m[1]).forEach(function (p) { const mm = p.match(/^\s*[*&]?\s*([A-Za-z_]\w*)/); if (mm) add(mm[1]); });
      const cls = /\b(?:class|struct|enum|interface|record|namespace)\s+([A-Za-z_]\w*)/g;
      while ((m = cls.exec(text))) add(m[1]);
      const imp = /^\s*import\s+(?:static\s+)?[\w.]*?\.?(\w+)\s*;/gm;
      while ((m = imp.exec(text))) add(m[1]);
      const lam = /\(([\w\s,]*)\)\s*->|(?:^|[^\w])(\w+)\s*->/g;
      while ((m = lam.exec(text))) { if (m[1]) m[1].split(',').forEach(function (w) { add(w.trim().split(/\s+/).pop()); }); if (m[2]) add(m[2]); }
      const en = /\benum\s+\w+\s*\{([^}]*)\}/g;
      while ((m = en.exec(text))) m[1].split(/[,;]/).forEach(function (w) { add(w.trim().split(/[\s(]/)[0]); });
      const def = /^\s*#\s*define\s+(\w+)/gm;
      while ((m = def.exec(text))) add(m[1]);
      const lbl = /^\s*([A-Za-z_]\w*)\s*:(?!:)/gm;
      while ((m = lbl.exec(text))) add(m[1]);
    }
    return set;
  };
})(typeof window !== 'undefined' ? window : globalThis);
