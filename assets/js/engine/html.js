/* Error Explanation Assistant — HTML analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;

  const TAGS = ('html head body title meta link style script noscript base header footer main nav section article aside h1 h2 h3 h4 h5 h6 hgroup p hr ' +
    'pre blockquote ol ul li dl dt dd figure figcaption div a em strong small s cite q dfn abbr ruby rt rp data time code var samp kbd sub sup i b u ' +
    'mark bdi bdo span br wbr ins del picture source img iframe embed object param video audio track map area table caption colgroup col tbody thead ' +
    'tfoot tr td th form label input button select datalist optgroup option textarea output progress meter fieldset legend details summary dialog ' +
    'template slot canvas svg math path circle rect line polyline polygon g defs use text tspan ellipse lineargradient radialgradient stop symbol ' +
    'clippath mask filter pattern image foreignobject search menu').split(' ');
  const TAG_SET = new Set(TAGS);
  const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
  const OPTIONAL_CLOSE = new Set('p li dt dd option optgroup tr td th thead tbody tfoot colgroup rt rp'.split(' '));
  const BLOCK = new Set('address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section table ul'.split(' '));
  const DEPRECATED = {
    center: 'Use CSS instead: `text-align: center;` (for text) or `margin: 0 auto;` (for blocks).',
    font: 'Use CSS instead: `color`, `font-family` and `font-size`.',
    marquee: 'Use a CSS animation instead.',
    big: 'Use CSS `font-size` instead.',
    strike: 'Use `<s>` or `<del>`, or CSS `text-decoration: line-through;`.',
    tt: 'Use `<code>` or `<kbd>` instead.',
    blink: 'Use a CSS animation instead (sparingly!).',
    acronym: 'Use `<abbr>` instead.',
    frame: 'Use `<iframe>` or modern layout instead.',
    frameset: 'Use modern CSS layout instead.',
    applet: 'Use `<object>` or modern web technologies instead.',
    basefont: 'Use CSS on `body` instead.'
  };

  E.register('html', function (code) {
    const raw = code.split('\n');
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };

    // Mask comments and raw-text elements (script/style) so tags inside are ignored.
    const chars = code.split('');
    const blank = function (a, b) { for (let k = a; k < b; k++) if (chars[k] !== '\n') chars[k] = ' '; };
    const lineStart = [0];
    for (let k = 0; k < code.length; k++) if (code[k] === '\n') lineStart.push(k + 1);
    const lineOf = function (idx) {
      let lo = 0, hi = lineStart.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStart[mid] <= idx) lo = mid; else hi = mid - 1; }
      return lo;
    };
    const colOf = function (idx) { return idx - lineStart[lineOf(idx)]; };

    let k = 0;
    while ((k = code.indexOf('<!--', k)) >= 0) {
      const e = code.indexOf('-->', k + 4);
      if (e < 0) {
        const li = lineOf(k);
        add({
          type: 'syntax', line: li + 1, col: colOf(k) + 1,
          title: 'Comment is never closed',
          message: 'Unclosed comment — the rest of the page is hidden',
          what: 'An HTML comment starts with `<!--` here, but there is no closing `-->`.',
          why: 'Everything after `<!--` is treated as a comment until `-->` appears. Without it, the rest of your page will not be shown at all.',
          how: 'Add `-->` where the comment should end.',
          fix: E.fixReplace(li + 1, raw[li].replace(/\s+$/, '') + ' -->')
        });
        blank(k, code.length);
        break;
      }
      blank(k, e + 3);
      k = e + 3;
    }

    const embedded = [];
    const rawRe = /<(script|style)\b([^>]*)>/gi;
    let m;
    while ((m = rawRe.exec(chars.join('')))) {
      const tag = m[1].toLowerCase();
      const attrs = m[2];
      const contentStart = m.index + m[0].length;
      if (/\/\s*$/.test(attrs) && tag === 'script') continue; // reported below
      const closeRe = new RegExp('</' + tag + '\\s*>', 'i');
      const rest = code.slice(contentStart);
      const cm = closeRe.exec(rest);
      const contentEnd = cm ? contentStart + cm.index : code.length;
      const isJs = tag === 'script' && !/\bsrc\s*=/.test(attrs) && !/type\s*=\s*["']?(application\/(ld\+)?json|text\/template|text\/x-template|importmap|module-shim)/i.test(attrs);
      if (tag === 'style' || isJs) embedded.push({ lang: tag === 'style' ? 'css' : 'javascript', start: contentStart, end: contentEnd });
      blank(contentStart, contentEnd);
      rawRe.lastIndex = contentEnd;
    }
    const masked = chars.join('');

    // Analyse <script> and <style> blocks with the matching analyzer.
    embedded.forEach(function (b) {
      if (!code.slice(b.start, b.end).trim()) return;
      const sub = code.split('').map(function (c, idx) { return idx >= b.start && idx < b.end || c === '\n' ? c : ' '; }).join('');
      E.run(b.lang, sub).forEach(function (it) {
        it.title = it.title + (b.lang === 'css' ? ' (in <style>)' : ' (in <script>)');
        if (it.fix && !it.fix.insert) {
          // Fixes were computed on the blanked copy: re-apply them on the real line.
          const li = it.fix.line - 1;
          if (it.fix.lines.length === 1 && raw[li] != null) {
            const subLine = sub.split('\n')[li];
            const fixed = it.fix.lines[0];
            let a = 0;
            while (a < subLine.length && subLine[a] === fixed[a]) a++;
            let z = 0;
            while (z < subLine.length - a && subLine[subLine.length - 1 - z] === fixed[fixed.length - 1 - z]) z++;
            it.fix = E.fixReplace(it.fix.line, raw[li].slice(0, a) + fixed.slice(a, fixed.length - z) + raw[li].slice(raw[li].length - z));
          } else it.fix = null;
        } else if (it.fix && it.fix.insert) {
          const at = lineOf(b.end);
          if (it.fix.line - 1 > at) it.fix.line = at + 1;
        }
        out.push(it);
      });
    });

    /* ---------------- tags ---------------- */
    const tokens = [];
    const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^<>]*?)(\/?)>/g;
    while ((m = tagRe.exec(masked))) {
      tokens.push({ close: !!m[1], name: m[2], lname: m[2].toLowerCase(), attrs: m[3], self: !!m[4], idx: m.index, len: m[0].length, rawAttrs: code.substr(m.index + 1 + m[1].length + m[2].length, m[3].length) });
    }

    // Tags whose `>` is missing: `<div class="x"` followed by another `<`.
    const openRe = /<(\/?)([a-zA-Z][\w-]*)/g;
    while ((m = openRe.exec(masked))) {
      const next = masked.indexOf('<', m.index + 1);
      const gt = masked.indexOf('>', m.index + 1);
      if (gt >= 0 && (next < 0 || gt < next)) continue;
      const li = lineOf(m.index);
      add({
        type: 'syntax', line: li + 1, col: colOf(m.index) + 1,
        title: 'Tag `<' + m[1] + m[2] + '` is missing its closing `>`',
        message: 'Broken tag — the browser merges it with the next tag',
        what: 'The tag that starts here never ends with `>`.',
        why: 'A tag must be wrapped in `<` and `>`. Without the `>`, the browser keeps reading the following text as part of this tag, so content disappears or the layout breaks.',
        how: 'Add `>` at the end of the tag.',
        fix: E.fixReplace(li + 1, raw[li].replace(/\s+$/, '') + '>')
      });
    }

    const stack = [];
    const ids = {};
    let sawDoctype = /^\s*<!doctype\s+html/i.test(masked);
    const consumed = new Set();

    tokens.forEach(function (t, ti) {
      if (consumed.has(ti)) return;
      const li = lineOf(t.idx), col = colOf(t.idx), r = raw[li];
      const tagText = code.substr(t.idx, t.len);

      // Unknown or misspelled tags.
      if (!TAG_SET.has(t.lname) && !DEPRECATED[t.lname] && t.lname.indexOf('-') < 0) {
        const sug = E.closest(t.lname, TAGS, t.lname.length <= 3 ? 1 : 2);
        add({
          type: 'warning', line: li + 1, col: col + 1,
          title: 'Unknown tag `<' + t.name + '>`' + (sug ? ' (did you mean `<' + sug + '>`?)' : ''),
          message: 'Unknown element — rendered as a plain inline box',
          what: '`<' + t.name + '>` is not a real HTML element.',
          why: 'Browsers do not show an error for unknown tags — they just treat them as a generic box with no special meaning or behaviour. ' + (sug ? 'This looks like a typo of `<' + sug + '>`, so the element will not work as expected (for example, a button will not be clickable like a button).' : ''),
          how: sug ? 'Change the tag name to `' + sug + '` (in both the opening and the closing tag).' : 'Use a standard HTML element, or a custom element name that contains a hyphen (like `<my-card>`).',
          fix: sug ? E.fixReplace(li + 1, r.replace(new RegExp('(</?)' + E.escRe(t.name) + '\\b', 'g'), '$1' + sug)) : null,
          example: sug ? null : { bad: '<' + t.name + '>...</' + t.name + '>', good: '<div>...</div>' }
        });
      }
      if (DEPRECATED[t.lname] && !t.close) {
        add({
          type: 'warning', line: li + 1, col: col + 1,
          title: '`<' + t.lname + '>` is obsolete',
          message: 'Deprecated element',
          what: '`<' + t.lname + '>` is an old HTML tag that was removed from the standard.',
          why: 'Obsolete tags may stop working in future browsers and mix styling into your HTML. Modern HTML describes *meaning*, and CSS handles *appearance*.',
          how: DEPRECATED[t.lname],
          example: t.lname === 'center' ? { bad: '<center>Hello</center>', good: '<p style="text-align: center;">Hello</p>' }
            : t.lname === 'font' ? { bad: '<font color="red">Hi</font>', good: '<span style="color: red;">Hi</span>' }
            : { bad: '<' + t.lname + '>...</' + t.lname + '>', good: '<span class="styled">...</span>' }
        });
      }

      if (t.close) {
        if (VOID.has(t.lname)) {
          add({
            type: 'warning', line: li + 1, col: col + 1,
            title: '`<' + t.lname + '>` does not need a closing tag',
            message: 'Stray end tag </' + t.lname + '>',
            what: '`</' + t.lname + '>` closes an element that can never have content.',
            why: '`<' + t.lname + '>` is a "void" element: it stands on its own and has no closing tag.' + (t.lname === 'br' ? ' Browsers even turn `</br>` into an extra line break.' : ''),
            how: 'Remove `</' + t.lname + '>`' + (t.lname === 'br' ? ' (write just `<br>`).' : '.'),
            fix: E.fixReplace(li + 1, t.lname === 'br' ? E.replaceRange(r, col, col + t.len, '<br>') : E.replaceRange(r, col, col + t.len, ''))
          });
          return;
        }
        const top = stack[stack.length - 1];
        if (top && top.lname === t.lname) { stack.pop(); return; }
        let deeper = -1;
        for (let s = stack.length - 1; s >= 0; s--) if (stack[s].lname === t.lname) { deeper = s; break; }
        if (deeper >= 0) {
          // Improper nesting: <b><i></b></i>
          const next = tokens[ti + 1];
          if (stack.length - 1 === deeper + 1 && next && next.close && next.lname === top.lname && lineOf(next.idx) === li) {
            const a = col, z = colOf(next.idx) + next.len;
            add({
              type: 'syntax', line: li + 1, col: col + 1,
              title: 'Tags closed in the wrong order',
              message: 'Misnested tags: <' + top.lname + '> must be closed before </' + t.lname + '>',
              what: '`<' + top.lname + '>` was opened inside `<' + t.lname + '>`, but `</' + t.lname + '>` comes before `</' + top.lname + '>`.',
              why: 'HTML tags must be nested like boxes inside boxes: the last tag you open must be the first one you close. Overlapping tags force the browser to guess, and styles can leak onto the wrong text.',
              how: 'Swap the closing tags: write `</' + top.lname + '></' + t.lname + '>`.',
              fix: E.fixReplace(li + 1, r.slice(0, a) + '</' + top.name + '></' + t.name + '>' + r.slice(z))
            });
            stack.pop(); stack.pop();
            consumed.add(ti + 1);
            return;
          }
          while (stack.length - 1 > deeper) unclosed(stack.pop(), t);
          stack.pop();
          return;
        }
        // Not open at all: mismatched pair on the same line (<h1>…</h2>) or a stray tag.
        if (top && (lineOf(top.idx) === li || (/^h[1-6]$/.test(top.lname) && /^h[1-6]$/.test(t.lname)))) {
          add({
            type: 'syntax', line: li + 1, col: col + 1,
            title: '`<' + top.name + '>` is closed with `</' + t.name + '>`',
            message: 'Mismatched end tag </' + t.lname + '>',
            what: 'The element opened as `<' + top.name + '>` (line ' + (lineOf(top.idx) + 1) + ') is closed with `</' + t.name + '>`.',
            why: 'A closing tag must have exactly the same name as its opening tag. Here the browser keeps `<' + top.name + '>` open, so everything after it inherits its style (for example, the rest of the page turns into a huge heading).',
            how: 'Change `</' + t.name + '>` to `</' + top.name + '>`.',
            fix: E.fixReplace(li + 1, E.replaceRange(r, col, col + t.len, '</' + top.name + '>'))
          });
          stack.pop();
          return;
        }
        add({
          type: 'syntax', line: li + 1, col: col + 1,
          title: 'Closing tag `</' + t.name + '>` has no opening tag',
          message: 'Stray end tag </' + t.lname + '>',
          what: '`</' + t.name + '>` closes an element that was never opened (or was already closed).',
          why: 'Every closing tag needs a matching opening tag before it. Extra closing tags are usually left over after editing.',
          how: 'Remove `</' + t.name + '>`, or add the missing `<' + t.name + '>` where the element should start.',
          fix: (function () {
            const fixed = E.replaceRange(r, col, col + t.len, '');
            return fixed.trim() ? E.fixReplace(li + 1, fixed) : { line: li + 1, lines: [] };
          })()
        });
        return;
      }

      // ---- opening tag ----
      if (/^\s*<!doctype/i.test(tagText)) sawDoctype = true;
      const attrs = t.rawAttrs;

      // Unbalanced quotes in attributes.
      const dq = (attrs.match(/"/g) || []).length, sq = (attrs.match(/'/g) || []).length;
      if (dq % 2 === 1 || (sq % 2 === 1 && dq === 0)) {
        const q = dq % 2 === 1 ? '"' : "'";
        const closeAt = t.idx + t.len - 1 - (t.self ? 1 : 0);
        const cc = colOf(closeAt);
        add({
          type: 'syntax', line: li + 1, col: col + 1,
          title: 'Attribute value is missing a closing quote',
          message: 'Unterminated attribute value',
          what: 'An attribute in `' + tagText.slice(0, 60) + '` opens a quote `' + q + '` but never closes it.',
          why: 'Attribute values must start and end with the same quote. Without the closing quote, the browser keeps reading the rest of the tag (and maybe your content) as part of the value.',
          how: 'Add the missing `' + q + '` at the end of the attribute value.',
          fix: lineOf(closeAt) === li ? E.fixReplace(li + 1, E.replaceRange(r, cc, cc, q)) : null
        });
      }
      // Missing `=` between attribute name and value: class"box"
      const me = attrs.match(/\s([a-zA-Z-]+)(["'])/);
      if (me) {
        const pos = col + 1 + t.name.length + me.index + 1 + me[1].length;
        add({
          type: 'syntax', line: li + 1, col: pos + 1,
          title: 'Missing `=` in attribute `' + me[1] + '`',
          message: 'Malformed attribute',
          what: 'The attribute `' + me[1] + '` is followed directly by a quote, without `=`.',
          why: 'Attributes are written as `name="value"`. Without the `=`, the browser does not connect the value to the attribute.',
          how: 'Add `=`: `' + me[1] + '=' + me[2] + '...' + me[2] + '`.',
          fix: E.fixReplace(li + 1, E.replaceRange(r, pos, pos, '='))
        });
      }
      // Duplicate ids.
      const idm = attrs.match(/\bid\s*=\s*["']?([^"'\s>]+)/);
      if (idm) {
        if (ids[idm[1]] != null) {
          const pos = r.indexOf(idm[1], col);
          add({
            type: 'warning', line: li + 1, col: pos + 1,
            title: 'Duplicate id `' + idm[1] + '`',
            message: 'Duplicate attribute value for id',
            what: 'The id `' + idm[1] + '` is already used on line ' + (ids[idm[1]] + 1) + '.',
            why: 'An id must be unique on the page. `document.getElementById` and `#' + idm[1] + '` links will only ever find the first element, so the second one is silently ignored.',
            how: 'Give this element a different id, or use a `class` if several elements share the same style.',
            fix: pos >= 0 ? E.fixReplace(li + 1, E.replaceRange(r, pos, pos + idm[1].length, idm[1] + '-2')) : null
          });
        } else ids[idm[1]] = li;
      }
      if (t.lname === 'img') {
        if (!/\balt\s*=/.test(attrs)) {
          const end = t.idx + t.len - 1 - (t.self ? 1 : 0);
          let pos = lineOf(end) === li ? colOf(end) : col + 4;
          while (pos > col + 4 && r[pos - 1] === ' ') pos--;
          add({
            type: 'warning', line: li + 1, col: col + 1,
            title: 'Image is missing `alt` text',
            message: 'Accessibility: <img> elements must have an alt attribute',
            what: 'This `<img>` has no `alt` attribute.',
            why: '`alt` text is read aloud by screen readers for people who cannot see the image, and is shown if the image fails to load. Search engines use it too.',
            how: 'Add a short description, for example `alt="Photo of the team"` (or `alt=""` if the image is only decoration).',
            fix: E.fixReplace(li + 1, E.replaceRange(r, pos, pos, ' alt="Describe the image"'))
          });
        }
        if (!/\bsrc\s*=/.test(attrs)) {
          add({
            type: 'syntax', line: li + 1, col: col + 1,
            title: 'Image has no `src`',
            message: 'Missing required attribute: src',
            what: 'This `<img>` does not say which image file to show.',
            why: 'The `src` attribute is required — it is the path or URL of the picture. Without it, nothing (or a broken image icon) appears.',
            how: 'Add `src="path/to/image.jpg"`.',
            example: { bad: '<img alt="Logo">', good: '<img src="logo.png" alt="Logo">' }
          });
        }
      }
      if (t.lname === 'a' && !/\bhref\s*=/.test(attrs) && !/\b(name|id|role)\s*=/.test(attrs)) {
        add({
          type: 'style', line: li + 1, col: col + 1,
          title: 'Link has no `href`',
          message: 'Best practice',
          what: 'This `<a>` tag has no `href`, so it does not link anywhere.',
          why: 'Without `href`, the link is not clickable with the keyboard and does nothing when clicked. If it is used as a button, a `<button>` is the right element.',
          how: 'Add `href="..."` with the destination, or use `<button>` for actions.',
          fix: E.fixReplace(li + 1, E.replaceRange(r, col + 2, col + 2, ' href="#"'))
        });
      }
      if (t.lname === 'link' && /\bhref\s*=\s*["'][^"']*\.css/i.test(attrs) && !/\brel\s*=/.test(attrs)) {
        add({
          type: 'logical', line: li + 1, col: col + 1,
          title: 'Stylesheet link is missing `rel="stylesheet"`',
          message: 'No error — but the CSS file is never applied',
          what: 'This `<link>` points to a CSS file but has no `rel` attribute.',
          why: '`rel` tells the browser what kind of file is linked. Without `rel="stylesheet"`, the browser does not know it is CSS and ignores it — so the page looks unstyled.',
          how: 'Add `rel="stylesheet"` to the tag.',
          fix: E.fixReplace(li + 1, E.replaceRange(r, col + 5, col + 5, ' rel="stylesheet"'))
        });
      }
      if (t.lname === 'script' && t.self) {
        add({
          type: 'syntax', line: li + 1, col: col + 1,
          title: '`<script />` cannot be self-closing',
          message: 'The rest of the page is treated as script content',
          what: 'The script tag is written as `<script ... />`.',
          why: 'In HTML, `<script>` always needs a separate `</script>` closing tag, even when it only loads a file with `src`. The `/>` is ignored, so the browser treats the rest of your page as JavaScript and it disappears.',
          how: 'Write `<script src="..."></script>`.',
          fix: E.fixReplace(li + 1, E.replaceRange(r, col, col + t.len, tagText.replace(/\s*\/>$/, '></script>')))
        });
        return;
      }
      // on*="fn" without ()
      const ev = attrs.match(/\b(on[a-z]+)\s*=\s*(["'])\s*([A-Za-z_$][\w$]*)\s*\2/);
      if (ev) {
        const pos = r.indexOf(ev[3], r.indexOf(ev[1], col));
        add({
          type: 'logical', line: li + 1, col: pos + 1,
          title: 'Event handler `' + ev[3] + '` is never called',
          message: 'No error — but nothing happens on ' + ev[1].slice(2),
          what: '`' + ev[1] + '="' + ev[3] + '"` names the function but does not call it.',
          why: 'The value of an `on...` attribute is a piece of JavaScript that runs when the event happens. Just writing the function name refers to it without running it — you need parentheses to call it.',
          how: 'Add parentheses: `' + ev[1] + '="' + ev[3] + '()"`.',
          fix: pos >= 0 ? E.fixReplace(li + 1, E.replaceRange(r, pos + ev[3].length, pos + ev[3].length, '()')) : null
        });
      }
      // <li> outside a list.
      if (t.lname === 'li' && !stack.some(function (s) { return s.lname === 'ul' || s.lname === 'ol' || s.lname === 'menu'; })) {
        add({
          type: 'warning', line: li + 1, col: col + 1,
          title: '`<li>` is not inside a list',
          message: 'Element li not allowed as child of ' + (stack.length ? stack[stack.length - 1].lname : 'body'),
          what: 'This list item is not inside a `<ul>` or `<ol>`.',
          why: 'List items only make sense inside a list. Without the wrapper, browsers and screen readers do not treat them as a list, and bullets or numbering may be missing.',
          how: 'Wrap your `<li>` items in `<ul>` (bullets) or `<ol>` (numbers).',
          example: { bad: '<li>Apples</li>\n<li>Pears</li>', good: '<ul>\n  <li>Apples</li>\n  <li>Pears</li>\n</ul>' }
        });
      }
      // Block element inside <p>.
      const top = stack[stack.length - 1];
      if (top && top.lname === 'p' && BLOCK.has(t.lname)) {
        add({
          type: 'warning', line: li + 1, col: col + 1,
          title: '`<' + t.lname + '>` cannot be inside `<p>`',
          message: 'No error — but the browser closes the <p> early',
          what: 'A `<' + t.lname + '>` is placed inside a paragraph `<p>` (opened on line ' + (lineOf(top.idx) + 1) + ').',
          why: 'Paragraphs may only contain text-level content (like `<span>`, `<a>`, `<strong>`). When the browser sees a block element such as `<' + t.lname + '>`, it automatically ends the paragraph, which breaks your styling and leaves a stray `</p>`.',
          how: 'Use a `<div>` instead of `<p>` as the wrapper, or move the `<' + t.lname + '>` outside the paragraph.',
          example: { bad: '<p>Intro\n  <' + t.lname + '>...</' + t.lname + '>\n</p>', good: '<div>Intro\n  <' + t.lname + '>...</' + t.lname + '>\n</div>' }
        });
        stack.pop();
      }
      if (!VOID.has(t.lname) && !t.self) stack.push({ name: t.name, lname: t.lname, idx: t.idx, len: t.len });
    });

    function unclosed(s, closer) {
      const li = lineOf(s.idx), col = colOf(s.idx);
      const optional = OPTIONAL_CLOSE.has(s.lname);
      if (optional && s.lname !== 'p' && s.lname !== 'li') return;
      const afterTag = raw[li].slice(col + s.len);
      let fix;
      if (afterTag.trim() && !/<\/?[a-zA-Z]/.test(afterTag) || afterTag.trim() && optional) {
        fix = E.fixReplace(li + 1, raw[li].replace(/\s+$/, '') + '</' + s.name + '>');
      } else if (closer) {
        const cl = lineOf(closer.idx), cc = colOf(closer.idx);
        fix = raw[cl].slice(0, cc).trim() === ''
          ? E.fixInsert(cl + 1, E.indentOf(raw[li]) + '</' + s.name + '>')
          : E.fixReplace(cl + 1, E.replaceRange(raw[cl], cc, cc, '</' + s.name + '>'));
      } else {
        let last = raw.length;
        while (last > 1 && !raw[last - 1].trim()) last--;
        fix = E.fixInsert(last + 1, E.indentOf(raw[li]) + '</' + s.name + '>');
      }
      add({
        type: optional ? 'warning' : 'syntax', line: li + 1, col: col + 1,
        title: '`<' + s.name + '>` is never closed',
        message: closer ? 'Unclosed element <' + s.lname + '> (found </' + closer.lname + '> first)' : 'Unclosed element <' + s.lname + '>',
        what: 'The `<' + s.name + '>` element opened here has no matching `</' + s.name + '>`' + (closer ? ' before `</' + closer.name + '>` on line ' + (lineOf(closer.idx) + 1) + '.' : '.'),
        why: optional
          ? 'Browsers can guess where a `<' + s.lname + '>` ends, but relying on that is error-prone and makes your code harder to read. Closing every element is the safe habit.'
          : 'Without a closing tag, the browser does not know where this element ends. Everything after it may end up inside it — inheriting its styles and breaking the layout.',
        how: 'Add `</' + s.name + '>` where the element should end.',
        fix: fix
      });
    }
    stack.slice().reverse().forEach(function (s) { unclosed(s, null); });

    // Document-level checks (only for full pages).
    const isPage = /<html\b|<head\b|<body\b/i.test(masked);
    if (isPage) {
      if (!sawDoctype) {
        add({
          type: 'style', line: 1, col: 1,
          title: 'Missing `<!DOCTYPE html>`',
          message: 'Page renders in "quirks mode"',
          what: 'The page does not start with `<!DOCTYPE html>`.',
          why: 'The doctype tells the browser to use modern standards. Without it, browsers switch to an old "quirks mode" where CSS sizes and layout behave differently.',
          how: 'Add `<!DOCTYPE html>` as the very first line.',
          fix: E.fixInsert(1, '<!DOCTYPE html>')
        });
      }
      const htmlTag = tokens.find(function (t) { return !t.close && t.lname === 'html'; });
      if (htmlTag && !/\blang\s*=/.test(htmlTag.rawAttrs)) {
        const li = lineOf(htmlTag.idx), col = colOf(htmlTag.idx);
        add({
          type: 'style', line: li + 1, col: col + 1,
          title: '`<html>` is missing a `lang` attribute',
          message: 'Accessibility best practice',
          what: 'The `<html>` tag does not say which language the page is written in.',
          why: 'Screen readers use `lang` to pronounce text correctly, and browsers use it for translation and hyphenation.',
          how: 'Add the language code, for example `<html lang="en">`.',
          fix: E.fixReplace(li + 1, E.replaceRange(raw[li], col + 5, col + 5, ' lang="en"'))
        });
      }
      const head = tokens.find(function (t) { return !t.close && t.lname === 'head'; });
      if (head) {
        const headEnd = tokens.find(function (t) { return t.close && t.lname === 'head'; });
        const inHead = tokens.filter(function (t) { return t.idx > head.idx && (!headEnd || t.idx < headEnd.idx); });
        const hl = lineOf(head.idx);
        const ind = E.indentOf(raw[hl]) + '  ';
        if (!inHead.some(function (t) { return t.lname === 'title' && !t.close; })) {
          add({
            type: 'style', line: hl + 1, col: colOf(head.idx) + 1,
            title: 'Page has no `<title>`',
            message: 'Best practice',
            what: 'The `<head>` section does not contain a `<title>`.',
            why: 'The title is shown on the browser tab, in bookmarks and in search results. Without it, the tab just shows the file name.',
            how: 'Add `<title>Your page name</title>` inside `<head>`.',
            fix: E.fixInsert(hl + 2, ind + '<title>My Page</title>')
          });
        }
        if (!inHead.some(function (t) { return t.lname === 'meta' && /name\s*=\s*["']?viewport/i.test(t.rawAttrs); })) {
          add({
            type: 'style', line: hl + 1, col: colOf(head.idx) + 1,
            title: 'Missing viewport meta tag (mobile)',
            message: 'Best practice for responsive pages',
            what: 'There is no `<meta name="viewport">` tag in the `<head>`.',
            why: 'Without it, phones pretend to be a wide desktop screen and shrink your page, so text becomes tiny and media queries do not work as expected.',
            how: 'Add `<meta name="viewport" content="width=device-width, initial-scale=1.0">` inside `<head>`.',
            fix: E.fixInsert(hl + 2, ind + '<meta name="viewport" content="width=device-width, initial-scale=1.0">')
          });
        }
      }
    }
    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
