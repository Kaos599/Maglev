#!/usr/bin/env node
// Builds locales/en.json (i18next JSON v4) from the copy trees wrapped in defineCopy, and checks that English output
// still matches the frozen snapshot in scripts/fixtures/copy-en-before.json.
//
//   node scripts/export-catalog.js                  write locales/en.json
//   node scripts/export-catalog.js --check          check catalog freshness, key rules and runtime substitution
//   node scripts/export-catalog.js --write-snapshot record output before migrating copy (only for a migration)
//   node scripts/export-catalog.js --check-snapshot compare output with the frozen pre-migration fixture
//
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const CATALOG = path.join(root, 'locales', 'en.json');
const SNAPSHOT = path.join(__dirname, 'fixtures', 'copy-en-before.json');
const COPY_MODULE = path.join(root, 'constants', 'copy.ts');

// ---------------------------------------------------------------------------------------------
// Snapshot: every export of constants/copy.ts, plain values stored as they are, every function
// stored as a list of { args, out } calls.
// ---------------------------------------------------------------------------------------------

const NUMBER_SAMPLES = [0, 1, 2, 5, 1024, 1e12];
const STRING_SAMPLES = ['3'];
const MAX_COMBOS = 200;

// Functions whose parameters the sampler cannot read from their types (an object parameter) need rows here,
// as arrays of argument lists, keyed by path.
const HAND_ARGS = {
  'foundTray.buttonLabel': [
    [0, { failed: 0, downloading: 0, waiting: 0, finished: 0 }],
    [1, { failed: 0, downloading: 1, waiting: 0, finished: 0 }],
    [9, { failed: 1, downloading: 2, waiting: 3, finished: 3 }],
  ],
  'connectionTest.sent': [
    [{ cookie: false, referer: false, origin: true, userAgent: true }],
    [{ cookie: true, referer: true, origin: false, userAgent: false }],
  ],
  'backupCopy.sortFoldersReset': [[[]], [['Movies']], [['Movies', 'Music']], [['a', 'b', 'c']]],
};

const enc = (v) => (v === undefined ? { $: 'undefined' } : v);
const dec = (v) => (v && typeof v === 'object' && !Array.isArray(v) && v.$ === 'undefined' ? undefined : v);

function sampleType(ts, checker, type, optional) {
  const out = [];
  const push = (v) => {
    if (!out.some((x) => Object.is(x, v))) out.push(v);
  };
  const visit = (t) => {
    if (t.isUnion()) return t.types.forEach(visit);
    const f = t.flags;
    if (f & ts.TypeFlags.NumberLiteral) return push(t.value);
    if (f & ts.TypeFlags.StringLiteral) return push(t.value);
    if (f & ts.TypeFlags.BooleanLiteral) return push(checker.typeToString(t) === 'true');
    if (f & ts.TypeFlags.Number) return NUMBER_SAMPLES.forEach(push);
    if (f & ts.TypeFlags.String) return STRING_SAMPLES.forEach(push);
    if (f & ts.TypeFlags.Boolean) return [true, false].forEach(push);
    if (f & ts.TypeFlags.Null) return push(null);
    if (f & ts.TypeFlags.Undefined) return push(undefined);
    throw new Error(`cannot sample type ${checker.typeToString(t)}`);
  };
  visit(type);
  if (optional) push(undefined);
  return out;
}

function argLists(sets) {
  const total = sets.reduce((n, s) => n * s.length, 1);
  if (total <= MAX_COMBOS) {
    let rows = [[]];
    for (const s of sets) rows = rows.flatMap((r) => s.map((v) => [...r, v]));
    return rows;
  }
  // Too many combinations: vary one parameter at a time, the others at their first value.
  const rows = [];
  sets.forEach((s, i) => s.forEach((v) => rows.push(sets.map((t, j) => (j === i ? v : t[0])))));
  return rows;
}

function call(fn, args) {
  try {
    return { out: fn(...args) };
  } catch (e) {
    return { out: { $: 'throws' } };
  }
}

/** Serialises a value. `guide` (a snapshot node) decides which args each function is called with. */
function serialise(value, here, ctx) {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === undefined) return { $: 'undefined' };
  if (value instanceof RegExp) return { $: 'regex', v: String(value) };
  if (typeof value === 'function') return serialiseFunction(value, here, ctx);
  if (Array.isArray(value)) return value.map((v, i) => serialise(v, ctx.child(here, i), ctx));
  const out = {};
  for (const k of Object.keys(value)) out[k] = serialise(value[k], ctx.child(here, k), ctx);
  return out;
}

function serialiseFunction(fn, here, ctx) {
  const lists = ctx.argsFor(fn, here);
  return { $: 'fn', calls: lists.map((args) => ({ args: args.map(enc), ...call(fn, args) })).map((c) => ({ ...c, out: serialiseOut(c.out) })) };
}

