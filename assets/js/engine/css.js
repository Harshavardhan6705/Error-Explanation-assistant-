/* Error Explanation Assistant — CSS analyzer */
(function (root) {
  'use strict';
  const E = root.EEA;

  const PROPS = new Set(('align-content align-items align-self all animation animation-delay animation-direction animation-duration animation-fill-mode ' +
    'animation-iteration-count animation-name animation-play-state animation-timing-function appearance aspect-ratio backdrop-filter ' +
    'backface-visibility background background-attachment background-blend-mode background-clip background-color background-image ' +
    'background-origin background-position background-position-x background-position-y background-repeat background-size block-size border ' +
    'border-block border-block-end border-block-start border-bottom border-bottom-color border-bottom-left-radius border-bottom-right-radius ' +
    'border-bottom-style border-bottom-width border-collapse border-color border-image border-image-outset border-image-repeat border-image-slice ' +
    'border-image-source border-image-width border-inline border-inline-end border-inline-start border-left border-left-color border-left-style ' +
    'border-left-width border-radius border-right border-right-color border-right-style border-right-width border-spacing border-style border-top ' +
    'border-top-color border-top-left-radius border-top-right-radius border-top-style border-top-width border-width bottom box-decoration-break ' +
    'box-shadow box-sizing break-after break-before break-inside caption-side caret-color clear clip clip-path color color-scheme column-count ' +
    'column-fill column-gap column-rule column-rule-color column-rule-style column-rule-width column-span column-width columns contain container ' +
    'container-name container-type content content-visibility counter-increment counter-reset cursor direction display empty-cells filter flex ' +
    'flex-basis flex-direction flex-flow flex-grow flex-shrink flex-wrap float font font-display font-family font-feature-settings font-kerning ' +
    'font-optical-sizing font-size font-size-adjust font-stretch font-style font-variant font-variant-numeric font-weight gap grid grid-area ' +
    'grid-auto-columns grid-auto-flow grid-auto-rows grid-column grid-column-end grid-column-gap grid-column-start grid-gap grid-row grid-row-end ' +
    'grid-row-gap grid-row-start grid-template grid-template-areas grid-template-columns grid-template-rows height hyphens image-rendering ' +
    'inline-size inset inset-block inset-block-start inset-inline inset-inline-start isolation justify-content justify-items justify-self left ' +
    'letter-spacing line-break line-clamp line-height list-style list-style-image list-style-position list-style-type margin margin-block ' +
    'margin-block-end margin-block-start margin-bottom margin-inline margin-inline-end margin-inline-start margin-left margin-right margin-top mask ' +
    'mask-image max-block-size max-height max-inline-size max-width min-block-size min-height min-inline-size min-width mix-blend-mode object-fit ' +
    'object-position opacity order orphans outline outline-color outline-offset outline-style outline-width overflow overflow-wrap overflow-x ' +
    'overflow-y overscroll-behavior padding padding-block padding-block-end padding-block-start padding-bottom padding-inline padding-inline-end ' +
    'padding-inline-start padding-left padding-right padding-top page-break-after page-break-before page-break-inside perspective ' +
    'perspective-origin place-content place-items place-self pointer-events position quotes resize right rotate row-gap scale scroll-behavior ' +
    'scroll-margin scroll-margin-top scroll-padding scroll-padding-top scroll-snap-align scroll-snap-type scrollbar-color scrollbar-gutter ' +
    'scrollbar-width shape-outside src tab-size table-layout text-align text-align-last text-decoration text-decoration-color text-decoration-line ' +
    'text-decoration-style text-decoration-thickness text-emphasis text-indent text-justify text-overflow text-rendering text-shadow text-transform ' +
    'text-underline-offset text-underline-position text-wrap top touch-action transform transform-origin transform-style transition transition-delay ' +
    'transition-duration transition-property transition-timing-function translate unicode-bidi unicode-range user-select vertical-align visibility ' +
    'white-space widows width will-change word-break word-spacing word-wrap writing-mode z-index zoom accent-color fill stroke stroke-width ' +
    'view-transition-name field-sizing interpolate-size font-synthesis speak counter-set').split(' '));
  const PROP_LIST = Array.from(PROPS);
  const PROP_FIX = {
    colour: 'color', 'font-color': 'color', 'font-colour': 'color', 'text-color': 'color', 'text-colour': 'color', 'background-colour': 'background-color',
    'bg-color': 'background-color', bgcolor: 'background-color', 'border-colour': 'border-color', 'text-size': 'font-size', fontsize: 'font-size',
    align: 'text-align', 'text-bold': 'font-weight', bold: 'font-weight', 'font-bold': 'font-weight', valign: 'vertical-align', 'line-spacing': 'line-height',
    'text-font': 'font-family', 'font-name': 'font-family', 'text-style': 'font-style', 'margin-horizontal': 'margin-inline', 'padding-horizontal': 'padding-inline',
    'margin-vertical': 'margin-block', 'padding-vertical': 'padding-block', 'z_index': 'z-index', 'border-radious': 'border-radius', 'corner-radius': 'border-radius',
    'text-decor': 'text-decoration', 'box-radius': 'border-radius', 'flex-justify': 'justify-content'
  };
  const LENGTH_PROPS = new Set(('width height min-width max-width min-height max-height margin margin-top margin-right margin-bottom margin-left ' +
    'padding padding-top padding-right padding-bottom padding-left top right bottom left font-size border-width border-top-width border-right-width ' +
    'border-bottom-width border-left-width border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius ' +
    'border-bottom-right-radius gap row-gap column-gap grid-gap letter-spacing word-spacing text-indent outline-width outline-offset flex-basis ' +
    'border border-top border-right border-bottom border-left outline inset box-shadow text-shadow perspective column-width background-size ' +
    'margin-inline margin-block padding-inline padding-block inline-size block-size').split(' '));
  const UNITS = ['px', 'em', 'rem', '%', 'vh', 'vw', 'vmin', 'vmax', 'pt', 'pc', 'cm', 'mm', 'in', 'ex', 'ch', 'fr', 's', 'ms', 'deg', 'rad', 'grad',
    'turn', 'dpi', 'dpcm', 'dppx', 'x', 'svh', 'lvh', 'dvh', 'svw', 'lvw', 'dvw', 'cqw', 'cqh', 'cqi', 'cqb', 'lh', 'rlh', 'q', 'hz', 'khz'];
  const COLOR_PROPS = new Set(['color', 'background-color', 'border-color', 'outline-color', 'border-top-color', 'border-bottom-color',
    'border-left-color', 'border-right-color', 'text-decoration-color', 'caret-color', 'accent-color', 'fill', 'stroke', 'column-rule-color', 'background']);
  const COLORS = ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
    'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink ' +
    'deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey ' +
    'honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
    'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime ' +
    'limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen ' +
    'mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue ' +
    'saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' ');
  const COLOR_SET = new Set(COLORS);
  const GLOBAL_VALUES = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer', 'transparent', 'currentcolor', 'none', 'auto']);
  const ENUMS = {
    display: ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'none', 'contents', 'table', 'table-row', 'table-cell', 'list-item', 'flow-root'],
    position: ['static', 'relative', 'absolute', 'fixed', 'sticky'],
    'text-align': ['left', 'right', 'center', 'justify', 'start', 'end'],
    float: ['left', 'right', 'none', 'inline-start', 'inline-end'],
    visibility: ['visible', 'hidden', 'collapse'],
    overflow: ['visible', 'hidden', 'scroll', 'auto', 'clip'],
    'flex-direction': ['row', 'row-reverse', 'column', 'column-reverse'],
    'flex-wrap': ['nowrap', 'wrap', 'wrap-reverse'],
    'justify-content': ['flex-start', 'flex-end', 'center', 'space-between', 'space-around', 'space-evenly', 'start', 'end', 'left', 'right', 'stretch', 'normal'],
    'align-items': ['flex-start', 'flex-end', 'center', 'baseline', 'stretch', 'start', 'end', 'normal', 'self-start', 'self-end'],
    'font-style': ['normal', 'italic', 'oblique'],
    'font-weight': ['normal', 'bold', 'bolder', 'lighter'],
    'text-transform': ['none', 'uppercase', 'lowercase', 'capitalize', 'full-width'],
    'white-space': ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'],
    'box-sizing': ['content-box', 'border-box'],
    'border-style': ['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset'],
    cursor: ['auto', 'default', 'pointer', 'text', 'move', 'wait', 'help', 'crosshair', 'not-allowed', 'grab', 'grabbing', 'progress', 'none', 'zoom-in', 'zoom-out', 'col-resize', 'row-resize', 'copy', 'context-menu', 'cell', 'all-scroll', 'no-drop', 'alias', 'vertical-text', 'ew-resize', 'ns-resize'],
    'text-decoration': ['none', 'underline', 'overline', 'line-through']
  };
  const ENUM_FIX = { flexbox: 'flex', centre: 'center', middle: 'center', 'inline-box': 'inline-block', underlined: 'underline', italics: 'italic', hand: 'pointer', strikethrough: 'line-through' };
  const PSEUDOS = ['hover', 'focus', 'active', 'visited', 'link', 'first-child', 'last-child', 'nth-child', 'nth-last-child', 'only-child', 'first-of-type',
    'last-of-type', 'nth-of-type', 'only-of-type', 'before', 'after', 'first-letter', 'first-line', 'selection', 'placeholder', 'marker', 'backdrop',
    'focus-visible', 'focus-within', 'checked', 'disabled', 'enabled', 'required', 'optional', 'invalid', 'valid', 'not', 'is', 'where', 'has', 'root',
    'empty', 'target', 'read-only', 'read-write', 'indeterminate', 'default', 'in-range', 'out-of-range', 'fullscreen', 'lang', 'dir', 'any-link',
    'placeholder-shown', 'autofill', 'file-selector-button', 'host', 'part', 'slotted', 'scope', 'modal', 'popover-open', 'user-invalid', 'user-valid', 'defined'];
  const TAGS = ('html head body title meta link style script noscript base header footer main nav section article aside h1 h2 h3 h4 h5 h6 hgroup p hr ' +
    'pre blockquote ol ul li dl dt dd figure figcaption div a em strong small s cite q dfn abbr ruby rt rp data time code var samp kbd sub sup i b u ' +
    'mark bdi bdo span br wbr ins del picture source img iframe embed object param video audio track map area table caption colgroup col tbody thead ' +
    'tfoot tr td th form label input button select datalist optgroup option textarea output progress meter fieldset legend details summary dialog ' +
    'template slot canvas svg math path circle rect line polyline polygon g text center font menu search').split(' ');
  const TAG_SET = new Set(TAGS);

  function camelToKebab(s) { return s.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }); }

  E.register('css', function (code) {
    const P = E.prepare(code, { blockComment: [['/*', '*/']], strings: ['"', "'"] });
    const raw = P.raw;
    const out = [];
    const add = function (o) { if (o) out.push(o); return o; };

    E.stringIssues(P, 'css').forEach(add);

    // `//` comments are not valid CSS — report and blank them before parsing.
    const ml = P.ml.slice();
    ml.forEach(function (l, i) {
      const k = l.search(/(^|\s)\/\//);
      if (k < 0 || /url\(\s*$/.test(l.slice(0, k + 1))) return;
      const at = l.indexOf('//', k);
      const r = raw[i];
      const commentText = r.slice(at + 2).trim();
      add({
        type: 'syntax', line: i + 1, col: at + 1,
        title: '`//` is not a comment in CSS',
        message: 'Unknown text — the next rule or declaration is ignored',
        what: 'This line uses `//` to write a comment.',
        why: 'CSS only understands comments wrapped in `/* ... */`. The browser treats `//` as broken code and skips everything up to the next `;` or `}` — which often silently removes a rule you wanted.',
        how: 'Wrap the comment as `/* ' + (commentText || 'comment') + ' */`.',
        fix: E.fixReplace(i + 1, r.slice(0, at) + '/* ' + commentText + ' */')
      });
      ml[i] = l.slice(0, at) + l.slice(at).replace(/[^\n]/g, ' ');
    });
    const text = ml.join('\n');
    const lineStart = [0];
    for (let k = 0; k < text.length; k++) if (text[k] === '\n') lineStart.push(k + 1);
    const lineOf = function (idx) {
      let lo = 0, hi = lineStart.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStart[mid] <= idx) lo = mid; else hi = mid - 1; }
      return lo;
    };
    const firstNonSpace = function (from, to) {
      for (let k = from; k < to; k++) if (!/\s/.test(text[k])) return k;
      return -1;
    };

    let importantCount = 0, importantLine = -1;
    let skipCloser = 0;

    /* ---------------- declarations ---------------- */
    function checkDeclaration(block, s, e) {
      const seg = text.slice(s, e);
      if (!seg.trim()) return;
      // Several declarations on separate lines without `;` between them.
      const parts = [];
      let cur = s;
      const lines = seg.split('\n');
      let off = s;
      lines.forEach(function (ln, k) {
        if (k > 0 && /^\s*-{0,2}[a-zA-Z][\w-]*\s*:/.test(ln) && text.slice(cur, off).trim()) {
          parts.push([cur, off - 1]);
          cur = off;
        }
        off += ln.length + 1;
      });
      parts.push([cur, e]);
      parts.forEach(function (p, k) {
        if (k < parts.length - 1) {
          const lastLine = lineOf(p[1]);
          let li = lastLine;
          while (li > lineOf(p[0]) && !ml[li].trim()) li--;
          add({
            type: 'syntax', line: li + 1, col: E.codeEnd(ml[li]) + 1,
            title: 'Missing semicolon `;`',
            message: 'Declaration ignored — the next property is swallowed into this value',
            what: 'This declaration does not end with `;`, and another property starts on the next line.',
            why: 'CSS uses `;` to separate declarations. Without it, the browser reads both lines as one long, invalid value and ignores them — so *neither* style is applied.',
            how: 'Add `;` at the end of the line.',
            fix: E.fixReplace(li + 1, E.insertAtCodeEnd(raw[li], ml[li], ';'))
          });
        }
        decl(block, p[0], p[1]);
      });
    }

    function decl(block, s, e) {
      const start = firstNonSpace(s, e);
      if (start < 0) return;
      const t = text.slice(start, e).replace(/\s+$/, '');
      const li = lineOf(start), col = start - lineStart[li];
      const r = raw[li];
      const colon = t.indexOf(':');
      if (colon < 0) {
        const eq = t.indexOf('=');
        const mm = t.match(/^(-{0,2}[a-zA-Z][\w-]*)\s+(.+)$/);
        if (eq > 0) {
          const pos = start + eq - lineStart[li];
          add({
            type: 'syntax', line: li + 1, col: pos + 1,
            title: '`=` used instead of `:`',
            message: 'Invalid declaration — ignored by the browser',
            what: '`' + t + '` uses `=` between the property and the value.',
            why: 'CSS declarations are written as `property: value;`. The `=` sign is used in programming languages, but CSS does not understand it, so the whole line is ignored.',
            how: 'Replace `=` with `:`.',
            fix: E.fixReplace(li + 1, E.replaceRange(r, pos, pos + 1, ':'))
          });
        } else if (mm && (PROPS.has(mm[1].toLowerCase()) || E.closest(mm[1].toLowerCase(), PROP_LIST, 2))) {
          const pos = col + mm[1].length;
          add({
            type: 'syntax', line: li + 1, col: pos + 1,
            title: 'Missing colon `:` after `' + mm[1] + '`',
            message: 'Invalid declaration — ignored by the browser',
            what: '`' + t + '` has no colon between the property name and the value.',
            why: 'Every CSS declaration needs a colon: `property: value;`. Without it the browser cannot tell where the name ends and the value starts, so it ignores the line.',
            how: 'Add `:` after `' + mm[1] + '`.',
            fix: E.fixReplace(li + 1, E.replaceRange(r, pos, pos, ':'))
          });
        } else if (/^[a-zA-Z.#]/.test(t)) {
          add({
            type: 'syntax', line: li + 1, col: col + 1,
            title: 'Incomplete declaration `' + t.split('\n')[0].slice(0, 30) + '`',
            message: 'Invalid declaration — ignored by the browser',
            what: '`' + t.split('\n')[0] + '` inside this rule is not a valid `property: value` pair.',
            why: 'Inside `{ }`, CSS only accepts declarations in the form `property: value;`. Anything else is skipped. If this was meant to be a new selector, the previous rule may be missing its closing `}`.',
            how: 'Write it as `property: value;`, or close the previous rule with `}` first.',
            example: { bad: t.split('\n')[0], good: 'color: red;' }
          });
        }
        return;
      }
      const propRaw = t.slice(0, colon).trim();
      const prop = propRaw.toLowerCase();
      const valueStart = start + colon + 1;
      const value = text.slice(valueStart, e).trim();
      const rawValue = (function () {
        const vs = firstNonSpace(valueStart, e);
        return vs < 0 ? '' : P.code.slice(vs, e).trim();
      })();
      const vline = lineOf(valueStart);
      if (/^--/.test(prop)) return;
      if (block.props.has(prop)) {
        add({
          type: 'style', line: li + 1, col: col + 1,
          title: 'Property `' + prop + '` is set twice in this rule',
          message: 'Only the last value is used',
          what: '`' + prop + '` already appears earlier in this same rule (line ' + (block.props.get(prop) + 1) + ').',
          why: 'When a property is repeated in one rule, the browser simply uses the last one. The earlier value has no effect, which can be confusing when you edit it and nothing changes.',
          how: 'Keep only the value you want and delete the other one.',
          example: { bad: prop + ': ...;\n' + prop + ': ...;', good: prop + ': ...;' }
        });
      } else block.props.set(prop, li);

      const bare = prop.replace(/^-(webkit|moz|ms|o)-/, '');
      if (!PROPS.has(bare) && !/^-(webkit|moz|ms|o)-/.test(prop)) {
        const kebab = camelToKebab(propRaw);
        const sug = PROP_FIX[prop] || (PROPS.has(kebab) ? kebab : null) || E.closest(prop, PROP_LIST, prop.length >= 8 ? 3 : 2);
        const pos = col;
        add({
          type: 'syntax', line: li + 1, col: pos + 1,
          title: 'Unknown property `' + propRaw + '`' + (sug ? ' (did you mean `' + sug + '`?)' : ''),
          message: 'Unknown property name — declaration ignored',
          what: 'CSS does not have a property called `' + propRaw + '`.',
          why: (PROP_FIX[prop] ? 'CSS uses American spelling and fixed names, so `' + propRaw + '` is not recognised — the correct property is `' + sug + '`. ' :
            kebab !== propRaw && PROPS.has(kebab) ? '`' + propRaw + '` is the JavaScript (camelCase) name. In CSS files, property names are written in lowercase with hyphens. ' :
            sug ? 'It looks like a typo of `' + sug + '`. ' : '') +
            'Browsers silently skip properties they do not know, so this style is never applied — and no error is shown.',
          how: sug ? 'Change `' + propRaw + '` to `' + sug + '`.' : 'Check the property name on MDN (developer.mozilla.org) and fix the spelling.',
          fix: sug ? E.fixReplace(li + 1, E.replaceRange(r, pos, pos + propRaw.length, sug)) : null,
          example: sug ? null : { bad: propRaw + ': ' + rawValue + ';', good: '/* e.g. */ color: ' + (rawValue || 'red') + ';' }
        });
        return;
      }
      if (!value) {
        add({
          type: 'syntax', line: li + 1, col: col + 1,
          title: 'Property `' + prop + '` has no value',
          message: 'Empty value — declaration ignored',
          what: '`' + prop + ':` is followed by nothing.',
          why: 'Every declaration needs a value after the colon, otherwise the browser has nothing to apply and drops it.',
          how: 'Add a value, for example `' + prop + ': ' + (COLOR_PROPS.has(prop) ? '#333' : LENGTH_PROPS.has(prop) ? '10px' : 'auto') + ';`.',
          example: { bad: prop + ':;', good: prop + ': ' + (COLOR_PROPS.has(prop) ? '#333' : LENGTH_PROPS.has(prop) ? '10px' : 'auto') + ';' }
        });
        return;
      }
      if (/!important/i.test(value)) { importantCount++; if (importantLine < 0) importantLine = li; }

      const vr = raw[vline];
      const vcol = firstNonSpace(valueStart, e) - lineStart[vline];
      const fixValue = function (newValue) {
        if (lineOf(e) !== vline && lineOf(valueStart) !== vline) return null;
        return E.fixReplace(vline + 1, vr.slice(0, vcol) + newValue + vr.slice(vcol + rawValue.length));
      };
      // Value tokens outside of functions like rgb(...) / calc(...)
      const outside = value.replace(/\([^()]*\)/g, function (x) { return x.replace(/[^()]/g, ' '); });

      let mm;
      // "10 px"
      if ((mm = outside.match(/(^|[\s,])(-?\d*\.?\d+)\s+(px|em|rem|vh|vw|pt|deg|ms|s|fr)\b/))) {
        add({
          type: 'syntax', line: vline + 1, col: vcol + mm.index + 1,
          title: 'Space between number and unit',
          message: 'Invalid value — declaration ignored',
          what: 'The value `' + mm[2] + ' ' + mm[3] + '` has a space between the number and its unit.',
          why: 'In CSS, a number and its unit must be written together as one word, like `' + mm[2] + mm[3] + '`. With a space, the browser sees two separate (invalid) values.',
          how: 'Remove the space: `' + mm[2] + mm[3] + '`.',
          fix: fixValue(rawValue.replace(new RegExp('(-?\\d*\\.?\\d+)\\s+(' + mm[3] + ')\\b', 'g'), '$1$2'))
        });
        return;
      }
      // Unknown unit: 10xp
      const ur = /(?<![#\w.-])(-?\d*\.?\d+)([a-zA-Z]+)\b/g;
      while ((mm = ur.exec(outside))) {
        const unit = mm[2].toLowerCase();
        if (UNITS.indexOf(unit) >= 0 || /^e\d/.test(unit)) continue;
        const sug = E.closest(unit, UNITS, 2) || 'px';
        add({
          type: 'syntax', line: vline + 1, col: vcol + mm.index + 1,
          title: 'Unknown unit `' + mm[2] + '`',
          message: 'Invalid value — declaration ignored',
          what: '`' + mm[0] + '` uses `' + mm[2] + '` as a unit, which CSS does not recognise.',
          why: 'CSS only accepts specific units such as `px`, `em`, `rem`, `%`, `vh` and `vw`. An unknown unit makes the whole declaration invalid.',
          how: 'Use a valid unit, for example `' + mm[1] + sug + '`.',
          fix: fixValue(rawValue.replace(mm[0], mm[1] + sug))
        });
        return;
      }
      // Missing units on lengths.
      if (LENGTH_PROPS.has(bare)) {
        const nums = [];
        const nr = /(^|[\s,\/])(-?\d*\.?\d+)(?=$|[\s,\/!])/g;
        while ((mm = nr.exec(outside))) if (parseFloat(mm[2]) !== 0) nums.push(mm[2]);
        if (nums.length && !(bare === 'line-height')) {
          const fixed = rawValue.replace(/(^|[\s,\/])(-?\d*\.?\d+)(?=$|[\s,\/!;])/g, function (all, pre, n) { return parseFloat(n) === 0 ? all : pre + n + 'px'; });
          add({
            type: 'syntax', line: vline + 1, col: vcol + 1,
            title: 'Missing unit on `' + nums[0] + '`',
            message: 'Invalid value — declaration ignored',
            what: '`' + prop + ': ' + rawValue + '` uses ' + (nums.length > 1 ? 'numbers' : 'a number') + ' without a unit.',
            why: 'Sizes in CSS need a unit (like `px`, `em`, `rem` or `%`) so the browser knows what the number means. Only `0` may be written without one. Without the unit, the browser ignores the declaration.',
            how: 'Add a unit, for example `' + nums[0] + 'px`.',
            fix: fixValue(fixed)
          });
          return;
        }
      }
      // Hex colours.
      const hr = /#([0-9a-zA-Z]+)\b/g;
      while ((mm = hr.exec(rawValue))) {
        const h = mm[1];
        if (/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(h)) continue;
        const bad = h.match(/[^0-9a-fA-F]/);
        add({
          type: 'syntax', line: vline + 1, col: vcol + mm.index + 1,
          title: 'Invalid hex colour `#' + h + '`',
          message: 'Invalid colour — declaration ignored',
          what: '`#' + h + '` is not a valid hexadecimal colour.',
          why: 'Hex colours use only the digits `0-9` and letters `a-f`, with 3, 4, 6 or 8 characters (for example `#333` or `#1e90ff`). ' +
            (bad ? 'The character `' + bad[0] + '` is not allowed.' : 'This one has ' + h.length + ' characters.'),
          how: 'Fix the colour code, for example `#' + (bad ? h.replace(/[^0-9a-fA-F]/g, 'c') : (h + 'ffffff').slice(0, 6)).slice(0, h.length > 6 ? 6 : h.length <= 3 ? 3 : 6) + '`.',
          fix: fixValue(rawValue.replace('#' + h, '#' + (bad ? h.replace(/[^0-9a-fA-F]/g, 'c') : (h + 'ffffff').slice(0, 6)).slice(0, h.length > 6 ? 6 : h.length <= 3 ? 3 : 6)))
        });
        return;
      }
      // Colour names.
      if (COLOR_PROPS.has(bare) && /^[a-zA-Z]+$/.test(value) && !COLOR_SET.has(value.toLowerCase()) && !GLOBAL_VALUES.has(value.toLowerCase())) {
        const sug = E.closest(value.toLowerCase(), COLORS, value.length >= 6 ? 2 : 1);
        add({
          type: 'syntax', line: vline + 1, col: vcol + 1,
          title: 'Unknown colour `' + value + '`' + (sug ? ' (did you mean `' + sug + '`?)' : ''),
          message: 'Invalid colour — declaration ignored',
          what: '`' + value + '` is not one of the colour names CSS knows.',
          why: 'CSS has a fixed list of about 140 colour names (like `red`, `blue`, `tomato`). Anything else is invalid, so the browser keeps the previous colour.',
          how: sug ? 'Use `' + sug + '`, or a colour code like `#3366ff`.' : 'Use a valid colour name or a code like `#3366ff` or `rgb(51, 102, 255)`.',
          fix: sug ? fixValue(sug) : null,
          example: sug ? null : { bad: prop + ': ' + value + ';', good: prop + ': #3366ff;' }
        });
        return;
      }
      // Keyword values.
      const choices = ENUMS[bare];
      if (choices && /^[a-zA-Z-]+$/.test(value) && choices.indexOf(value.toLowerCase()) < 0 && !GLOBAL_VALUES.has(value.toLowerCase())) {
        const sug = ENUM_FIX[value.toLowerCase()] || E.closest(value.toLowerCase(), choices, 2);
        add({
          type: 'syntax', line: vline + 1, col: vcol + 1,
          title: 'Invalid value `' + value + '` for `' + prop + '`' + (sug ? ' (did you mean `' + sug + '`?)' : ''),
          message: 'Invalid value — declaration ignored',
          what: '`' + prop + '` does not accept the value `' + value + '`.',
          why: '`' + prop + '` only accepts specific keywords: ' + choices.slice(0, 8).map(function (c) { return '`' + c + '`'; }).join(', ') + (choices.length > 8 ? ' …' : '') + '. Anything else is ignored.',
          how: sug ? 'Use `' + sug + '`.' : 'Pick one of the allowed values.',
          fix: sug ? fixValue(sug) : null,
          example: sug ? null : { bad: prop + ': ' + value + ';', good: prop + ': ' + choices[0] + ';' }
        });
      }
    }

    /* ---------------- selectors ---------------- */
    function checkSelector(prelude, s) {
      const t = prelude.trim();
      const start = firstNonSpace(s, s + prelude.length);
      const li = start < 0 ? lineOf(s) : lineOf(start);
      const col = start < 0 ? 0 : start - lineStart[li];
      const r = raw[li];
      if (!t) {
        add({
          type: 'syntax', line: li + 1, col: col + 1,
          title: 'Rule has no selector',
          message: 'Rule ignored',
          what: 'This `{ ... }` block has nothing in front of it to say which elements it styles.',
          why: 'Every CSS rule starts with a selector (like `p`, `.card` or `#header`) that chooses the elements to style. Without one, the browser skips the whole block.',
          how: 'Write a selector before the `{`.',
          example: { bad: '{\n  color: red;\n}', good: '.my-class {\n  color: red;\n}' }
        });
        return;
      }
      if (/,\s*$/.test(t)) {
        add({
          type: 'syntax', line: li + 1, col: col + t.length,
          title: 'Selector list ends with a comma',
          message: 'Invalid selector — the whole rule is ignored',
          what: 'The selector `' + t + '` ends with `,`.',
          why: 'Commas separate several selectors. A trailing comma means "and one more…" with nothing after it, which makes the entire selector invalid — so the browser drops the whole rule.',
          how: 'Remove the last comma, or add the missing selector after it.',
          fix: li === lineOf(s + prelude.length) ? E.fixReplace(li + 1, r.replace(/,(\s*\{?\s*)$/, '$1')) : null,
          example: { bad: 'h1, h2, {', good: 'h1, h2 {' }
        });
      }
      let mm;
      const cr = /([.#])(\d[\w-]*)/g;
      while ((mm = cr.exec(t))) {
        add({
          type: 'syntax', line: li + 1, col: col + mm.index + 1,
          title: 'Selector name starts with a digit',
          message: 'Invalid selector — the whole rule is ignored',
          what: '`' + mm[0] + '` starts with a number.',
          why: 'In CSS, class and id names in selectors cannot begin with a digit. The rule is treated as invalid and skipped.',
          how: 'Rename it so it starts with a letter, for example `' + mm[1] + 'item-' + mm[2] + '` (and update the HTML too).',
          example: { bad: mm[0] + ' { ... }', good: mm[1] + 'item-' + mm[2] + ' { ... }' }
        });
      }
      const pr = /::?([a-zA-Z][\w-]*)/g;
      while ((mm = pr.exec(t))) {
        const name = mm[1].toLowerCase();
        if (PSEUDOS.indexOf(name) >= 0 || /^-(webkit|moz|ms)-/.test(name)) continue;
        const sug = E.closest(name, PSEUDOS, 2);
        const pos = r.indexOf(mm[0], col) + mm[0].indexOf(mm[1]);
        add({
          type: 'syntax', line: li + 1, col: pos + 1,
          title: 'Unknown pseudo-class `:' + mm[1] + '`' + (sug ? ' (did you mean `:' + sug + '`?)' : ''),
          message: 'Invalid selector — the whole rule is ignored',
          what: '`:' + mm[1] + '` is not a pseudo-class or pseudo-element CSS knows.',
          why: 'If any part of a selector is invalid, the browser throws away the entire rule, so none of these styles apply.',
          how: sug ? 'Change it to `:' + sug + '`.' : 'Check the spelling (common ones: `:hover`, `:focus`, `:first-child`, `::before`).',
          fix: sug && pos >= 0 ? E.fixReplace(li + 1, E.replaceRange(r, pos, pos + mm[1].length, sug)) : null,
          example: sug ? null : { bad: 'a:' + mm[1] + ' { ... }', good: 'a:hover { ... }' }
        });
      }
      const er = /(^|[\s>+~,(])([a-zA-Z][a-zA-Z0-9]*)(?![\w-])/g;
      const cleaned = t.replace(/\[[^\]]*\]/g, function (x) { return x.replace(/./g, ' '); }).replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, function (x) { return x.replace(/./g, ' '); });
      while ((mm = er.exec(cleaned))) {
        const tag = mm[2].toLowerCase();
        if (TAG_SET.has(tag)) continue;
        const sug = E.closest(tag, TAGS, tag.length <= 4 ? 1 : 2);
        if (!sug) continue;
        const at = mm.index + mm[1].length;
        const pos = r.indexOf(mm[2], col + at - (t.length - t.trimStart().length) >= 0 ? col : 0);
        add({
          type: 'warning', line: li + 1, col: pos + 1,
          title: 'Unknown element `' + mm[2] + '` in selector (did you mean `' + sug + '`?)',
          message: 'No error — but the rule matches nothing',
          what: 'The selector targets `<' + mm[2] + '>` elements, but there is no HTML element with that name.',
          why: 'A selector without a `.` or `#` matches elements by their tag name. Since `' + mm[2] + '` is not a real tag, no element is ever styled. (If it is a class, it needs a dot: `.' + mm[2] + '`.)',
          how: 'Change it to `' + sug + '`, or add `.` / `#` if you meant a class or id.',
          fix: pos >= 0 ? E.fixReplace(li + 1, E.replaceRange(r, pos, pos + mm[2].length, sug)) : null
        });
      }
    }

    /* ---------------- walk the stylesheet ---------------- */
    const stack = [];
    let segStart = 0;
    for (let k = 0; k < text.length; k++) {
      const ch = text[k];
      const top = stack[stack.length - 1];
      if (ch === '{') {
        const prelude = text.slice(segStart, k);
        const pt = prelude.trim();
        let type = 'decl';
        if (/^@(media|supports|container|layer|document|scope|starting-style)\b/i.test(pt)) type = 'group';
        else if (/^@(-webkit-|-moz-)?keyframes\b/i.test(pt)) type = 'keyframes';
        if (top && top.type === 'decl' && top.nested == null) top.nested = firstNonSpace(segStart, k);
        if (type === 'decl' && !/^@/.test(pt) && !(top && top.type === 'keyframes')) checkSelector(prelude, segStart);
        stack.push({ type: type, open: k, props: new Map() });
        segStart = k + 1;
      } else if (ch === '}') {
        if (!top) {
          if (skipCloser > 0) { skipCloser--; segStart = k + 1; continue; }
          const li = lineOf(k), col = k - lineStart[li];
          const fixed = E.replaceRange(raw[li], col, col + 1, '');
          add({
            type: 'syntax', line: li + 1, col: col + 1,
            title: 'Extra closing brace `}`',
            message: 'Unexpected `}`',
            what: 'This `}` does not close any open rule.',
            why: 'Each `{` must be matched by exactly one `}`. An extra one is usually left over after deleting a rule, and can confuse the browser about where the next rule starts.',
            how: 'Delete the extra `}`.',
            fix: fixed.trim() ? E.fixReplace(li + 1, fixed) : { line: li + 1, lines: [] }
          });
        } else {
          if (top.type === 'decl') checkDeclaration(top, segStart, k);
          stack.pop();
        }
        segStart = k + 1;
      } else if (ch === ';') {
        if (top && top.type === 'decl') checkDeclaration(top, segStart, k);
        else {
          const seg = text.slice(segStart, k);
          const st = firstNonSpace(segStart, k);
          if (st >= 0 && !/^\s*@/.test(seg) && /:/.test(seg)) {
            const li = lineOf(st);
            const firstLine = ml[li].trim();
            const looksLikeSelector = !/:\s*[^:]+$/.test(firstLine) || /^[.#\w\[*][^:]*$/.test(firstLine) || /:(hover|focus|active|visited|first-child|last-child)\b/.test(firstLine);
            if (looksLikeSelector && lineOf(k) > li) {
              add({
                type: 'syntax', line: li + 1, col: E.codeEnd(ml[li]) + 1,
                title: 'Missing opening brace `{`',
                message: 'Declarations outside of a rule are ignored',
                what: '`' + firstLine + '` looks like a selector, but it is not followed by `{`.',
                why: 'A CSS rule needs a selector, then `{`, then the declarations, then `}`. Without the `{`, the browser cannot tell which element the styles below belong to.',
                how: 'Add ` {` after the selector.',
                fix: E.fixReplace(li + 1, E.insertAtCodeEnd(raw[li], ml[li], ' {'))
              });
              skipCloser++;
              // Skip to the matching `}` so its declarations are not re-reported.
              let j = k;
              while (j < text.length && text[j] !== '}' && text[j] !== '{') j++;
              if (text[j] === '}') { k = j; skipCloser--; }
            } else {
              const li2 = lineOf(st);
              add({
                type: 'syntax', line: li2 + 1, col: st - lineStart[li2] + 1,
                title: 'Declaration outside of any rule',
                message: 'Ignored by the browser',
                what: '`' + seg.trim() + '` is written outside of a `{ }` block.',
                why: 'Declarations must sit inside a rule (`selector { property: value; }`) so the browser knows which elements to style.',
                how: 'Move it inside a rule, for example `body { ' + seg.trim() + '; }`.',
                example: { bad: seg.trim() + ';', good: 'body {\n  ' + seg.trim() + ';\n}' }
              });
            }
          }
        }
        segStart = k + 1;
      }
    }
    if (stack.length && stack[stack.length - 1].type === 'decl') checkDeclaration(stack[stack.length - 1], segStart, text.length);
    stack.forEach(function (b) {
      const li = lineOf(b.open), col = b.open - lineStart[li];
      let fix;
      if (b.nested != null) {
        const nl = lineOf(b.nested);
        let before = nl - 1;
        while (before > li && !ml[before].trim()) before--;
        fix = E.fixInsert(before + 2, E.indentOf(raw[li]) + '}');
      } else {
        let last = raw.length;
        while (last > 1 && !raw[last - 1].trim()) last--;
        fix = E.fixInsert(last + 1, E.indentOf(raw[li]) + '}');
      }
      add({
        type: 'syntax', line: li + 1, col: col + 1,
        title: 'Rule is missing its closing brace `}`',
        message: 'Unclosed block',
        what: 'The rule that starts here with `{` is never closed with `}`.',
        why: b.nested != null
          ? 'Because the `}` is missing, the browser thinks the next selector (line ' + (lineOf(b.nested) + 1) + ') is *inside* this rule, so those styles may be ignored or applied in the wrong place.'
          : 'Every `{` needs a matching `}`. Without it, everything until the end of the file is treated as part of this rule.',
        how: 'Add `}` after the last declaration of this rule.',
        fix: fix
      });
    });

    if (importantCount > 3) {
      add({
        type: 'style', line: importantLine + 1, col: 1,
        title: '`!important` is used ' + importantCount + ' times',
        message: 'Best practice',
        what: 'This stylesheet uses `!important` on ' + importantCount + ' declarations.',
        why: '`!important` overrides the normal cascade. Using it often leads to "specificity wars", where you need even more `!important`s to change anything later.',
        how: 'Prefer a more specific selector (for example `.card .title` instead of `.title`) and keep `!important` for rare cases.',
        example: { bad: '.title { color: red !important; }', good: '.card .title { color: red; }' }
      });
    }
    return out;
  });
})(typeof window !== 'undefined' ? window : globalThis);
