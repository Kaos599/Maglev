// Reads the JSX of a screen with the TypeScript parser and reports footers that break the button rule:
// the main action is the lowest button, and there is one filled button.
const ts = require('typescript');

const MAX_PATHS = 512;
const SURFACES = new Set(['Sheet', 'Dialog', 'FloatingSheet']);
const SLOTS = ['footer', 'actions'];
// A view styled as a footer or a row of actions, e.g. style={styles.footer}.
const FOOTER_STYLE = /\.\w*(footer|actions|buttons|bottom)\w*\b/i;

const EMPTY = [{ items: [], when: {} }];

/** Joins two sets of possible layouts, one below the other, dropping pairs whose conditions cannot both hold. */
function then(a, b) {
  const out = [];
  for (const x of a) {
    for (const y of b) {
      const shared = Object.keys(y.when).filter((k) => k in x.when);
      if (shared.some((k) => clash(x.when[k], y.when[k]))) continue;
      const when = { ...x.when, ...y.when };
      for (const k of shared) when[k] = both(x.when[k], y.when[k]);
      out.push({ items: [...x.items, ...y.items], when });
      if (out.length >= MAX_PATHS) return out;
    }
  }
  return out;
}

/**
 * `x === 'a'`, `x !== 2`, or several equalities for one x joined by `||`: which x, and the values it may hold (or,
 * with `not`, may not hold).
 */
function values(node) {
  if (ts.isParenthesizedExpression(node)) return values(node.expression);
  if (!ts.isBinaryExpression(node)) return null;
  const op = node.operatorToken.kind;
  if (op === ts.SyntaxKind.BarBarToken) {
    const a = values(node.left);
    const b = values(node.right);
    return a && b && !a.not && !b.not && a.of === b.of ? { of: a.of, not: false, set: [...a.set, ...b.set] } : null;
  }
  const not = op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  if (!not && op !== ts.SyntaxKind.EqualsEqualsEqualsToken) return null;
  const to = node.right;
  if (!ts.isStringLiteralLike(to) && !ts.isNumericLiteral(to)) return null;
  return { of: node.left.getText(), not, set: [(ts.isNumericLiteral(to) ? '#' : '') + to.text] };
}

/** True when two things known about the same condition cannot both hold. */
function clash(a, b) {
  if (typeof a !== 'object') return a !== b;
  if (a.not && b.not) return false;
  if (a.not) return clash(b, a);
  return !a.set.some((v) => (b.not ? !b.set.includes(v) : b.set.includes(v)));
}

/** What is left when both hold. */
function both(a, b) {
  if (typeof a !== 'object') return a;
  if (a.not && b.not) return { not: true, set: [...a.set, ...b.set] };
  if (a.not) return both(b, a);
  return { not: false, set: a.set.filter((v) => (b.not ? !b.set.includes(v) : b.set.includes(v))) };
}

/** What is known when `node` is true or false: `a && b`, `!a` and comparisons of x with a string or a number. */
function facts(node, truth, out = {}) {
  if (ts.isParenthesizedExpression(node)) return facts(node.expression, truth, out);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) return facts(node.operand, !truth, out);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    if (truth) facts(node.right, true, facts(node.left, true, out));
    return out;
  }
  const v = values(node);
  if (v) out['=' + v.of] = { not: v.not === truth, set: v.set };
  else out[node.getText()] = truth;
  return out;
}

const given = (when, paths) => then([{ items: [], when }], paths);
const tagName = (el) => el.tagName.getText();
const opening = (n) => (ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null);
const attr = (el, name) => el.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name);
const attrExpr = (el, name) => {
  const a = attr(el, name);
  if (!a || !a.initializer) return null;
  return ts.isJsxExpression(a.initializer) ? a.initializer.expression || null : a.initializer;
};