function serialiseOut(out) {
  if (out === undefined) return { $: 'undefined' };
  return out;
}

async function loadCopy() {
  return import('../constants/copy.ts');
}

/** Writes the snapshot: argument lists come from the parameter types, read with the TypeScript compiler. */
async function writeSnapshot() {
  const ts = require('typescript');
  const cfgPath = path.join(root, 'tsconfig.json');
  const cfg = ts.getParsedCommandLineOfConfigFile(cfgPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); } });
  const program = ts.createProgram([COPY_MODULE], cfg.options);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(COPY_MODULE);
  const moduleSymbol = checker.getSymbolAtLocation(source);

  // Type of each export, walked in step with the runtime value.
  const typeOf = new Map();
  for (const sym of checker.getExportsOfModule(moduleSymbol)) typeOf.set(sym.name, checker.getTypeOfSymbolAtLocation(sym, source));
  const childType = (t, key) => {
    if (!t) return undefined;
    if (typeof key === 'number') return checker.getIndexTypeOfType(t, ts.IndexKind.Number);
    const p = t.getProperty(key);
    return p ? checker.getTypeOfSymbolAtLocation(p, source) : undefined;
  };

  const unsampled = [];
  const pathOf = (parent, key) => (parent === '' ? String(key) : `${parent}${typeof key === 'number' ? `[${key}]` : `.${key}`}`);

  const mod = await loadCopy();
  const ctx = {
    child: (here, key) => ({ path: pathOf(here.path, key), type: here.type ? childType(here.type, key) : undefined }),
    argsFor: (fn, here) => {
      if (HAND_ARGS[here.path]) return HAND_ARGS[here.path];
      const sig = here.type && here.type.getCallSignatures()[0];
      if (!sig) {
        unsampled.push(here.path);
        return [];
      }
      try {
        const sets = sig.getParameters().map((p) => {
          const decl = p.valueDeclaration;
          if (decl && decl.dotDotDotToken) throw new Error('rest parameter');
          const optional = !!decl && (!!decl.questionToken || !!decl.initializer);
          return sampleType(ts, checker, checker.getTypeOfSymbolAtLocation(p, source), optional);
        });
        return argLists(sets);
      } catch (e) {
        unsampled.push(`${here.path} (${e.message})`);
        return [];
      }
    },
  };

  const snapshot = {};
  for (const name of Object.keys(mod).sort()) snapshot[name] = serialise(mod[name], { path: name, type: typeOf.get(name) }, ctx);
  if (unsampled.length) {
    console.error('Functions the sampler cannot call (add rows to HAND_ARGS):');
    for (const u of unsampled) console.error(`  ${u}`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
  fs.writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot)}\n`);
  console.log(`wrote ${path.relative(root, SNAPSHOT)}`);
}

/** Calls the current copy with the snapshot's recorded arguments and returns the paths whose output differs. */
async function checkSnapshot() {
  const frozen = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  const mod = await loadCopy();
  const diffs = [];
  let calls = 0;
  let leaves = 0;

  const walk = (expected, actual, p) => {
    if (expected && typeof expected === 'object' && expected.$ === 'fn') {
      if (typeof actual !== 'function') return diffs.push(`${p}: is no longer a function`);
      for (const c of expected.calls) {
        calls++;
        const args = c.args.map(dec);
        const got = serialiseOut(call(actual, args).out);
        if (JSON.stringify(got) !== JSON.stringify(c.out)) diffs.push(`${p}(${JSON.stringify(c.args)}): ${JSON.stringify(c.out)} became ${JSON.stringify(got)}`);
      }
      return;
    }
    if (expected && typeof expected === 'object' && expected.$ === 'regex') {
      leaves++;
      return void (actual instanceof RegExp && String(actual) === expected.v || diffs.push(`${p}: regex changed`));
    }
    if (expected && typeof expected === 'object' && expected.$ === 'undefined') {
      leaves++;
      return void (actual === undefined || diffs.push(`${p}: should be undefined`));
    }
    if (Array.isArray(expected)) {
      if (!Array.isArray(actual) || actual.length !== expected.length) return diffs.push(`${p}: array changed`);
      return expected.forEach((e, i) => walk(e, actual[i], `${p}[${i}]`));
    }
    if (expected && typeof expected === 'object') {
      if (!actual || typeof actual !== 'object') return diffs.push(`${p}: is no longer an object`);
      for (const k of Object.keys(expected)) {
        if (!(k in actual)) diffs.push(`${p}.${k}: missing`);
        else walk(expected[k], actual[k], p ? `${p}.${k}` : k);
      }
      for (const k of Object.keys(actual)) if (!(k in expected)) diffs.push(`${p}.${k}: new key`);
      return;
    }
    leaves++;
    if (expected !== actual) diffs.push(`${p}: ${JSON.stringify(expected)} became ${JSON.stringify(actual)}`);
  };

  const names = Object.keys(frozen);
  for (const n of names) {
    if (!(n in mod)) diffs.push(`${n}: export removed`);
    else walk(frozen[n], mod[n], n);
  }
  for (const n of Object.keys(mod)) if (!(n in frozen)) diffs.push(`${n}: new export (add it to the snapshot only with a deliberate text change)`);
  return { diffs, calls, leaves };
}

// ---------------------------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------------------------

const { flattenCatalog, validSegment } = require('../utils/i18n/catalogs.ts');
const { PLURAL_CATEGORIES } = require('../utils/i18n/pluralRules.ts');
const { placeholderNames } = require('./lib/placeholder-signature.js');
const PLURAL_SUFFIX = new RegExp(`_(${PLURAL_CATEGORIES.join('|')})$`);

/** Flattens one registered tree to { key: text } and collects rule violations. */
function flatten(ns, tree, desc, problems, fixed = []) {
  const flat = Object.create(null);
  const exclusions = new Set(fixed);
  const pluralBases = new Set();
  const pluralKeys = new Set();
  const put = (key, text) => {
    if (key in flat) problems.push(`duplicate key ${key}`);
    flat[key] = text;
  };
  const segment = (k, where) => {
    if (typeof k !== 'string' || !validSegment(k)) problems.push(`${where}: invalid key segment "${k}"`);
    return String(k);
  };
  const walk = (node, trail) => {
    const here = trail.join('.');
    if (exclusions.delete(trail.slice(1).join('.'))) return;
    if (typeof node === 'string') {
      if (/[{}]/.test(node)) problems.push(`${here}: use msg() for named placeholders`);
      return put(here, node);
    }
    if (typeof node === 'number' || typeof node === 'boolean' || node === null || node === undefined) return;
    const info = desc.info(node);
    if (info?.kind === 'plural') {
      if (!info.forms || typeof info.forms !== 'object' || Array.isArray(info.forms)) {
        problems.push(`${here}: expected an object of plural forms`);
        return;
      }
      pluralBases.add(here);
      for (const need of ['one', 'other']) {
        if (!Object.hasOwn(info.forms, need)) problems.push(`${here}: plural has no "${need}" form`);
      }
      const sets = new Set();
      for (const [form, text] of Object.entries(info.forms)) {
        if (!PLURAL_CATEGORIES.includes(form)) {
          problems.push(`${here}: unknown plural form "${form}"`);
          continue;
        }
        const names = placeholderNames(text);
        if (!names) {
          problems.push(`${here}: expected text with well-formed placeholders in "${form}"`);
          continue;
        }
        if (!names.includes('count')) problems.push(`${here}: plural form "${form}" does not use {{count}}`);
        sets.add(names.join(','));
        const key = `${here}_${form}`;
        pluralKeys.add(key);
        put(key, text);
      }
      if (sets.size > 1) problems.push(`${here}: plural forms use different placeholders`);
      return;
    }
    if (info?.kind === 'msg') {
      if (!placeholderNames(info.template)) problems.push(`${here}: malformed message template`);
      else put(here, info.template);
      return;
    }
    if (typeof node === 'function') return; // hand-written function: no catalog entry yet
    if (Array.isArray(node)) {
      const ids = new Set();
      for (const [i, item] of node.entries()) {
        if (typeof item === 'string') {
          problems.push(`${here}[${i}]: an array of strings has no stable key; make each one an object with a "value"`);
          continue;
        }
        if (!item || typeof item !== 'object' || !Object.hasOwn(item, 'value') || typeof item.value !== 'string') {
          problems.push(`${here}[${i}]: array item needs a string "value" to key it (never the index)`);
          continue;
        }
        if (ids.has(item.value)) {
          problems.push(`${here}: duplicate array value "${item.value}"`);
          continue;
        }
        ids.add(item.value);
        const base = [...trail, segment(item.value, `${here}[${i}]`)];
        for (const [k, v] of Object.entries(item)) if (k !== 'value') walk(v, [...base, segment(k, here)]);
      }
      return;
    }
    for (const [k, v] of Object.entries(node)) walk(v, [...trail, segment(k, here)]);
  };
  walk(tree, [segment(ns, 'namespace')]);
  for (const key of exclusions) problems.push(`${ns}: missing fixed key ${key}`);
  for (const key of Object.keys(flat)) {
    const form = PLURAL_SUFFIX.exec(key)?.[0];
    if (!form) continue;
    const base = key.slice(0, -form.length);
    if (base in flat || (pluralBases.has(base) && !pluralKeys.has(key))) {
      problems.push(`${key} collides with ${base}`);
    } else if (form === '_one' && !pluralBases.has(base) && `${base}_other` in flat) {
      problems.push(`${key} and ${base}_other look like plural forms; register them with plural()`);
    }
  }
  return flat;
}

function nest(flat) {
  const out = Object.create(null);
  for (const [key, text] of Object.entries(flat)) {
    const parts = key.split('.');
    let o = out;
    parts.slice(0, -1).forEach((p) => {
      if (typeof o[p] === 'string') throw new Error(`key ${key} sits under the text key ${p}`);
      o = o[p] ??= Object.create(null);
    });
    const leaf = parts[parts.length - 1];
    if (Object.hasOwn(o, leaf)) throw new Error(`text key ${key} would overwrite a catalog object`);
    o[leaf] = text;
  }
  return out;
}

function sameTree(a, b, msgs) {
  if (a === b) return true;
  const ia = msgs.info(a);
  const ib = msgs.info(b);
  if (ia || ib) return JSON.stringify(ia) === JSON.stringify(ib);
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false;
  if (a instanceof RegExp) return String(a) === String(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameTree(a[k], b[k], msgs));
}

/** Check the source while overwritten properties and erased message types are still visible. */
function checkCopySource(file, text, problems) {
  const ts = require('typescript');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  for (const diagnostic of source.parseDiagnostics) {
    const line = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1;
    problems.push(`${file}:${line}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`);
  }
  if (source.parseDiagnostics.length) return;

  const bindings = new Map();
  const namespaces = new Map();
  const constants = new Map();
  const knownHelper = (module, name) => module === 'defineCopy' ? name === 'defineCopy' :
    module === 'messages' && (name === 'msg' || name === 'plural');
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = /\bi18n\/(defineCopy|messages)\.ts$/.exec(statement.moduleSpecifier.text)?.[1];
      const imports = statement.importClause?.namedBindings;
      if (!module || !imports || statement.importClause.isTypeOnly) continue;
      if (ts.isNamespaceImport(imports)) namespaces.set(imports.name.text, module);
      else for (const item of imports.elements) {
        const name = (item.propertyName ?? item.name).text;
        if (!item.isTypeOnly && knownHelper(module, name)) bindings.set(item.name.text, name);
      }
    } else if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (initializer && ts.isIdentifier(name)) constants.set(name.text, initializer);
      }
    }
  }

  const report = (node, message) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    problems.push(`${file}:${line}: ${message}`);
  };
  const unwrap = (node) => {
    while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node))) {
      node = node.expression;
    }
    return node;
  };
  const resolve = (node) => {
    const seen = new Set();
    node = unwrap(node);
    while (node && ts.isIdentifier(node) && constants.has(node.text) && !seen.has(node.text)) {
      seen.add(node.text);
      node = unwrap(constants.get(node.text));
    }
    return node;
  };
  const callKind = (node) => {
    if (!ts.isCallExpression(node)) return undefined;
    const callee = unwrap(node.expression);
    if (ts.isIdentifier(callee)) return bindings.get(callee.text);
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) &&
        knownHelper(namespaces.get(callee.expression.text), callee.name.text)) return callee.name.text;
    return undefined;
  };
  const keyOf = (name) => {
    if (ts.isComputedPropertyName(name)) {
      const key = resolve(name.expression);
      return ts.isStringLiteralLike(key) || ts.isNumericLiteral(key) ? key.text : undefined;
    }
    return name.text;
  };
  const registered = new Set();
  const treeStack = new Set();
  const walkObject = (object, keys = new Set()) => {
    for (const member of object.properties) {
      if (ts.isSpreadAssignment(member)) {
        const spread = resolve(member.expression);
        if (ts.isObjectLiteralExpression(spread) && !treeStack.has(spread)) walkTree(spread, keys);
        else report(member, 'cannot check copy keys in this object spread');
        continue;
      }
      const key = keyOf(member.name);
      if (key === undefined) report(member, 'copy property needs a literal key');
      else if (key === '__proto__') report(member, 'unsafe copy property "__proto__"');
      else if (keys.has(key)) report(member, `duplicate copy property "${key}"`);
      keys.add(key);
      if (ts.isPropertyAssignment(member)) walkTree(member.initializer);
      if (ts.isShorthandPropertyAssignment(member)) walkTree(member.name);
    }
  };
  const walkTree = (expression, keys) => {
    const node = resolve(expression);
    if (!node || treeStack.has(node)) return;
    treeStack.add(node);
    if (ts.isObjectLiteralExpression(node)) walkObject(node, keys);
    else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) walkTree(ts.isSpreadElement(item) ? item.expression : item);
    } else {
      const kind = callKind(node);
      if (kind === 'msg' || kind === 'plural') {
        registered.add(node);
        if (kind === 'plural') walkTree(node.arguments[0]);
      }
    }
    treeStack.delete(node);
  };
  const runsOnImport = (call) => {
    let expression = call;
    let parent = expression.parent;
    while (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent) ||
           ts.isTypeAssertionExpression(parent) || ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) {
      expression = parent;
      parent = expression.parent;
    }
    return (ts.isExpressionStatement(parent) && ts.isSourceFile(parent.parent)) ||
      (ts.isVariableDeclaration(parent) && parent.initializer === expression &&
        ts.isVariableStatement(parent.parent.parent) && ts.isSourceFile(parent.parent.parent.parent));
  };
  const messages = [];
  const visit = (node) => {
    const kind = callKind(node);
    if (kind === 'defineCopy') {
      if (runsOnImport(node)) walkTree(node.arguments[1]);
      else report(node, 'defineCopy() must register its tree at module scope');
    }
    if (kind === 'msg' || kind === 'plural') messages.push([node, kind]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const [node, kind] of messages) {
    if (!registered.has(node)) {
      report(node, `${kind}() must be stored in a defineCopy tree`);
      continue;
    }
    if (kind !== 'msg') continue;
    const template = unwrap(node.arguments[0]);
    const type = node.typeArguments?.[0];
    const declared = type && ts.isTypeLiteralNode(type) ? type.members.map((m) =>
      ts.isPropertySignature(m) && !m.questionToken && !ts.isComputedPropertyName(m.name) ? m.name.text : null) : [];
    const names = placeholderNames(template && ts.isStringLiteralLike(template) ? template.text : null);
    if (node.arguments.length !== 1 || node.typeArguments?.length !== 1 || !names ||
        !declared.length || declared.length !== names.length ||
        declared.sort().some((key, i) => key !== names[i] || !validSegment(key))) {
      report(node, 'msg needs a literal template and an inline type with exactly its named placeholders');
    }
  }
}

/** Load only copy modules, keeping React and native code out of the Node exporter. */
function copyFiles(problems) {
  const found = [];
  const scan = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const relative = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (relative !== 'utils/i18n' && relative !== 'utils/assistant') scan(relative);
      } else if (/^([A-Za-z0-9]*Copy|copy)\.ts$/.test(e.name)) {
        const file = path.join(root, relative);
        const text = fs.readFileSync(file, 'utf8');
        if (/\bdefineCopy\b/.test(text)) {
          checkCopySource(relative, text, problems);
          found.push(file);
        }
      }
    }
  };
  scan('constants');
  scan('utils');
  return found;
}

async function build(copyModules) {
  const problems = [];
  const trees = new Map();
  const reg = await import('../utils/i18n/defineCopy.ts');
  reg.collectCopy((name, source) => {
    if (trees.has(name)) problems.push(`duplicate namespace "${name}"`);
    trees.set(name, source);
  });
  for (const f of copyModules) await import(f);
  if (!trees.size) problems.push('no English copy trees registered');
  const msgs = await import('../utils/i18n/messages.ts');
  const flat = {};
  const localised = [];
  for (const [ns, { tree, fixed }] of [...trees].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const own = flatten(ns, tree, msgs, problems, fixed);
    Object.assign(flat, own);
    localised.push([ns, tree, fixed]);
  }
  if (problems.length) return { catalog: {}, flat, problems };
  const catalog = nest(flat);
  const fromJson = flattenCatalog(catalog);
  // The walk that swaps in a catalog must use the same keys as this export: feeding it the English catalog has to give the tree back.
  for (const [ns, tree, fixed] of localised) {
    if (!sameTree(tree, reg.localise(ns, tree, fromJson, fixed), msgs)) problems.push(`${ns}: defineCopy's keys do not match the exported keys`);
  }
  return { catalog, flat, problems };
}

