/* Error Explanation Assistant — Program page: editor, real execution, output and explanations. */
(function () {
  'use strict';

  const E = window.EEA;
  const RT = window.EEARuntime;
  const XP = window.EEAExplain;
  const EXAMPLES = window.EEA_EXAMPLES || {};
  const icon = window.ESIcon;
  const store = window.ESStore;

  const LANGS = [
    { id: 'python', label: 'Python', color: '#3776ab', file: 'main.py', indent: '    ', stdin: true },
    { id: 'java', label: 'Java', color: '#f89820', file: 'Main.java', indent: '    ', stdin: true },
    { id: 'cpp', label: 'C++', color: '#659ad2', file: 'main.cpp', indent: '    ', stdin: true },
    { id: 'javascript', label: 'JavaScript', color: '#e8c916', file: 'main.js', indent: '  ', stdin: true },
    { id: 'html', label: 'HTML', color: '#e34f26', file: 'index.html', indent: '  ', preview: true },
    { id: 'css', label: 'CSS', color: '#7b4dd6', file: 'style.css', indent: '  ', preview: true }
  ];
  const byId = {};
  LANGS.forEach((l) => { byId[l.id] = l; });

  const $ = (s) => document.querySelector(s);
  const els = {
    pills: $('#langPills'), code: $('#code'), gutter: $('#gutterInner'), lineBg: $('#lineBgInner'), status: $('#editorStatus'),
    run: $('#runBtn'), example: $('#exampleBtn'), exampleMenu: $('#exampleMenu'), clear: $('#clearBtn'), upload: $('#uploadBtn'),
    file: $('#fileInput'), fileChip: $('#fileChip'), body: $('#resultsBody'), resultsPanel: $('#results'),
    stdinBox: $('#stdinBox'), stdin: $('#stdin'), tplBox: $('#tplBox'), tpl: $('#tplHtml'), resultsTitle: $('#resultsTitleText')
  };

  let lang = 'python';
  let marks = {};
  let running = false;
  let escapedTab = false;
  let lastRun = null;     // { code, lang }
  let previewToken = '';

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rich = (s) => esc(s || '').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  function toast(msg, kind) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.innerHTML = icon(kind || 'check') + '<span>' + esc(msg) + '</span>';
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1900);
  }
  function copy(text) {
    const done = () => toast('Copied to clipboard');
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed', 'warning'); }
      ta.remove();
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  /* ------------------------------------------------------------------ *
   * Syntax highlighting for snippets in the results
   * ------------------------------------------------------------------ */
  const KW = {
    python: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self print len range input int str float list dict',
    javascript: 'break case catch class const continue default delete do else export extends finally for function if import in instanceof let new return super switch this throw try typeof var void while yield async await of null true false undefined console document',
    java: 'abstract boolean break byte case catch char class continue default do double else enum extends final finally float for if implements import instanceof int interface long new package private protected public return short static super switch this throw throws try void while true false null String System',
    cpp: 'auto bool break case catch char class const continue default delete do double else enum false float for if include int long namespace new nullptr private protected public return short signed sizeof static struct switch template this throw true try typedef unsigned using virtual void while std cout cin endl string vector'
  };
  const KW_SETS = {};
  Object.keys(KW).forEach((k) => { KW_SETS[k] = new Set(KW[k].split(' ')); });

  function highlight(line, l) {
    if (l === 'html') {
      return esc(line)
        .replace(/(&lt;!--.*?--&gt;)/g, '<span class="tk-c">$1</span>')
        .replace(/(&lt;\/?)([a-zA-Z][\w-]*)/g, '$1<span class="tk-t">$2</span>')
        .replace(/\s([a-zA-Z-:]+)(=)/g, ' <span class="tk-a">$1</span>$2')
        .replace(/(&quot;[^&]*?&quot;)/g, '<span class="tk-s">$1</span>');
    }
    if (l === 'css') {
      const e = esc(line);
      if (/^\s*\/\*/.test(line)) return '<span class="tk-c">' + e + '</span>';
      return e.replace(/^(\s*)([a-zA-Z-]+)(\s*:)(?!\S*\s*\{)/, '$1<span class="tk-a">$2</span>$3')
        .replace(/(#[0-9a-zA-Z]{3,8}\b|-?\d*\.?\d+(px|em|rem|%|vh|vw|s|ms|deg)?\b)/g, '<span class="tk-n">$1</span>')
        .replace(/^(\s*)([^{:;]+)(\s*\{)/, '$1<span class="tk-t">$2</span>$3');
    }
    const set = KW_SETS[l] || KW_SETS.javascript;
    const comment = l === 'python' ? '#' : '//';
    let out = '', i = 0;
    while (i < line.length) {
      const rest = line.slice(i);
      let m;
      if (rest.startsWith(comment) || (l !== 'python' && rest.startsWith('/*'))) { out += '<span class="tk-c">' + esc(rest) + '</span>'; break; }
      if (l === 'cpp' && /^#\s*\w+/.test(rest) && !line.slice(0, i).trim()) { m = rest.match(/^#\s*\w+/); out += '<span class="tk-k">' + esc(m[0]) + '</span>'; i += m[0].length; continue; }
      if ((m = rest.match(/^(["'`])(?:\\.|(?!\1).)*\1?/))) { out += '<span class="tk-s">' + esc(m[0]) + '</span>'; i += m[0].length; continue; }
      if ((m = rest.match(/^\d+(\.\d+)?[fFlL]?/)) && !/[\w$]/.test(line[i - 1] || '')) { out += '<span class="tk-n">' + m[0] + '</span>'; i += m[0].length; continue; }
      if ((m = rest.match(/^[A-Za-z_$][\w$]*/))) {
        const w = m[0];
        out += set.has(w) ? '<span class="tk-k">' + w + '</span>' : /^\s*\(/.test(rest.slice(w.length)) ? '<span class="tk-f">' + w + '</span>' : w;
        i += w.length; continue;
      }
      out += esc(line[i]); i++;
    }
    return out;
  }
  function codeLines(rows, l) {
    return '<pre class="code-lines"><code>' + rows.map((r) => '<div class="cl ' + (r.k || '') + '"><span class="n">' + (r.n == null ? '' : r.n) +
      '</span><span class="s">' + (r.k === 'del' ? '−' : r.k === 'add' ? '+' : '') + '</span><span class="t">' + (highlight(r.t, l || lang) || ' ') + '</span></div>').join('') + '</code></pre>';
  }

  /* ------------------------------------------------------------------ *
   * Language selection
   * ------------------------------------------------------------------ */
  function renderPills() {
    els.pills.innerHTML = LANGS.map((l) => '<button type="button" class="lang-pill" role="radio" aria-checked="' + (l.id === lang) + '" tabindex="' + (l.id === lang ? 0 : -1) +
      '" data-lang="' + l.id + '"><span class="lang-dot" style="background:' + l.color + '"></span>' + l.label + '</button>').join('');
  }
  function setLang(id, opts) {
    if (!byId[id]) return;
    const prev = lang;
    if (prev !== id) store.set('eea-code-' + prev, els.code.value);
    lang = id;
    store.set('eea-lang', id);
    renderPills();
    els.code.setAttribute('aria-label', byId[id].label + ' code editor');
    els.code.placeholder = placeholderFor(id);
    els.fileChip.textContent = byId[id].file;
    els.stdinBox.hidden = !byId[id].stdin;
    els.tplBox.hidden = id !== 'css';
    els.run.innerHTML = icon('play') + (byId[id].preview ? 'Run / Preview' : 'Run Program');
    els.resultsTitle.textContent = byId[id].preview ? 'Output & Preview' : 'Output';
    if (!(opts && opts.keepCode) && prev !== id) {
      const saved = store.get('eea-code-' + id);
      setCode(saved != null && saved.trim() ? saved : (EXAMPLES[id] ? EXAMPLES[id].ok.code : ''));
      els.stdin.value = store.get('eea-stdin-' + id) || (EXAMPLES[id] && EXAMPLES[id].ok.stdin) || '';
    }
    RT.preload(id);
    if (!(opts && opts.silent)) renderIdle();
  }
  function placeholderFor(id) {
    return {
      python: '# Write your Python program here\nprint("Hello World")',
      java: '// Write your Java program here\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello World");\n    }\n}',
      cpp: '// Write your C++ program here\n#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello World";\n    return 0;\n}',
      javascript: '// Write your JavaScript program here\nconsole.log("Hello World");',
      html: '<!-- Write your HTML here -->\n<h1>Hello World</h1>',
      css: '/* Write your CSS here — it is previewed with the HTML below */\nbody {\n  font-family: Arial;\n}'
    }[id];
  }
  els.pills.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (b) setLang(b.getAttribute('data-lang'));
  });
  els.pills.addEventListener('keydown', (e) => {
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].indexOf(e.key) < 0) return;
    e.preventDefault();
    const idx = LANGS.findIndex((l) => l.id === lang);
    const next = LANGS[(idx + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : LANGS.length - 1)) % LANGS.length];
    setLang(next.id);
    els.pills.querySelector('[data-lang="' + next.id + '"]').focus();
  });

  /* ------------------------------------------------------------------ *
   * Editor
   * ------------------------------------------------------------------ */
  const lineCount = () => els.code.value.split('\n').length;
  function renderGutter() {
    const n = lineCount();
    let g = '';
    for (let i = 1; i <= n; i++) g += '<div class="gutter-line' + (marks[i] ? ' mark-' + marks[i] : '') + '">' + i + '</div>';
    els.gutter.innerHTML = g;
    els.lineBg.innerHTML = Object.keys(marks).map((ln) => '<div class="line-mark mark-' + marks[ln] + '" data-line="' + ln + '" style="top:calc(var(--pad) + ' + (ln - 1) + ' * var(--line))"></div>').join('');
    syncScroll();
  }
  function setMarks(m) { marks = m || {}; renderGutter(); }
  function syncScroll() {
    els.gutter.style.transform = 'translateY(' + (-els.code.scrollTop) + 'px)';
    els.lineBg.style.transform = 'translate(' + (-els.code.scrollLeft) + 'px,' + (-els.code.scrollTop) + 'px)';
  }
  function updateStatus() {
    const v = els.code.value, pos = els.code.selectionStart;
    const before = v.slice(0, pos);
    els.status.innerHTML = '<span>Ln ' + before.split('\n').length + ', Col ' + (pos - before.lastIndexOf('\n')) + '</span><span>' + plural(lineCount(), 'line') + '</span>';
  }
  function insertText(text) {
    els.code.focus();
    if (!document.execCommand || !document.execCommand('insertText', false, text)) {
      els.code.setRangeText(text, els.code.selectionStart, els.code.selectionEnd, 'end');
      els.code.dispatchEvent(new Event('input'));
    }
  }
  function setCode(text) {
    els.code.value = text;
    els.code.scrollTop = 0;
    setMarks({});
    updateStatus();
    store.set('eea-code-' + lang, text);
  }
  els.code.addEventListener('scroll', syncScroll);
  els.code.addEventListener('input', () => {
    if (Object.keys(marks).length) setMarks({}); else renderGutter();
    updateStatus();
    store.set('eea-code-' + lang, els.code.value);
    const stale = els.body.querySelector('.result-head');
    if (stale && !els.body.querySelector('.stale-note')) stale.insertAdjacentHTML('afterend', '<p class="stale-note">' + icon('info') + 'The code changed — press Run again to see the new result.</p>');
  });
  els.stdin.addEventListener('input', () => store.set('eea-stdin-' + lang, els.stdin.value));
  ['click', 'keyup', 'select'].forEach((ev) => els.code.addEventListener(ev, updateStatus));

  els.code.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runProgram(); return; }
    if (e.key === 'Escape') { escapedTab = true; return; }
    if (e.key === 'Tab' && !escapedTab && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const unit = byId[lang].indent;
      const v = els.code.value, s = els.code.selectionStart, en = els.code.selectionEnd;
      if (s !== en && v.slice(s, en).indexOf('\n') >= 0) {
        const ls = v.lastIndexOf('\n', s - 1) + 1;
        const block = v.slice(ls, en);
        const changed = e.shiftKey
          ? block.split('\n').map((l) => l.replace(new RegExp('^( {1,' + unit.length + '}|\\t)'), '')).join('\n')
          : block.split('\n').map((l) => unit + l).join('\n');
        els.code.setSelectionRange(ls, en);
        insertText(changed);
        els.code.setSelectionRange(ls, ls + changed.length);
      } else if (e.shiftKey) {
        const ls = v.lastIndexOf('\n', s - 1) + 1;
        const m = v.slice(ls).match(new RegExp('^( {1,' + unit.length + '}|\\t)'));
        if (m) { els.code.setSelectionRange(ls, ls + m[0].length); insertText(''); }
      } else insertText(unit);
      return;
    }
    escapedTab = false;
    if (e.key === 'Enter' && !e.shiftKey) {
      const v = els.code.value, s = els.code.selectionStart;
      const cur = v.slice(v.lastIndexOf('\n', s - 1) + 1, s);
      let ind = (cur.match(/^[ \t]*/) || [''])[0];
      if ((/[:{[(]\s*$/.test(cur) && lang !== 'html' && lang !== 'css') || /\{\s*$/.test(cur)) ind += byId[lang].indent;
      else if (lang === 'html' && /<(?!\/)(?!(br|img|input|meta|link|hr)\b)[a-zA-Z][^>]*>\s*$/.test(cur) && !/<\/[^>]+>\s*$/.test(cur)) ind += byId[lang].indent;
      e.preventDefault();
      insertText('\n' + ind);
    }
  });

  function jumpToLine(n) {
    const lines = els.code.value.split('\n');
    n = Math.max(1, Math.min(n, lines.length));
    let start = 0;
    for (let i = 0; i < n - 1; i++) start += lines[i].length + 1;
    const lh = parseFloat(getComputedStyle(els.code).lineHeight) || 22;
    els.code.focus({ preventScroll: true });
    els.code.setSelectionRange(start, start + lines[n - 1].length);
    els.code.scrollTop = Math.max(0, (n - 1) * lh - els.code.clientHeight / 3);
    syncScroll();
    updateStatus();
    const editor = document.querySelector('.editor');
    const r = editor.getBoundingClientRect();
    if (r.top < 70 || r.bottom > window.innerHeight) editor.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const mark = els.lineBg.querySelector('[data-line="' + n + '"]');
    if (mark) { mark.classList.remove('flash'); void mark.offsetWidth; mark.classList.add('flash'); }
  }

  /* ------------------------------------------------------------------ *
   * Toolbar
   * ------------------------------------------------------------------ */
  function closeMenu() { els.exampleMenu.hidden = true; els.example.setAttribute('aria-expanded', 'false'); }
  els.example.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = els.exampleMenu.hidden;
    els.exampleMenu.hidden = !open;
    els.example.setAttribute('aria-expanded', String(open));
    if (open) els.exampleMenu.querySelector('button').focus();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.example-wrap')) closeMenu(); });
  els.exampleMenu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); els.example.focus(); } });
  els.exampleMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-example]');
    if (!b) return;
    const ex = EXAMPLES[lang] && EXAMPLES[lang][b.getAttribute('data-example')];
    closeMenu();
    if (!ex) return;
    setCode(ex.code);
    els.stdin.value = ex.stdin || '';
    store.set('eea-stdin-' + lang, els.stdin.value);
    if (lang === 'css') els.tpl.value = window.EEA_CSS_TEMPLATE;
    renderIdle();
    toast(b.getAttribute('data-example') === 'ok' ? 'Loaded a working ' + byId[lang].label + ' example' : 'Loaded a ' + byId[lang].label + ' example with an error', 'file');
    els.code.focus();
  });
  els.clear.addEventListener('click', () => { setCode(''); renderIdle(); els.code.focus(); });
  els.upload.addEventListener('click', () => els.file.click());
  els.file.addEventListener('change', () => {
    const f = els.file.files && els.file.files[0];
    if (!f) return;
    if (f.size > 500 * 1024) { toast('File is too large (max 500 KB)', 'warning'); return; }
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const match = Object.keys(E.LANGS).find((k) => E.LANGS[k].ext.indexOf(ext) >= 0);
    const reader = new FileReader();
    reader.onload = () => {
      if (match && match !== lang) setLang(match, { keepCode: true, silent: true });
      setCode(String(reader.result || ''));
      els.fileChip.textContent = f.name;
      renderIdle();
      toast('Opened ' + f.name, 'file');
    };
    reader.readAsText(f);
    els.file.value = '';
  });

  /* ------------------------------------------------------------------ *
   * Result rendering
   * ------------------------------------------------------------------ */
  function renderIdle() {
    setMarks({});
    const pv = byId[lang].preview;
    els.body.innerHTML = '<div class="empty-state">' +
      '<div class="empty-art">' + icon(pv ? 'eye' : 'terminal') + '</div>' +
      '<h3>' + (pv ? 'Your page will be rendered here' : 'Your program output will appear here') + '</h3>' +
      '<p>' + (pv ? 'Press <strong>Run / Preview</strong> to see the result of your ' + byId[lang].label + '.' : 'Press <strong>Run Program</strong>. If it works, you will see the real output. If it fails, you will get a step-by-step explanation of the error.') + '</p>' +
      '<div class="state-legend">' +
      '<span><i class="dot ok"></i>Output</span><span><i class="dot err"></i>Error explanation</span><span><i class="dot warn"></i>Unavailable</span>' +
      '</div></div>';
  }
  function renderRunning(text) {
    els.body.innerHTML = '<div class="running"><span class="spinner big"></span><div><strong>' + esc(text) + '</strong>' +
      '<p>' + (lang === 'java' ? 'Java runs a full compiler in your browser — the very first run takes longer.' : lang === 'cpp' ? 'Your program is compiled on the server in an isolated sandbox.' : 'Your code runs in an isolated sandbox.') + '</p></div></div>';
  }
  function head(kind, title, meta) {
    const ic = { ok: 'ok', err: 'error', warn: 'warning' }[kind];
    return '<div class="result-head is-' + kind + '"><span class="result-icon">' + icon(ic) + '</span><div><h3>' + esc(title) + '</h3>' +
      (meta ? '<p>' + meta + '</p>' : '') + '</div></div>';
  }
  function meta(r) {
    const parts = [esc(byId[lang].label)];
    if (r && r.timeMs != null) parts.push(r.timeMs < 1000 ? r.timeMs + ' ms' : (r.timeMs / 1000).toFixed(1) + ' s');
    return parts.join(' · ');
  }
  function terminal(title, text, opts) {
    opts = opts || {};
    return '<section class="term' + (opts.err ? ' term-err' : '') + '"><div class="term-head"><span class="term-dots"><i></i><i></i><i></i></span>' + esc(title) +
      (text ? '<button type="button" class="btn btn-ghost btn-sm" data-copy="' + esc(text) + '">' + icon('copy') + 'Copy</button>' : '') + '</div>' +
      '<pre class="term-body">' + (opts.html || esc(text)) + '</pre></section>';
  }

  function staticCard(it, idx, lines, open) {
    const id = 'st-' + idx;
    const fix = it.fix && it.fix.lines.length ? (function () {
      const rows = [];
      const f = it.fix;
      if (f.insert) { f.lines.forEach((t) => rows.push({ k: 'add', t })); }
      else {
        for (let i = f.line; i <= (f.endLine || f.line); i++) rows.push({ k: 'del', n: i, t: lines[i - 1] || '' });
        f.lines.forEach((t) => rows.push({ k: 'add', t }));
      }
      return '<div class="codeblock"><div class="codeblock-head">' + icon('wand') + 'Suggested fix</div>' + codeLines(rows) + '</div>';
    })() : it.example ? '<div class="codeblock"><div class="codeblock-head">' + icon('check') + 'Example</div>' + codeLines(it.example.good.split('\n').map((t) => ({ k: 'add', t }))) + '</div>' : '';
    return '<article class="issue sev-' + it.severity + (open ? ' is-open' : '') + '">' +
      '<button type="button" class="issue-head" aria-expanded="' + open + '" aria-controls="' + id + '">' +
      '<span class="sev-icon">' + icon(it.severity === 'error' ? 'error' : it.severity === 'warning' ? 'warning' : 'tip') + '</span>' +
      '<span class="issue-main"><span class="issue-meta"><span class="type-badge">' + esc(it.typeLabel) + '</span><span class="line-badge">· Line ' + it.line + '</span></span>' +
      '<span class="issue-title">' + rich(it.title) + '</span></span><span class="chev">' + icon('chevron') + '</span></button>' +
      '<div class="issue-body" id="' + id + '">' +
      (it.message ? '<pre class="compiler-msg">' + icon('terminal') + '<span>' + esc(it.message) + '</span></pre>' : '') +
      '<div class="explain">' +
      exRow('what', 'What happened', rich(it.what)) + exRow('where', 'Where', '<button type="button" class="where-line-btn" data-jump="' + it.line + '">Line ' + it.line + '</button>' + (it.col ? ', column ' + it.col : '')) +
      exRow('why', 'Why it happened', rich(it.why)) + exRow('how', 'How to fix it', rich(it.how)) +
      '</div>' + fix + '</div></article>';
  }
  function exRow(kind, title, body) {
    return '<div class="ex-row ex-' + kind + '"><span class="ex-icon">' + icon(kind) + '</span><div><h4>' + title + '</h4><p>' + body + '</p></div></div>';
  }
  function staticSection(title, note, issues, lines, openFirst) {
    if (!issues.length) return '';
    return '<details class="static-block"' + (openFirst ? ' open' : '') + '><summary>' + icon('layers') + '<span>' + esc(title) + ' <span class="count">' + issues.length + '</span></span>' + icon('chevron', 'chev') + '</summary>' +
      '<p class="static-note">' + note + '</p><div class="issue-list">' + issues.map((it, i) => staticCard(it, i, lines, openFirst && i === 0)).join('') + '</div></details>';
  }

  function outputHtml(r) {
    if (r.consoleLines && r.consoleLines.length) {
      return r.consoleLines.map((l) => '<span class="out-' + l.level + '">' + esc(l.text) + '</span>').join('\n');
    }
    return null;
  }

  function renderSuccess(r, code, issues) {
    const lines = code.split('\n');
    let html = head('ok', 'Execution Successful', meta(r) + ' · exit code 0');
    const hasOut = (r.stdout || '').length > 0;
    if (hasOut) html += terminal('Program Output', r.stdout, { html: outputHtml(r) });
    else html += '<div class="no-output">' + icon('ok') + '<span>Program executed successfully with no output.</span></div>';
    if (r.truncated) html += '<p class="small-note">' + icon('info') + 'The output was very long and was cut off at 64 KB.</p>';
    if (r.stderr && r.stderr.trim()) html += terminal('Error stream (stderr)', r.stderr, { err: true });
    if (r.compileWarnings && /warning:/.test(r.compileWarnings)) html += '<details class="static-block"><summary>' + icon('warning') + '<span>Compiler warnings</span>' + icon('chevron', 'chev') + '</summary><pre class="term-body warn-pre">' + esc(r.compileWarnings.trim()) + '</pre></details>';
    const tips = issues.filter((i) => i.severity !== 'error' || i.type === 'logical');
    html += staticSection('Suggestions to improve your code', 'Your program ran successfully. These optional notes come from static analysis (reading the code without running it) and point out habits or logic that may cause problems later.', tips, lines, false);
    els.body.innerHTML = html;
    setMarks({});
  }

  function renderError(r, code, issues) {
    const lines = code.split('\n');
    const x = XP.explain(lang, code, r, issues);
    const phaseLabel = r.timeout ? 'Stopped (time limit)' : r.phase === 'compile' ? 'Compilation failed' : (lang === 'python' && /Error$/.test(x.type) && /SyntaxError|IndentationError|TabError/.test(x.type)) ? 'Syntax error — the program did not start' : 'Runtime error';
    let html = head('err', 'Program Error', esc(phaseLabel) + ' · ' + meta(r));
    if ((r.stdout || '').trim()) html += terminal('Output before the error', r.stdout, { html: outputHtml(r) });

    const typeLabel = x.label || (x.type === 'TimeLimitExceeded' ? 'Time Limit Exceeded' : x.type);
    html += '<div class="xp">';
    html += xpRow(1, 'Error Type', '<span class="err-type">' + esc(typeLabel) + '</span>' + (x.label && x.label !== x.type && x.type !== 'TimeLimitExceeded' ? ' <span class="muted">(' + esc(x.type) + ')</span>' : ''));
    html += xpRow(2, 'Error Message', '<pre class="err-msg">' + esc(x.raw || x.message) + '</pre>');
    const src = x.line ? lines[x.line - 1] : null;
    let whereHtml = esc(x.where);
    if (x.line) {
      whereHtml = '<button type="button" class="where-line-btn" data-jump="' + x.line + '">Line ' + x.line + '</button>' + (x.col ? ', column ' + x.col : '') + (x.lineGuessed ? ' <span class="muted">(most likely location)</span>' : '');
      if (src != null && src.trim()) {
        const trimmed = src.replace(/^\s+/, ''), shift = src.length - trimmed.length;
        const caret = x.col && x.col - 1 >= shift && trimmed.length < 200 ? '\n<span class="caret">' + ' '.repeat(x.col - 1 - shift) + '^</span>' : '';
        whereHtml += '<code class="where-code">' + esc(trimmed) + caret + '</code>';
      }
    }
    html += xpRow(3, 'Where the Error Occurred', whereHtml);
    html += xpRow(4, 'What Happened', rich(x.what));
    html += xpRow(5, 'Why It Happened', rich(x.why));
    html += xpRow(6, 'How To Fix It', rich(x.how));
    if (x.fix) {
      const fixedLines = x.fix.code.split('\n');
      const changed = new Set(x.fix.changed || []);
      html += xpRow(7, 'Corrected Code', '<div class="codeblock"><div class="codeblock-head">' + icon('wand') + 'Corrected program' +
        '<span class="head-actions"><button type="button" class="btn btn-ghost btn-sm" data-copy="' + esc(x.fix.code) + '">' + icon('copy') + 'Copy</button>' +
        '<button type="button" class="btn btn-sm" data-apply="1">' + icon('check') + 'Use in editor</button></span></div>' +
        codeLines(fixedLines.map((t, i) => ({ n: i + 1, t, k: changed.has(i + 1) ? 'add' : '' }))) + '</div>');
      lastRun.fixed = x.fix.code;
    } else {
      html += xpRow(7, 'Corrected Code', '<p class="muted">This error needs a decision from you (for example, which value to use), so the program is not changed automatically. Follow “How to fix it” and the example below, then run again.</p>' +
        (x.example ? '<div class="codeblock"><div class="codeblock-head">' + icon('check') + 'Corrected example</div>' + codeLines(x.example.good.split('\n').map((t) => ({ k: 'add', t }))) + '</div>' : ''));
    }
    if (x.simple) {
      html += xpRow(8, 'Simple Example', '<div class="ex-pair"><div><span class="ex-tag bad">' + icon('error') + 'Causes the error</span>' + codeLines(x.simple.bad.split('\n').map((t) => ({ t }))) + '</div>' +
        '<div><span class="ex-tag good">' + icon('check') + 'Works</span>' + codeLines(x.simple.good.split('\n').map((t) => ({ t }))) + '</div></div>');
    }
    html += '</div>';
    if (x.source === 'static') html += '<p class="small-note">' + icon('info') + 'This explanation combines the real error above with the assistant’s analysis of your code.</p>';
    const others = issues.filter((i) => !(i.line === x.line && x.source === 'static') && i.severity !== 'info');
    html += staticSection('Other possible problems', 'Found by static analysis (reading your code without running it). The program stopped at the first error above, so these were not reached yet — check them after fixing it.', others, lines, false);
    els.body.innerHTML = html;
    if (x.line) setMarks({ [x.line]: 'error' }); else setMarks({});
  }
  function xpRow(n, title, body) {
    return '<section class="xp-row"><h4><span class="xp-n">' + n + '</span>' + esc(title) + '</h4><div class="xp-body">' + body + '</div></section>';
  }

  function renderUnavailable(r, code, issues) {
    const lines = code.split('\n');
    let html = head('warn', 'Execution Unavailable', 'The program was not run');
    html += '<div class="notice warn">' + icon('warning') + '<div><strong>Why:</strong> ' + esc(r.reason || 'Execution is not available right now.') + '</div></div>';
    if (issues.length) {
      html += staticSection('Static analysis (the program was NOT run)', 'Because the program could not be executed, here is what the assistant found by reading the code. This is not real program output.', issues, lines, true);
      const m = {};
      issues.forEach((i) => { if (!m[i.line]) m[i.line] = i.severity; });
      setMarks(m);
    } else {
      html += '<p class="small-note">' + icon('info') + 'Static analysis did not find common mistakes, but that does not mean the program is correct — only running it can show its real output.</p>';
      setMarks({});
    }
    els.body.innerHTML = html;
  }

  /* ------------------------------------------------------------------ *
   * HTML / CSS preview (sandboxed iframe, scripts isolated from this page)
   * ------------------------------------------------------------------ */
  function bridge(token) {
    return '<script>(function(){var T=' + JSON.stringify(token) + ';function s(o){o.__eea=T;try{parent.postMessage(o,"*")}catch(e){}}' +
      'function f(a){return Array.prototype.map.call(a,function(x){if(typeof x==="string")return x;try{return JSON.stringify(x)}catch(e){return String(x)}}).join(" ")}' +
      '["log","info","warn","error"].forEach(function(k){var o=console[k];console[k]=function(){s({kind:"console",level:k==="info"?"log":k,text:f(arguments)});o&&o.apply(console,arguments)}});' +
      'addEventListener("error",function(e){s({kind:"error",name:(e.error&&e.error.name)||"Error",message:(e.error&&e.error.message)||e.message,line:e.lineno,col:e.colno})});' +
      'addEventListener("unhandledrejection",function(e){var r=e.reason;s({kind:"error",name:(r&&r.name)||"Uncaught (in promise)",message:(r&&r.message)||String(r)})});' +
      '})();<\/script>';
  }
  function htmlDoc(html, token) {
    const b = bridge(token);
    const m = /^\s*<!doctype[^>]*>/i.exec(html);
    return m ? html.slice(0, m.index + m[0].length) + b + html.slice(m.index + m[0].length) : b + html;
  }
  function cssTemplate(css) {
    let tpl = els.tpl.value || window.EEA_CSS_TEMPLATE;
    const masked = E.mask(css, { blockComment: [['/*', '*/']], strings: ['"', "'"] }).masked.replace(/\{[^{}]*\}/g, '{}');
    const add = [];
    const re = /([.#])([A-Za-z_-][\w-]*)/g;
    let m;
    while ((m = re.exec(masked))) {
      const attr = m[1] === '.' ? 'class' : 'id';
      const has = new RegExp(attr + '\\s*=\\s*["\'][^"\']*\\b' + m[2] + '\\b').test(tpl + add.join(''));
      if (!has && /^[A-Za-z]/.test(m[2])) add.push('<div ' + attr + '="' + m[2] + '">' + (attr === 'class' ? '.' : '#') + m[2] + '</div>');
    }
    return tpl + (add.length ? '\n' + add.join('\n') : '');
  }

  function renderPreview(code, issues) {
    previewToken = Math.random().toString(36).slice(2);
    const lines = code.split('\n');
    const doc = lang === 'html'
      ? htmlDoc(code, previewToken)
      : '<!DOCTYPE html>' + bridge(previewToken) + '<html><head><meta charset="utf-8"><style>' + code.replace(/<\/style/gi, '<\\/style') + '</style></head><body>' + cssTemplate(code) + '</body></html>';
    const problems = issues.filter((i) => i.severity !== 'info');
    const errors = issues.filter((i) => i.severity === 'error');
    let html = head(errors.length ? 'warn' : 'ok', errors.length ? 'Rendered with problems' : (lang === 'html' ? 'Page Rendered' : 'Styles Applied'),
      esc(byId[lang].label) + ' · ' + (errors.length ? plural(errors.length, 'problem') + ' detected' : 'rendered in a sandboxed preview'));
    html += '<div class="preview-tabs" role="tablist">' +
      '<button type="button" role="tab" aria-selected="true" data-tab="preview">' + icon('eye') + 'Preview</button>' +
      '<button type="button" role="tab" aria-selected="false" data-tab="source">' + icon('code') + (lang === 'html' ? 'Source' : 'HTML + CSS') + '</button>' +
      '<button type="button" role="tab" aria-selected="false" data-tab="console">' + icon('terminal') + 'Console <span class="count" id="consoleCount">0</span></button></div>';
    html += '<div class="preview-pane" data-pane="preview"><div class="preview-frame"><iframe title="Rendered output" sandbox="allow-scripts allow-modals allow-forms" referrerpolicy="no-referrer"></iframe></div></div>';
    const srcText = lang === 'html' ? code : '<style>\n' + code + '\n</style>\n\n' + cssTemplate(code);
    html += '<div class="preview-pane" data-pane="source" hidden>' + codeLines(srcText.split('\n').map((t, i) => ({ n: i + 1, t })), 'html') + '</div>';
    html += '<div class="preview-pane" data-pane="console" hidden><pre class="term-body" id="pvConsole"><span class="muted">No console messages.</span></pre></div>';
    html += '<div id="pvErrors"></div>';
    html += staticSection(lang === 'html' ? 'Problems found in your HTML' : 'Problems found in your CSS',
      'Browsers do not show errors for broken ' + byId[lang].label + ' — they silently guess or ignore it. These problems were found by checking your code; each one explains what you see in the preview.', problems, lines, errors.length > 0);
    els.body.innerHTML = html;
    els.body.querySelector('iframe').srcdoc = doc;
    const m = {};
    problems.forEach((i) => { if (!m[i.line]) m[i.line] = i.severity; });
    setMarks(m);
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.__eea !== previewToken || !previewToken) return;
    const frame = els.body.querySelector('iframe');
    if (!frame || e.source !== frame.contentWindow) return;
    const cons = document.getElementById('pvConsole');
    const count = document.getElementById('consoleCount');
    if (!cons) return;
    if (cons.querySelector('.muted')) cons.innerHTML = '';
    const text = d.kind === 'error' ? 'Uncaught ' + d.name + ': ' + d.message + (d.line ? '  (line ' + d.line + ')' : '') : d.text;
    cons.insertAdjacentHTML('beforeend', (cons.textContent ? '\n' : '') + '<span class="out-' + (d.kind === 'error' ? 'error' : d.level) + '">' + esc(text) + '</span>');
    count.textContent = String(+count.textContent + 1);
    if (d.kind === 'error' && lang === 'html') {
      const box = document.getElementById('pvErrors');
      if (box.childElementCount) return;
      const code = lastRun ? lastRun.code : els.code.value;
      const fake = { status: 'error', phase: 'runtime', error: { name: d.name, message: d.message, line: d.line, col: d.col }, raw: 'Uncaught ' + d.name + ': ' + d.message };
      const jsIssues = E.analyze(code, 'html').filter((i) => /in <script>/.test(i.title));
      const x = XP.explain('javascript', code, fake, jsIssues);
      box.innerHTML = '<div class="script-error">' + head('err', 'JavaScript error in your page', 'A script inside the page crashed') +
        '<div class="xp">' + xpRow(1, 'Error Type', '<span class="err-type">' + esc(x.type) + '</span>') +
        xpRow(2, 'Error Message', '<pre class="err-msg">' + esc(fake.raw) + '</pre>') +
        xpRow(3, 'Where the Error Occurred', x.line ? '<button type="button" class="where-line-btn" data-jump="' + x.line + '">Line ' + x.line + '</button>' : esc(x.where)) +
        xpRow(4, 'What Happened', rich(x.what)) + xpRow(5, 'Why It Happened', rich(x.why)) + xpRow(6, 'How To Fix It', rich(x.how)) + '</div></div>';
      if (x.line) { marks[x.line] = 'error'; renderGutter(); }
    }
  });

  /* ------------------------------------------------------------------ *
   * Run
   * ------------------------------------------------------------------ */
  async function runProgram() {
    if (running) return;
    const code = els.code.value.replace(/\r\n?/g, '\n');
    if (!code.trim()) { toast('Write or paste some code first', 'warning'); els.code.focus(); return; }
    const l = lang;
    lastRun = { code, lang: l };
    const issues = E.analyze(code, l);
    if (byId[l].preview) { renderPreview(code, issues); scrollToResults(); return; }

    if (/\binput\s*\(|\bScanner\b|\bcin\s*>>|\bgetline\s*\(|\bprompt\s*\(/.test(code)) els.stdinBox.open = true;
    running = true;
    els.run.disabled = true;
    els.run.innerHTML = '<span class="spinner"></span> Running…';
    renderRunning('Starting…');
    scrollToResults();
    let r;
    try {
      r = await RT.run(l, code, els.stdin.value, (text) => { const s = els.body.querySelector('.running strong'); if (s) s.textContent = text; });
    } catch (err) {
      r = { status: 'unavailable', reason: 'Unexpected problem while running: ' + ((err && err.message) || err) };
    }
    running = false;
    els.run.disabled = false;
    els.run.innerHTML = icon('play') + 'Run Program';
    if (l !== lang) return;
    if (r.status === 'success') renderSuccess(r, code, issues);
    else if (r.status === 'error') renderError(r, code, issues);
    else renderUnavailable(r, code, issues);
  }
  function scrollToResults() {
    if (window.matchMedia('(max-width: 1079px)').matches) els.resultsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  els.run.addEventListener('click', runProgram);

  els.body.addEventListener('click', (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest('.issue-head'))) {
      const card = b.parentElement;
      const open = !card.classList.contains('is-open');
      card.classList.toggle('is-open', open);
      b.setAttribute('aria-expanded', String(open));
      return;
    }
    if ((b = t.closest('[data-jump]'))) { jumpToLine(+b.getAttribute('data-jump')); return; }
    if ((b = t.closest('[data-copy]'))) { copy(b.getAttribute('data-copy')); return; }
    if (t.closest('[data-apply]') && lastRun && lastRun.fixed != null) {
      setCode(lastRun.fixed);
      toast('Corrected code placed in the editor — press Run Program');
      els.code.focus();
      return;
    }
    if ((b = t.closest('[data-tab]'))) {
      const tab = b.getAttribute('data-tab');
      els.body.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      els.body.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.getAttribute('data-pane') !== tab; });
    }
  });

  /* ------------------------------------------------------------------ *
   * Start-up
   * ------------------------------------------------------------------ */
  els.tpl.value = window.EEA_CSS_TEMPLATE;
  const params = new URLSearchParams(location.search);
  const start = byId[params.get('lang')] ? params.get('lang') : (byId[store.get('eea-lang')] ? store.get('eea-lang') : 'python');
  lang = start;
  setLang(start, { keepCode: true, silent: true });
  const saved = store.get('eea-code-' + start);
  setCode(saved != null && saved.trim() ? saved : (EXAMPLES[start] ? EXAMPLES[start].ok.code : ''));
  els.stdin.value = store.get('eea-stdin-' + start) || (EXAMPLES[start] && EXAMPLES[start].ok.stdin) || '';
  renderIdle();
})();