/** `lone: true` reports only a sheet's one filled button with no Cancel or Close beside it, unless its line gives a reason. */
function findFooterProblems(source, fileName = 'x.tsx', { lone = false } = {}) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const line = (n) => file.getLineAndCharacterOfPosition(n.getStart()).line + 1;

  const ownButton = file.statements.some((s) => ts.isFunctionDeclaration(s) && s.name && s.name.text === 'Button');

  /** The value of a local `const name = ...` or what a local function returns, so `{footer}` and `renderActions()` are read too. */
  function declared(id) {
    for (let scope = id.parent; scope; scope = scope.parent) {
      if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
      for (const s of scope.statements) {
        if (ts.isFunctionDeclaration(s) && s.name && s.name.text === id.text) return s;
        if (!ts.isVariableStatement(s)) continue;
        for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === id.text) return d.initializer || null;
      }
    }
    return null;
  }

  function returns(fn) {
    if (!ts.isBlock(fn.body)) return [fn.body];
    const out = [];
    const visit = (n) => {
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      else if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn.body, visit);
    return out;
  }

  /** Whether a Button is filled: always, never, or depending on a condition in its `variant`. */
  function button(el, node) {
    const item = (filled, danger = false) => ({ kind: 'button', filled, danger, line: line(node) });
    // A file with its own `Button` (the crash screen) marks the filled one with `primary`.
    if (ownButton) return [{ items: [item(!!attr(el, 'primary'))], when: {} }];
    const variant = (v, seen = new Set()) => {
      if (!v) return [{ items: [item(true)], when: {} }];
      if (ts.isAsExpression(v) || ts.isParenthesizedExpression(v) || ts.isNonNullExpression(v)) return variant(v.expression, seen);
      if (ts.isIdentifier(v)) {
        const value = declared(v);
        if (value && !seen.has(value) && !ts.isFunctionLike(value)) return variant(value, new Set(seen).add(value));
      }
      if (ts.isStringLiteralLike(v)) return [{ items: [item(v.text === 'primary' || v.text === 'dangerFilled', v.text === 'danger')], when: {} }];
      if (ts.isConditionalExpression(v)) {
        return [...given(facts(v.condition, true), variant(v.whenTrue, seen)), ...given(facts(v.condition, false), variant(v.whenFalse, seen))];
      }
      // Decided at run time (`b.variant`, a prop): it may be the filled one.
      return [{ items: [{ ...item(false), maybe: true }], when: {} }];
    };

    return variant(attrExpr(el, 'variant'));
  }

  /** Every way the buttons under `node` can stack, top to bottom. */
  function walk(node, seen) {
    if (!node) return EMPTY;
    const el = opening(node);
    if (el) {
      const tag = tagName(el);
      if (SURFACES.has(tag)) return EMPTY; // its own footer, checked on its own
      if (tag === 'Button') return button(el, node);
      if (tag === 'MorphButton') return [{ items: [{ kind: 'button', filled: true, line: line(node) }], when: {} }];
      const inner = ts.isJsxElement(node) ? children(node, seen) : EMPTY;
      if (tag === 'ButtonPair') {
        return inner.map((p) => ({ when: p.when, items: p.items.length ? [{ kind: 'pair', keepOrder: !!attr(el, 'keepOrder'), buttons: p.items, line: line(node) }] : [] }));
      }
      return SLOTS.reduce((acc, name) => then(acc, walk(attrExpr(el, name), seen)), inner);
    }
    if (ts.isJsxFragment(node)) return children(node, seen);
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return walk(node.expression, seen);
    if (ts.isConditionalExpression(node)) {
      return [...given(facts(node.condition, true), walk(node.whenTrue, seen)), ...given(facts(node.condition, false), walk(node.whenFalse, seen))];
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return [...given(facts(node.left, true), walk(node.right, seen)), ...EMPTY];
    }
    if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.BarBarToken || node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
      return [...walk(node.left, seen), ...given(facts(node.left, false), walk(node.right, seen))];
    }
    if (ts.isCallExpression(node)) {
      const callback = node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
      if (callback) {
        const paths = returns(callback).flatMap((r) => walk(r, seen));
        const call = node.expression.getText();
        // `.filter((b) => b.variant === 'primary').map(…)` picks the main action out of a list, and that list holds one.
        const picksMain = /\.filter\([^()]*(\([^()]*\)[^()]*)*=== 'primary'\)\.(map|flatMap)$/.test(call);
        return /(\.(map|flatMap)|^Array\.from)$/.test(call) && !picksMain ? repeated(paths, callback) : paths;
      }
      if (ts.isIdentifier(node.expression)) return walk(node.expression, seen);
      return EMPTY;
    }
    if (ts.isIdentifier(node)) {
      const value = declared(node);
      if (!value || seen.has(value)) return EMPTY;
      const next = new Set(seen).add(value);
      if (ts.isFunctionLike(value)) return returns(value).flatMap((r) => walk(r, next));
      return walk(value, next);
    }
    return EMPTY;
  }

  /**
   * A callback that draws once per item can draw its filled button more than once, unless whether it is drawn or
   * filled depends on the item itself (`i === 0`).
   */
  function repeated(paths, callback) {
    const own = callback.parameters.flatMap((p) => p.name.getText().match(/[A-Za-z_$][\w$]*/g) || []);
    const mark = (i) => (i.kind === 'pair' ? { ...i, buttons: i.buttons.map(mark) } : i.filled ? { ...i, repeated: true } : i);
    return paths.map((p) => {
      const perItem = Object.keys(p.when).some((k) => own.some((n) => new RegExp('(^|[^.\\w$])' + n.replace('$', '\\$') + '($|[^\\w$])').test(k.replace(/^=/, ''))));
      return perItem ? p : { when: p.when, items: p.items.map(mark) };
    });
  }

  const children = (node, seen) => node.children.reduce((acc, c) => (ts.isJsxText(c) ? acc : then(acc, walk(c, seen))), EMPTY);

  const problems = new Map();
  const LONE = 'a main button with no way out beside it';
  const report = (at, what) => (what === LONE) === lone && problems.set(at + ' ' + what, { line: at, what });
  const sourceLines = source.split('\n');
  const excused = (at) => /design-exception:/.test(sourceLines[at - 1] + (sourceLines[at - 2] || ''));

  function judge(paths, surface = false) {
    for (const { items } of paths) {
      const flat = items.flatMap((i) => (i.kind === 'pair' ? i.buttons : [i]));
      const filled = flat.filter((b) => b.filled);
      if (surface && flat.length === 1 && filled.length === 1 && !excused(flat[0].line)) report(flat[0].line, LONE);
      for (const extra of filled.slice(1)) report(extra.line, 'two filled buttons');
      for (const many of filled.filter((b) => b.repeated)) report(many.line, 'two filled buttons');
      // The main action is the filled button; with none, the first button of a pair (a delete confirm in danger).
      let main = items.findIndex((i) => (i.kind === 'pair' ? i.buttons.some((b) => b.filled) : i.filled));
      if (main < 0) main = items.findIndex((i) => i.kind === 'pair' && !i.keepOrder);
      // Then one that may be filled, so nothing is put under it unseen.
      if (main < 0) main = items.findIndex((i) => i.maybe);
      // In a sheet or dialog a destructive action with no filled rival keeps the main place too. Elsewhere a red
      // button is often a settings action beside others, with no main one.
      if (main < 0 && surface) main = items.findIndex((i) => (i.kind === 'pair' ? i.buttons.some((b) => b.danger) : i.danger));
      if (main < 0) continue;
      const row = items[main];
      for (const under of items.slice(main + 1)) report(under.line, 'a button below the main action');
      // A pair puts its first child lowest when it stacks, so a filled or destructive button anywhere else in it is
      // not where the main action goes.
      if (row.kind === 'pair') {
        // `keepOrder` draws the children as written, so there the main action is the last one.
        const own = row.keepOrder ? row.buttons[row.buttons.length - 1] : row.buttons[0];
        if (row.buttons.some((b) => b !== own && (b.filled || (b.danger && !own.danger)))) report(row.line, 'a button below the main action');
      }
    }
  }

  /** True for an element or fragment that holds two or more buttons itself: a stack of actions, however it is styled. */
  function stack(node) {
    let count = 0;
    const look = (n) => {
      const el = opening(n);
      if (el) count += tagName(el) === 'ButtonPair' ? 2 : /^(Button|MorphButton)$/.test(tagName(el)) ? 1 : 0;
      else if (ts.isJsxFragment(n)) n.children.forEach(look);
      else if (ts.isJsxExpression(n) || ts.isParenthesizedExpression(n)) n.expression && look(n.expression);
      else if (ts.isConditionalExpression(n)) look(n.whenTrue);
      else if (ts.isBinaryExpression(n)) look(n.right);
    };
    node.children.forEach(look);
    return count > 1;
  }

  (function visit(node) {
    const el = opening(node);
    if (el) {
      if (SURFACES.has(tagName(el))) {
        judge(SLOTS.reduce((acc, name) => then(acc, walk(attrExpr(el, name), new Set())), ts.isJsxElement(node) ? children(node, new Set()) : EMPTY), true);
      } else {
        for (const name of SLOTS) judge(walk(attrExpr(el, name), new Set()));
        const style = attr(el, 'style');
        if (style && FOOTER_STYLE.test(style.getText())) judge(walk(node, new Set()));
      }
    }
    if ((ts.isJsxElement(node) || ts.isJsxFragment(node)) && !(el && (tagName(el) === 'ButtonPair' || SURFACES.has(tagName(el)))) && stack(node)) judge(walk(node, new Set()));
    ts.forEachChild(node, visit);
  })(file);

  return [...problems.values()].sort((a, b) => a.line - b.line);
}

