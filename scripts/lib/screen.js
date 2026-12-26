// Runs one screen file without a phone, for tests of what a person sees and what a tap calls. Only what the password pages
// use of React: state, refs, effects and memos, with every component of another file standing in as its own name.

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

const compile = (file) => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../..', file), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;

// modules: what each import gives, by the last part of its path, or { file } for the real one, which then runs on the same
// React. A name that isn't given fails the test.
function screen(file, { modules, name = 'default', props = {} }) {
  let live = new Map(), seen, now = null, dirty = false, drawing = false, waiting = [], closed = false;
  const slot = (make) => now.slots[now.at++] ?? (now.slots[now.at - 1] = make());
  const useMemo = (make, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.deps = deps; s.v = make(); } return s.v; };
  const React = {
    Fragment: 'Fragment',
    createElement: (type, given, ...kids) => ({ element: true, type, key: given?.key, props: { ...given, ...(kids.length ? { children: kids } : {}) } }),
    useState: (first) => {
      const s = slot(() => {
        const c = { v: typeof first === 'function' ? first() : first };
        c.set = (next) => { const v = typeof next === 'function' ? next(c.v) : next; if (!Object.is(v, c.v)) { c.v = v; dirty = true; draw(); } };
        return c;
      });
      return [s.v, s.set];
    },
    useRef: (first) => slot(() => ({ current: first })),
    useMemo,
    useCallback: (fn, deps) => useMemo(() => fn, deps),
    useEffect: (run, deps) => { const s = slot(() => ({ effect: true })); if (!deps || !same(s.deps, deps)) waiting.push(() => { s.deps = deps; s.stop?.(); s.stop = run() || undefined; }); },
  };
  React.default = React;
  const out = {};
  const load = (from) => {
    if (from === 'react') return React;
    const last = from.split('/').pop();
    if (!(last in modules)) throw new Error(file + ' needs ' + from);
    return 'file' in modules[last] ? run(modules[last].file) : modules[last];
  };
  const run = (from, into = {}) => { new Function('require', 'exports', compile(from))(load, into); return into; };
  run(file, out);

  let found = [];
  const walk = (node, at) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, at + '/' + (n?.key ?? i)));
    if (!node?.element) return;
    if (typeof node.type === 'function') {
      const id = at + ':' + node.type.name;
      const mine = live.get(id) ?? { slots: [] };
      seen.set(id, mine);
      const before = now;
      now = mine;
      mine.at = 0;
      const drawn = node.type(node.props);
      now = before;
      return walk(drawn, id);
    }
    found.push(node);
    // A footer or the buttons of a dialog come as other props than children.
    for (const [k, v] of Object.entries(node.props)) if (v && typeof v === 'object') walk(v, at + '/' + String(node.type) + '.' + k);
  };
  const end = (c) => c.slots.forEach((s) => s.effect && s.stop?.());
  function draw() {
    if (drawing || closed) return;
    drawing = true;
    for (let i = 0; dirty; i++) {
      if (i > 30) throw new Error(file + ' never settles');
      dirty = false;
      found = [];
      seen = new Map();
      walk({ element: true, type: out[name], props }, '');
      for (const [id, c] of live) if (!seen.has(id)) end(c);
      live = seen;
      const runs = waiting;
      waiting = [];
      runs.forEach((run) => run());
    }
    drawing = false;
  }
  dirty = true;
  draw();
  const all = (type, more = {}) => found.filter((n) => n.type === type && Object.entries(more).every(([k, v]) => n.props[k] === v));
  return {
    all,
    one: (type, more) => {
      const [n, second] = all(type, more);
      if (!n || second) throw new Error((n ? 'more than one ' : 'no ') + type + ' ' + JSON.stringify(more ?? {}));
      return n.props;
    },
    /** The screen around it gives it other props. */
    gets: (more) => { props = { ...props, ...more }; dirty = true; draw(); },
    close: () => { closed = true; live.forEach(end); },
  };
}

/** Lets every answer that is ready arrive. */
const settle = () => new Promise((done) => setImmediate(() => setImmediate(done)));

module.exports = { screen, settle };