function checkUnknownCliFlag(eq) {
  const { spawnSync } = require('node:child_process');
  const { tmpdir } = require('node:os');
  const fixture = fs.mkdtempSync(path.join(tmpdir(), 'maglev-catalog-test-'));
  try {
    const script = path.join(fixture, 'scripts', 'export-catalog.js');
    const catalog = path.join(fixture, 'locales', 'en.json');
    fs.mkdirSync(path.dirname(script));
    fs.mkdirSync(path.dirname(catalog));
    fs.copyFileSync(__filename, script);
    for (const dir of ['constants', 'utils', 'node_modules', 'scripts/lib']) {
      fs.symlinkSync(path.join(root, dir), path.join(fixture, dir), 'junction');
    }
    const before = '{}\n';
    fs.writeFileSync(catalog, before);
    const result = spawnSync(process.execPath, [script, '--moved-from', 'origin/dev'], { encoding: 'utf8' });
    if (result.error) throw result.error;
    eq('unknown CLI flag exits with an error', result.status, 1);
    eq('unknown CLI flag is named', result.stderr.includes('Unknown argument "--moved-from"'), true);
    eq('unknown CLI flag leaves the catalog untouched', fs.readFileSync(catalog, 'utf8') === before, true);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

/** The layer's own behaviour: interpolation, plural pick, locale tags, and the catalog walk with a made-up language. */
async function layerChecks(fail, catalog) {
  const { msg, plural } = await import('../utils/i18n/messages.ts');
  const { interpolate, pickPlural } = await import('../utils/i18n/format.ts');
  const { pluralCategory } = await import('../utils/i18n/pluralRules.ts');
  const { normaliseLocaleTag, pickCatalogLocale, uiLocale, formatLocale } = await import('../utils/i18n/locale.ts');
  const { localise } = await import('../utils/i18n/defineCopy.ts');
  const eq = (name, got, want) => JSON.stringify(got) === JSON.stringify(want) || fail(`layer: ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

  const defaultImports = "import { defineCopy } from '../i18n/defineCopy.ts'; import { msg, plural } from '../i18n/messages.ts';";
  const sourceChecks = (s, imports = defaultImports) => {
    const errors = [];
    checkCopySource('sample.ts', imports + s, errors);
    return errors.length;
  };
  const messageChecks = (s) => sourceChecks(`defineCopy('sample', { body: ${s} })`);
  eq('matching message arguments', messageChecks("msg<{ count: number; label: string }>('{{label}} {{count}} {{label}}')"), 0);
  eq('missing message argument', messageChecks("msg<{ count: number }>('{{n}}')"), 1);
  eq('unused message argument', messageChecks("msg<{ label: string; n: number }>('{{label}}')"), 1);
  eq('untyped message argument', messageChecks("msg('Hi {{name}}')"), 1);
  eq('a quoted property cannot declare two parameters', messageChecks("msg<{ 'first,last': string }>('{{first}} {{last}}')"), 1);
  eq('malformed placeholders', messageChecks("msg<{ n: number }>('Hi {{n}} {{bad-name}}')"), 1);
  eq('same names in separate objects are valid', sourceChecks("defineCopy('x', { a: { title: 'A' }, b: { title: 'B' } })"), 0);
  eq('duplicate properties before evaluation', sourceChecks("defineCopy('x', { a: { title: 'A', ['title']: 'B' } })"), 1);
  eq('duplicate array object properties before evaluation', sourceChecks("defineCopy('x', { a: [{ value: 'v', title: 'A', title: 'B' }] })"), 1);
  eq('duplicate keys from an inline spread', sourceChecks("defineCopy('x', { ...{ title: 'A' }, title: 'B' })"), 1);
  eq('duplicate plural forms before evaluation', sourceChecks("defineCopy('x', { a: plural({ one: '{{count}}', one: '{{count}} A', other: '{{count}} B' }) })"), 1);
  eq('message built inside callback is not registered',
    sourceChecks("defineCopy('x', { a: (name: string) => msg<{ name: string }>('Hi {{name}}')({ name }) })"), 1);
  eq('plural built inside callback is not registered',
    sourceChecks("defineCopy('x', { a: (count: number) => plural({ one: '{{count}}', other: '{{count}}' })(count) })"), 1);
  eq('a tree built inside a callback is not registered',
    sourceChecks("export const make = () => defineCopy('x', { body: 'Hi' })"), 1);
  eq('duplicate imported helper alias is checked',
    sourceChecks("copy('x', { body: 'A', body: 'B' })", "import { defineCopy as copy } from '../i18n/defineCopy.ts';"), 1);
  eq('namespaced helper is checked', sourceChecks("defineCopy('x', { body: words.msg<{ name: string }>('Hi {{who}}') })",
    "import { defineCopy } from '../i18n/defineCopy.ts'; import * as words from '../i18n/messages.ts';"), 1);
  eq('duplicate keys in a local copy object are checked', sourceChecks("const tree = { label: 'A', label: 'B' }; defineCopy('x', tree)"), 1);
  eq('known local copy keys are allowed in spreads and computed properties',
    sourceChecks("const parts = { title: 'A' }; const key = 'body'; defineCopy('x', { ...parts, [key]: 'B' })"), 0);
  eq('a dynamic copy property cannot hide a duplicate', sourceChecks("defineCopy('x', { [Date.now()]: 'A' })"), 1);
  const { queueCopy } = await loadCopy();
  const queue = catalog.queue;
  eq('queue exports a singular form', queue.startAllLabel_one?.replace('{{count}}', '1'), queueCopy.startAllLabel(1));
  eq('queue exports a plural form', queue.startAllLabel_other?.replace('{{count}}', '2'), queueCopy.startAllLabel(2));
  eq('queue can substitute both forms', [1, 2].map((n) => localise('queue', queueCopy, {
    'queue.startAllLabel_one': 'Single {{count}}',
    'queue.startAllLabel_other': 'Multiple {{count}}',
  }).startAllLabel(n)), ['Single 1', 'Multiple 2']);
  eq('interpolate', interpolate('Adding {{at}} of {{total}}…', { at: 2, total: 5 }), 'Adding 2 of 5…');
  eq('interpolate keeps a missing name', interpolate('Hi {{who}}', {}), 'Hi {{who}}');
  eq('interpolate with spaces', interpolate('{{ n }} MB', { n: 3 }), '3 MB');
  eq('plural en 1', pluralCategory('en', 1), 'one');
  eq('plural en 0/2/1.5', [0, 2, 1.5].map((n) => pluralCategory('en-US', n)), ['other', 'other', 'other']);
  eq('plural unknown language', pluralCategory('xx', 1), 'other');
  eq('pickPlural falls back to other', pickPlural({ other: 'o' }, 'few'), 'o');
  const download = plural({ one: 'Download {{count}} video', other: 'Download {{count}} videos' });
  eq('plural fn', [download(1), download(3)], ['Download 1 video', 'Download 3 videos']);
  eq('msg fn', msg('Added {{name}}.')({ name: 'a.mkv' }), 'Added a.mkv.');
  eq('tag _ and -u-', normaliseLocaleTag('en_US'), 'en-US');
  eq('tag extension dropped', normaliseLocaleTag('ko-KR-u-ca-gregory'), 'ko-KR');
  eq('tag empty/garbage/non-string', [normaliseLocaleTag(''), normaliseLocaleTag('!!'), normaliseLocaleTag(undefined)], ['en', 'en', 'en']);
  eq('catalog pick', [pickCatalogLocale('fr-FR'), pickCatalogLocale('en-GB'), pickCatalogLocale('es-MX', ['en', 'es'])], ['en', 'en', 'es']);
  eq('phase 1 locale', [uiLocale(), formatLocale()], ['en', 'en-US']);

  const tree = { a: { t: 'Hello', n: 3, list: [{ value: 'x', title: 'X', description: 'Ex' }], fn: () => 'raw' }, m: msg('Hi {{name}}'), p: plural({ one: '{{count}} cat', other: '{{count}} cats' }) };
  const es = { 'ns.a.t': 'Hola', 'ns.a.list.x.title': 'Equis', 'ns.m': 'Hola {{name}}', 'ns.p_one': '{{count}} gato' };
  const parsed = flattenCatalog(JSON.parse(JSON.stringify(nest(es))));
  eq('nested catalog round-trip', parsed, es);
  const nestingCollision = (flat) => {
    try {
      nest(flat);
      return false;
    } catch {
      return true;
    }
  };
  eq('text key above nested copy is refused', nestingCollision({ 'ns.p_one': 'One', 'ns.p_one.label': 'Label' }), true);
  eq('text key cannot overwrite a nested object', nestingCollision({ 'ns.p_one.label': 'Label', 'ns.p_one': 'One' }), true);
  const out = localise('ns', tree, parsed);
  eq('fixed data never translated', localise('ns', { a: 'Log.zip' }, { 'ns.a': 'Wrong' }, ['a']), { a: 'Log.zip' });
  eq('plain strings fall back for blank text', localise('ns', { m: 'Hi' }, { 'ns.m': ' ' }), { m: 'Hi' });
  eq('untrusted parameter names leave no inherited values', interpolate('{{constructor}}', {}), '{{constructor}}');
  eq('localise leaf, array by value, number, function', [out.a.t, out.a.n, out.a.list[0], out.a.fn()], ['Hola', 3, { value: 'x', title: 'Equis', description: 'Ex' }, 'raw']);
  eq('localise msg', out.m({ name: 'Ana' }), 'Hola Ana');
  eq('localise plural falls back per form', [out.p(1), out.p(2)], ['1 gato', '2 cats']);
  eq('localise leaves the source alone', tree.a.t, 'Hello');
  const rules = async (t, fixed) => {
    const problems = [];
    flatten('ns', t, await import('../utils/i18n/messages.ts'), problems, fixed);
    return problems.length;
  };
  eq('good tree has no problems', await rules({ a: 'x', p: plural({ one: '{{count}} a', other: '{{count}} b' }), l: [{ value: 'v', t: 'T' }] }), 0);
  eq('empty segment is refused', await rules({ '': 'Text' }), 1);
  eq('unsafe segment is refused', await rules({ constructor: 'Text' }), 1);
  eq('duplicate array values with different fields are refused', await rules({ l: [{ value: 'v', a: 'a' }, { value: 'v', b: 'b' }] }), 1);
  eq('array of strings is refused', await rules({ l: ['a'] }), 1);
  eq('array item without value is refused', await rules({ l: [{ t: 'a' }] }), 1);
  eq('numeric array value is refused', await rules({ l: [{ value: 1, t: 'a' }] }), 1);
  eq('sparse array item without a value is refused', await rules({ l: Array(1) }), 1);
  eq('an inherited value cannot key an array item', await rules({ l: [Object.create({ value: 'v' })] }), 1);
  eq('malformed run-time msg is refused', await rules({ m: msg('Hi {{bad-name}}') }), 1);
  eq('unknown plural category is refused', await rules({ p: plural({ one: '{{count}}', other: '{{count}}', manyy: '{{count}}' }) }), 1);
  eq('non-text plural form is refused', await rules({ p: plural({ one: '{{count}}', other: '{{count}}', few: 3 }) }), 1);
  eq('dot in a key is refused', await rules({ 'a.b': 'x' }), 1);
  eq('plural without count is refused', await rules({ p: plural({ one: 'a', other: 'b' }) }), 2);
  eq('plural forms with other placeholders are refused', await rules({ p: plural({ one: '{{count}} {{x}}', other: '{{count}}' }) }), 1);
  eq('plural forms can reorder and repeat named placeholders',
    await rules({ p: plural({ one: '{{count}} {{name}} {{count}}', other: '{{name}} {{count}}' }) }), 0);
  eq('plain key beside a plural suffix is refused', await rules({ p: plural({ one: '{{count}}', other: '{{count}}' }), p_one: 'x' }), 1);
  eq('plain key colliding with an optional plural form is refused', await rules({ p: plural({ one: '{{count}}', other: '{{count}}' }), p_few: 'x' }), 1);
  eq('separate keys masquerading as forms are refused', await rules({ p_one: 'X', p_other: 'Y' }), 1);
  eq('a standalone key with a plural-like suffix is valid', await rules({ p_other: 'Y' }), 0);
  eq('duplicate array values are refused', await rules({ l: [{ value: 'v', t: 'a' }, { value: 'v', t: 'b' }] }), 1);
  eq('catalog omits preview data', await rules({ l: ['sample.zip'] }, ['l']), 0);
  eq('localise with an empty catalog is English', localise('ns', tree, {}).a.t, 'Hello');
  checkUnknownCliFlag(eq);
}

const sortedJson = (o) => `${JSON.stringify(o, null, 2)}\n`;

async function main() {
  const args = process.argv.slice(2);
  const flags = ['--check', '--check-snapshot', '--write-snapshot'];
  const unknown = args.find((arg) => !flags.includes(arg));
  if (unknown !== undefined) {
    console.error(`Unknown argument ${JSON.stringify(unknown)}. Supported flags are ${flags.join(', ')}.`);
    process.exitCode = 1;
    return;
  }

  const preflight = [];
  const copyModules = copyFiles(preflight);
  if (preflight.length) {
    for (const problem of preflight) console.error(`  FAIL ${problem}`);
    process.exitCode = 1;
    return;
  }
  if (args.includes('--write-snapshot')) return writeSnapshot();

  const { catalog, flat, problems } = await build(copyModules);
  const text = sortedJson(catalog);
  const check = args.includes('--check') || args.includes('--check-snapshot');
  let failed = 0;
  const fail = (m) => {
    failed++;
    console.error(`  FAIL ${m}`);
  };

  if (problems.length) {
    problems.forEach(fail);
    process.exit(1);
  }
  if (!check) {
    fs.mkdirSync(path.dirname(CATALOG), { recursive: true });
    fs.writeFileSync(CATALOG, text);
    console.log(`wrote ${path.relative(root, CATALOG)} (${Object.keys(flat).length} keys)`);
    return;
  }

  const committed = fs.existsSync(CATALOG) ? fs.readFileSync(CATALOG, 'utf8') : '';
  if (committed !== text) {
    let old = {};
    try {
      old = JSON.parse(committed || '{}');
    } catch {}
    const oldFlat = flattenCatalog(old);
    const gone = Object.keys(oldFlat).filter((k) => !(k in flat));
    if (gone.length) console.error(`  keys that disappeared from locales/en.json:\n${gone.map((k) => `    ${k}`).join('\n')}`);
    fail('locales/en.json is stale (run: node scripts/export-catalog.js)');
  } else console.log(`  ok   locales/en.json matches the copy files (${Object.keys(flat).length} keys)`);

  const before = failed;
  await layerChecks(fail, catalog);
  if (failed === before) console.log('  ok   locale layer behaves (interpolation, plurals, locale tags, catalog walk)');

  if (args.includes('--check-snapshot')) {
    const snap = await checkSnapshot();
    if (snap.diffs.length) snap.diffs.slice(0, 40).forEach((d) => fail(`English changed: ${d}`));
    else console.log(`  ok   English output matches the frozen snapshot (${snap.leaves} values, ${snap.calls} function calls)`);
  }

  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