/** Every string a `variant` can hold, as far as the file itself says. */
function variantTexts(node, out = []) {
  if (ts.isStringLiteralLike(node)) out.push(node);
  else if (ts.isConditionalExpression(node)) {
    variantTexts(node.whenTrue, out);
    variantTexts(node.whenFalse, out);
  } else if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) variantTexts(node.expression, out);
  return out;
}

/** In a `ButtonPair` the main action is filled, red or not, and the button beside it has an outline. */
function findPairLooks(source, fileName = 'x.tsx') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = (n) => {
    if (ts.isJsxElement(n) && tagName(n.openingElement) === 'ButtonPair') {
      const kids = n.children.filter((c) => !ts.isJsxText(c) || c.text.trim());
      if (attr(n.openingElement, 'keepOrder')) kids.reverse();
      kids.forEach((kid, i) => {
        const look = (k) => {
          const el = opening(k);
          if (el && tagName(el) === 'Button') {
            const v = attrExpr(el, 'variant');
            for (const t of v ? variantTexts(v) : []) {
              const what = i === 0 && t.text === 'danger' ? 'a red main button without a fill' : i > 0 && t.text === 'ghost' ? 'a quiet button without an outline' : null;
              if (what) out.push({ line: file.getLineAndCharacterOfPosition(t.getStart()).line + 1, at: t.getStart(), end: t.getEnd(), what });
            }
          } else ts.forEachChild(k, look);
        };
        look(kid);
      });
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return out;
}

module.exports = { findFooterProblems, findPairLooks };
