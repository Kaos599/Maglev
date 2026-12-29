// Text that a person reads belongs in a copy tree or in Android resources. This scan
// follows syntax, not data flow. A label stored in an ordinary variable still needs review.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '../..');
const ts = require('typescript');
const { androidTokens } = require('./placeholder-signature');

const BASELINE_FILE = path.join(root, 'scripts/i18n-baseline.json');
const KT_ROOT = 'modules/maglev-engine/android/src/main/java';
const TS_DIRS = ['app', 'components', 'context', 'utils', 'constants', 'modules/maglev-engine/src'];

// Props that always hold text a person reads.
const TEXT_PROPS = new Set(['title', 'label', 'subtitle', 'caption', 'description', 'placeholder', 'accessibilityLabel', 'accessibilityHint', 'actionLabel', 'confirmLabel', 'cancelLabel', 'submitLabel']);
// Props that are text only on these components.
const GENERIC_PROPS = new Set(['message', 'text', 'body', 'hint', 'value']);
const TEXT_COMPONENTS = new Set(['showNotice', 'Banner', 'EmptyBlock', 'ListRow', 'Sheet', 'Dialog']);
const DISPLAY_CALLS = new Set(['setError', 'announce', 'announceForAccessibility', 'announceForAccessibilityWithOptions']);
const OBJECT_KEYS = new Set(['title', 'label', 'subtitle', 'description', 'message', 'body', 'actionLabel', 'accessibilityLabel', 'accessibilityHint']);
// Untranslated tip identifiers and actions select behavior rather than supplying UI text.
const DATA_FIELDS = new Set(['id', 'icon', 'topic', 'focus', 'route', 'needs', 'value', 'code', 'kind', 'primary', 'secondary', 'actions']);
const UNSHOWN_TREES = new Set(['glossary', 'ACRONYMS', 'PROPER_WORDS']);

/** The complete normalized finding is the identity. Only the diagnostic is abbreviated. */
function finding(line, endLine, text, rule) {
  const words = text.replace(/\s+/g, ' ').trim();
  const id = createHash('sha256').update(rule + '\n' + words).digest('hex').slice(0, 16);
  return { id, line, endLine, text: words.slice(0, 100), rule };
}

const hasWord = (s) => /[A-Za-z]{2}/.test(s);
// "// i18n-ok: reason" (or the block-comment form, for JSX). The reason is required.
const OK_LINE = /(?:\/\/|\/\*)\s*i18n-ok:\s*[^\s*/}]/;
const OK_EMPTY = /i18n-ok:\s*(?:\*\/)?\s*\}?\s*$/;

function isCopyFile(rel) {
  return /^(constants|utils)\//.test(rel) && /(^|\/)([A-Za-z0-9]*Copy|copy)\.tsx?$/.test(rel);
}

function isSkippedTs(rel) {
  // Development-only mock engine payloads stand in for native diagnostics.
  return /^modules\/maglev-engine\/src\/MaglevMock\w+\.ts$/.test(rel) ||
    rel.startsWith('utils/i18n/') || rel.startsWith('utils/assistant/') || /\.generated\.tsx?$/.test(rel);
}

function lineOf(sf, pos) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

/** Text-bearing literals reachable from an expression: strings, templates and their conditional branches. */
function textLiterals(e, out = []) {
  if (!e) return out;
  switch (e.kind) {
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      out.push({ node: e, text: e.text });
      break;
    case ts.SyntaxKind.TemplateExpression:
      out.push({ node: e, text: e.head.text + e.templateSpans.map((s) => '\u0001' + s.literal.text).join('') });
      break;
    case ts.SyntaxKind.ParenthesizedExpression:
    case ts.SyntaxKind.AsExpression:
    case ts.SyntaxKind.SatisfiesExpression:
    case ts.SyntaxKind.NonNullExpression:
      textLiterals(e.expression, out);
      break;
    case ts.SyntaxKind.ConditionalExpression:
      textLiterals(e.whenTrue, out);
      textLiterals(e.whenFalse, out);
      break;
    case ts.SyntaxKind.BinaryExpression: {
      const k = e.operatorToken.kind;
      if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.PlusToken) {
        textLiterals(e.left, out);
        textLiterals(e.right, out);
      }
      break;
    }
    default:
  }
  return out;
}

const isOne = (n) => n && n.kind === ts.SyntaxKind.NumericLiteral && n.text === '1';
const COMPARES = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.LessThanEqualsToken]);
const isPlain = (n) => n.kind === ts.SyntaxKind.StringLiteral || n.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral;

/** Only the file-level call that runs on import registers a tree with the catalog exporter. */
function isRootTree(call) {
  let parent = call.parent;
  while (ts.isPropertyAccessExpression(parent) || ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return ts.isVariableDeclaration(parent) && ts.isVariableStatement(parent.parent.parent)
    && ts.isSourceFile(parent.parent.parent.parent);
}

/** Messages hidden in a callback are created after registration, so the exporter never sees them. */
function inTree(node) {
  let value = node;
  while (ts.isPropertyAssignment(value.parent) || ts.isObjectLiteralExpression(value.parent)
    || ts.isArrayLiteralExpression(value.parent) || ts.isParenthesizedExpression(value.parent)
    || ts.isAsExpression(value.parent) || ts.isSatisfiesExpression(value.parent)) value = value.parent;
  const call = value.parent;
  return ts.isCallExpression(call) && ts.isIdentifier(call.expression)
    && call.expression.text === 'defineCopy' && call.arguments[1] === value;
}

/** Findings for one TypeScript file: [{ line, endLine, text, rule }] before the escape hatch. */
function scanTs(source, file, copy) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const seen = new Set();
  const add = (node, text, rule) => found.push(finding(lineOf(sf, node.getStart(sf)), lineOf(sf, node.end), text.replace(/\u0001/g, '${…}'), rule));
  const addLiterals = (e, rule, accept = () => true) => {
    for (const l of textLiterals(e)) {
      if (seen.has(l.node.pos) || !hasWord(l.text.replace(/\u0001/g, ' ')) || !accept(l.text)) continue;
      seen.add(l.node.pos);
      add(l.node, l.text, rule);
    }
  };

  // Inspect each literal, so one existing untranslated tree cannot conceal additions to it.
  const looseText = (value, rule, field) => {
    if (!value) return;
    if (ts.isObjectLiteralExpression(value)) {
      for (const prop of value.properties) {
        if (ts.isPropertyAssignment(prop)) looseText(prop.initializer, rule, prop.name.text);
      }
    } else if (ts.isArrayLiteralExpression(value)) {
      for (const item of value.elements) looseText(item, rule, field);
    } else if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value)) {
      looseText(value.expression, rule, field);
    } else if (ts.isConditionalExpression(value)) {
      looseText(value.whenTrue, rule, field);
      looseText(value.whenFalse, rule, field);
    } else if (isPlain(value) && hasWord(value.text) && !/^(?:https?:\/\/|\S+@\S+$)/.test(value.text)) {
      if (DATA_FIELDS.has(field) && /^[-a-zA-Z0-9._/]+$/.test(value.text)) return;
      // A helper returning a named state type can select a machine ID such as 'waiting'.
      if (!field && /^[a-z][a-zA-Z0-9_]*$/.test(value.text)) {
        const fn = ts.findAncestor(value, ts.isFunctionLike);
        if (fn && ts.isFunctionDeclaration(fn) && fn.type && fn.type.kind !== ts.SyntaxKind.StringKeyword) return;
      }
      add(value, value.text, rule);
    }
  };

  // Pass 1: plural ternaries, so their branches are not counted a second time as plain text.
  const pluralPass = (node) => {
    if (!copy && ts.isConditionalExpression(node)) {
      const c = node.condition;
      const cond = ts.isBinaryExpression(c) && COMPARES.has(c.operatorToken.kind) && (isOne(c.left) || isOne(c.right));
      const t = ts.isParenthesizedExpression(node.whenTrue) ? node.whenTrue.expression : node.whenTrue;
      const f = ts.isParenthesizedExpression(node.whenFalse) ? node.whenFalse.expression : node.whenFalse;
      if (cond && isPlain(t) && isPlain(f) && hasWord(t.text) && hasWord(f.text)) {
        seen.add(t.pos);
        seen.add(f.pos);
        add(node, `${t.text} / ${f.text}`, 'plural ternary');
      }
    }
    ts.forEachChild(node, pluralPass);
  };
  pluralPass(sf);

  const hasBuilders = source.includes('/i18n/messages');
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && /\/i18n\/(messages|defineCopy)(\.ts)?$/.test(node.moduleSpecifier.text)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && (ts.isNamespaceImport(bindings) || bindings.elements.some((item) => item.propertyName))) {
        add(node, node.getText(sf), 'import copy builders by name without aliases');
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (name === 'defineCopy' && (!copy || !file.endsWith('.ts') || node.typeArguments || !isRootTree(node))) {
        add(node, node.getText(sf), 'use a top-level defineCopy(...) in constants/*Copy.ts or utils/*Copy.ts');
      }
      // The legacy plural(count, singular, plural) helper is unrelated to the plural({ one, other }) builder.
      const plural = name === 'plural' && node.arguments.length === 1 && (hasBuilders || ts.isObjectLiteralExpression(node.arguments[0]));
      if ((name === 'msg' || plural) && !inTree(node)) {
        add(node, node.getText(sf), 'message outside a registered defineCopy tree');
      }
    }
    // Locale in formatting: toLocale* and Intl.* belong to utils/i18n and constants/format.ts only.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const callee = node.expression;
      if (/^toLocale(String|DateString|TimeString)$/.test(callee.name.text)) add(node, `.${callee.name.text}(…)`, 'locale');
      else if (ts.isIdentifier(callee.expression) && callee.expression.text === 'Intl') add(node, `Intl.${callee.name.text}(…)`, 'locale');
    }
    if (ts.isNewExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'Intl') {
      add(node, `new Intl.${node.expression.name.text}(…)`, 'locale');
    }

    if (copy) {
      if (ts.isArrowFunction(node)) looseText(node.body, 'text returned by a copy function');
      if (ts.isReturnStatement(node)) looseText(node.expression, 'text returned by a copy function');
      // A sentence built from pieces cannot be translated as one message.
      if (ts.isTemplateExpression(node) && hasWord([node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' '))) {
        add(node, node.getText(sf), 'sentence built with a template literal');
        return;
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const parts = [];
        (function flat(n) {
          if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
            flat(n.left);
            flat(n.right);
          } else parts.push(n);
        })(node);
        const words = parts.filter((p) => isPlain(p) && hasWord(p.text));
        if (words.length && parts.some((p) => !isPlain(p))) {
          add(node, node.getText(sf), 'sentence built with +');
          return;
        }
      }
      ts.forEachChild(node, visit);
      return;
    }

    if (ts.isJsxText(node)) {
      if (hasWord(node.text.replace(/&#?\w+;/g, ' '))) add(node, node.text, 'JSX text');
    } else if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      addLiterals(node.expression, 'JSX text');
    } else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.initializer) {
      const name = node.name.text;
      const tag = ts.isJsxOpeningLikeElement(node.parent.parent) ? node.parent.parent.tagName.getText(sf) : '';
      if (TEXT_PROPS.has(name) || (GENERIC_PROPS.has(name) && TEXT_COMPONENTS.has(tag))) {
        const init = node.initializer;
        addLiterals(ts.isJsxExpression(init) ? init.expression : init, `prop ${name}`);
      }
    } else if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && OBJECT_KEYS.has(node.name.text)) {
      // Keep identifiers such as mkv and DISK_FULL distinct from a visible action such as Cancel.
      addLiterals(node.initializer, `key ${node.name.text}`, (t) =>
        /\s/.test(t.trim()) || /\.$/.test(t.trim()) || (file.endsWith('x') && /^[A-Z][a-z]+[.…?!]?$/.test(t)));
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      if (DISPLAY_CALLS.has(name)) addLiterals(node.arguments[0], `display call ${name}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (copy) {
    // Every copy tree goes through defineCopy so it gets keys and can be translated.
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && UNSHOWN_TREES.has(d.name.text)) continue;
        looseText(d.initializer, 'copy text not wrapped in defineCopy');
      }
    }
  }
  return found;
}

/** Masks comments and string contents (same length), and lists the string literals with their text. */
function ktTokenize(src) {
  const lits = [];
  let masked = '';
  let i = 0;
  const n = src.length;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      let j = src.indexOf('\n', i);
      if (j < 0) j = n;
      masked += ' '.repeat(j - i);
      i = j;
    } else if (c === '/' && d === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth) {
        if (src[j] === '/' && src[j + 1] === '*') (depth++, (j += 2));
        else if (src[j] === '*' && src[j + 1] === '/') (depth--, (j += 2));
        else j++;
      }
      masked += blank(src.slice(i, j));
      i = j;
    } else if (src.startsWith('"""', i)) {
      let j = src.indexOf('"""', i + 3);
      j = j < 0 ? n : j + 3;
      lits.push({ start: i, end: j, text: src.slice(i + 3, Math.max(i + 3, j - 3)) });
      masked += '"' + blank(src.slice(i + 1, j - 1)).replace(/ /g, 'S') + '"';
      i = j;
    } else if (c === '"') {
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        const ch = src[j];
        if (ch === '\\') {
          j += 2;
          continue;
        }
        if (depth === 0 && ch === '"') break;
        if (ch === '$' && src[j + 1] === '{') {
          depth++;
          j += 2;
          continue;
        }
        if (depth > 0) {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
          else if (ch === '"') {
            j++;
            while (j < n && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
          }
        }
        j++;
      }
      j = Math.min(j + 1, n);
      lits.push({ start: i, end: j, text: src.slice(i + 1, j - 1) });
      masked += '"' + 'S'.repeat(Math.max(0, j - i - 2)) + '"';
      i = j;
    } else if (c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== "'" && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      j = Math.min(j + 1, n);
      masked += "'" + 'C'.repeat(Math.max(0, j - i - 2)) + "'";
      i = j;
    } else {
      masked += c;
      i++;
    }
  }
  return { masked, lits };
}

/** Index just past the ")" matching the "(" at `open` in masked source. */
function closeParen(masked, open) {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === '(') depth++;
    else if (masked[i] === ')' && --depth === 0) return i + 1;
  }
  return masked.length;
}

// A string that is a code, a key, an action name or a constant, not a sentence.
function ktCodeLike(t) {
  const s = t.trim();
  return !/\s/.test(s) && (/^[a-z][\w.:/${}-]*$/.test(s) || /^[A-Z0-9_]+$/.test(s) || /^[A-Z][A-Za-z0-9]*(-[A-Za-z0-9]+)+$/.test(s));
}
function ktTextual(t, direct = false) {
  const bare = t.replace(/\$\{[^}]*\}|\$[A-Za-z_]\w*|%\d*\$?[a-zA-Z%]|\\[ntr"\\$']/g, ' ');
  return hasWord(bare) && (direct || !ktCodeLike(t));
}

const KT_CALLS = /\b(?:Toast\.makeText|setContentTitle|setContentText|setSubText|setTicker|bigText|setBigContentTitle|addAction|NotificationChannel|setText|setContentDescription)\s*\(/g;

function scanKt(src, { masked, lits } = ktTokenize(src)) {
  const lineAt = (pos) => src.slice(0, pos).split('\n').length;
  const found = [];
  const used = new Set();
  const add = (pos, endPos, text, rule) => found.push(finding(lineAt(pos), lineAt(endPos), text, rule));

  for (const m of masked.matchAll(KT_CALLS)) {
    const open = m.index + m[0].length - 1;
    const end = closeParen(masked, open);
    const inside = lits.filter((l) => l.start > open && l.start < end);
    // Lowercase words in a direct text argument are labels too. NotificationChannel's first argument is an ID.
    const text = inside.find((l) => ktTextual(l.text, !m[0].startsWith('NotificationChannel') && !masked.slice(open + 1, l.start).trim()));
    if (!text) continue;
    inside.forEach((l) => used.add(l.start));
    add(m.index, end, text.text, 'notification or UI text call');
  }
  for (const m of masked.matchAll(/\.description\s*=(?!=)\s*/g)) {
    const p = m.index + m[0].length;
    const l = lits.find((x) => x.start === p);
    if (l && ktTextual(l.text)) {
      used.add(l.start);
      add(m.index, l.end, l.text, '.description =');
    }
  }

  // Files that exist to hold or show text: every sentence in them counts.
  const textFile = /\bimport\s+[\w.]*NotificationCompat\b/.test(masked) || /\bclass\s+\w+[^{=]*:\s*[^{=]*\b\w*Activity\b/.test(masked) || /\bobject\s+\w*(?:Text|Notices|Messages|Copy|Strings)\b/.test(masked);
  if (textFile) {
    for (const l of lits) {
      if (used.has(l.start) || !ktTextual(l.text)) continue;
      const ls = masked.lastIndexOf('\n', l.start) + 1;
      let le = masked.indexOf('\n', l.end);
      if (le < 0) le = masked.length;
      const before = masked.slice(ls, l.start);
      const after = masked.slice(l.end, le);
      // Logs, exceptions and `when` keys are not text.
      if (/\b(?:Log\.\w+|throw|require|check|error|TAG)\b|Exception\s*\(|@\w+\(\s*$/.test(before)) continue;
      if (/^[\s,"S]*->/.test(after)) continue;
      add(l.start, l.end, l.text, 'text in a text file');
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

// Flags, width and precision (`%1$.1f`, `%1$02d`) only shape the text, so only the argument number and type are compared.
function fmtArgs(text, key, problems) {
  const { XML } = require('expo/config-plugins');
  const tokens = androidTokens(XML.unescapeAndroidString(text));
  if (!tokens) {
    problems.push(`${key} has an invalid format specifier`);
    return '';
  }
  return tokens.filter((token) => token !== '%%').map((token) =>
    token.replace(/\$[.\d]+/, '$')).sort().join(' ');
}

function walk(dir, exts, out = []) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== 'build') walk(rel, exts, out);
    } else if (exts.some((x) => e.name.endsWith(x))) out.push(rel);
  }
  return out;
}

/** Compare multisets, so removing an old label cannot hide a new one, even on the same line. */
function compare(result, baseline) {
  const added = [];
  const lower = [];
  for (const [file, list] of Object.entries(result)) {
    const remaining = new Map();
    for (const id of baseline[file] ?? []) remaining.set(id, (remaining.get(id) ?? 0) + 1);
    for (const item of list) {
      const count = remaining.get(item.id);
      if (count) remaining.set(item.id, count - 1);
      else added.push(`${file}:${item.line} (${item.rule}) ${item.text}`);
    }
  }
  for (const [file, ids] of Object.entries(baseline)) {
    const now = result[file]?.length ?? 0;
    if (now < ids.length) lower.push(`${file} can drop to ${now}`);
  }
  return { added, lower };
}

/** Only a reason on the detected line or the end of its expression can exempt a finding. */
function suppressions(source, findings) {
  const lines = source.split('\n');
  const bad = [];
  lines.forEach((line, i) => {
    if (OK_EMPTY.test(line) && !OK_LINE.test(line)) bad.push(i + 1);
  });
  const kept = findings.filter((item) => !OK_LINE.test(lines[item.line - 1]) && !OK_LINE.test(lines[item.endLine - 1]));
  return { kept, bad };
}

/** Parse with Expo's XML reader, the same xml2js data shape used by the Android config plugins. */
async function resources(xml, english = true) {
  const names = new Map();
  const problems = [];
  let values;
  try {
    const { XML } = require('expo/config-plugins');
    values = (await XML.parseXMLAsync(xml))?.resources;
  } catch (error) {
    return { names, problems: [error.message] };
  }
  if (values == null) problems.push('missing resources element');
  for (const kind of ['string', 'plurals']) {
    for (const entry of values?.[kind] ?? []) {
      const name = entry.$?.name;
      const key = `${kind}.${name}`;
      if (!name || names.has(key)) problems.push(`missing or duplicate name for ${key}`);
      const items = kind === 'string' ? [entry] : entry.item ?? [];
      if (kind === 'plurals' && !items.some((item) => item.$?.quantity === 'other')) problems.push(`${key} needs an other form`);
      if (english && kind === 'plurals' && !items.some((item) => item.$?.quantity === 'one')) problems.push(`${key} needs a one form`);
      const signatures = items.map((item) => fmtArgs(item._ ?? '', key, problems));
      if (new Set(signatures).size > 1) problems.push(`${key} has inconsistent format arguments`);
      names.set(key, signatures[0]);
    }
  }
  return { names, problems };
}

/** Check both the defaults and any translated Android resource files before checking R references. */
async function checkResources(check) {
  const folder = 'modules/maglev-engine/android/src/main/res';
  const base = folder + '/values/strings.xml';
  const xml = walk(folder, ['strings.xml']).filter((file) => file.endsWith('/strings.xml'));
  const names = new Map();
  for (const file of [base, ...xml.filter((f) => f !== base)]) {
    if (!xml.includes(file)) continue;
    const { names: entries, problems } = await resources(fs.readFileSync(path.join(root, file), 'utf8'), file === base);
    for (const [key, signature] of entries) {
      if (file === base) names.set(key, signature);
      else if (names.get(key) !== signature) problems.push(`${key} has no matching default with these arguments`);
    }
    check(`${file} is well formed and has consistent arguments`, !problems.length, problems.join(', '));
  }
  return names;
}

/** Read each source once. Kotlin references are checked in the same pass as the text scan. */
function scanRepo(names) {
  const result = {};
  const problems = [];
  const collect = (file, source, findings) => {
    const { kept, bad } = suppressions(source, findings);
    if (kept.length) result[file] = kept;
    for (const line of bad) problems.push(`${file}:${line} requires a reason after i18n-ok:`);
  };
  for (const dir of TS_DIRS) {
    for (const file of walk(dir, ['.ts', '.tsx'])) {
      const copy = isCopyFile(file);
      if (isSkippedTs(file)) continue;
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      if (dir === 'constants' && !copy && !/\bdefineCopy\b|\/i18n\/messages/.test(source)) continue;
      collect(file, source, scanTs(source, file, copy));
    }
  }
  for (const file of walk(KT_ROOT, ['.kt'])) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const tokens = ktTokenize(source);
    for (const m of tokens.masked.matchAll(/\bR\.((?:string|plurals)\.maglev_\w+)/g)) {
      if (!names.has(m[1])) problems.push(`${file}: missing ${m[0]} in values/strings.xml`);
    }
    collect(file, source, scanKt(source, tokens));
  }
  return { result, problems };
}

/** Stable order makes the removal of a label a one-file change in the baseline. */
function baselineText(result) {
  const rows = Object.keys(result).sort().map((file) => {
    const ids = result[file].map((item) => item.id).sort();
    return `  ${JSON.stringify(file)}: ${JSON.stringify(ids)}`;
  });
  return '{\n' + rows.join(',\n') + '\n}\n';
}

/** Validate before writing. A missing baseline permits no existing or new hardcoded text. */
async function audit(check, write) {
  const names = await checkResources(check);
  const { result, problems } = scanRepo(names);
  check('every escape has a reason and Android references have defaults', !problems.length, problems.join('\n'));
  const baseline = fs.existsSync(BASELINE_FILE) ? JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')) : {};
  const { added, lower } = compare(result, baseline);
  check('no new hardcoded text', !added.length,
    '\n  Use defineCopy in a copy file or Android res/values/strings.xml.\n  ' + added.join('\n  '));
  if (added.length || problems.length) return;
  if (write) {
    if (Object.keys(result).length) fs.writeFileSync(BASELINE_FILE, baselineText(result));
    else if (fs.existsSync(BASELINE_FILE)) fs.unlinkSync(BASELINE_FILE);
  } else if (lower.length) {
    console.log(`  Run node scripts/test-copy-voice.js --write-baseline to lower ${lower.length} file(s).\n  ${lower.slice(0, 10).join('\n  ')}`);
  }
  const lists = Object.values(result);
  console.log(`  ${lists.reduce((n, list) => n + list.length, 0)} remaining findings in ${lists.length} files`);
}

module.exports = { scanTs, scanKt, compare, resources, suppressions, audit };
