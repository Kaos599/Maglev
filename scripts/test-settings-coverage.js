#!/usr/bin/env node
// Settings search coverage: every user-facing setting row on a Settings page has a
// utils/settingsIndex.ts entry on that page, and every entry points at a row that exists.
// Rule: anything added to Settings must be searchable (AGENTS.md section 4, rule 7).
// ListRow, ChipGroup, SliderSetting and SectionHeader wrap themselves in FocusAnchor by title, so a matching
// entry is all a row needs. Needs Node 22.18+ (imports the TypeScript files directly).

process.removeAllListeners("warning");

const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const ts = require("typescript");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { registerHooks } = require("node:module");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const usingTestCatalog = process.argv.includes("--localised");

// A few distinct values exercise actual module wiring without enabling a shipping locale.
if (usingTestCatalog) {
  const fixture = {
    "settingsB.settings.sections.general": "通用",
    "appLanguage.label": "语言",
    "appLanguage.options.system.label": "手机语言",
    "subtitleSettings.languages.title": "语言",
    "settingsA.interface.appearance": "Pruebas de apariencia",
    "settingsIndex.keywords.appearance-language": "preferencia lingüística | localización",
    "settingsIndex.lead.subtitles-languages": "语言 | 英语 | 手机语言",
    "settingsIndex.lead.appearance-language": "idioma experimental",
  };
  const catalogUrl = pathToFileURL(path.join(root, "utils/i18n/catalogs.ts")).href;
  const draftsUrl = pathToFileURL(path.join(root, "utils/i18n/draftCatalogs.ts")).href;
  registerHooks({
    load(url, context, nextLoad) {
      // Exercise translated search against the PR picker with every draft available.
      if (url === draftsUrl) return nextLoad(url.replace("draftCatalogs.ts", "draftCatalogs.pr.ts"), context);
      if (url !== catalogUrl) return nextLoad(url, context);
      const source = read("utils/i18n/catalogs.ts");
      assert.ok(source.includes("return null;"), "update the in-memory catalog fixture when the resolver changes");
      return {
        format: "module-typescript",
        shortCircuit: true,
        source: source.replace("return null;", `return ${JSON.stringify(fixture)};`),
      };
    },
  });
}

// Rows that are not settings. Keyed "page: title". Keep short, one reason each.
const ALLOW = {
  "language: label": "each language is an option of the single indexed Language setting, checked by test-app-language",
  // Read-only values, not controls.
  "feeds: Last checked": "feed status, read-only",
  "feeds: Added so far": "feed status, read-only",
  "feeds: Waiting to be added": "feed status, read-only",
  "updates: Updates": "info line shown when another app manages updates",
  "about: Release notes": "link to the What's new page, which is indexed there",
  "debrid: DEBRID_NAMES[service]": "one row per service, each indexed by name (debrid-torbox, debrid-alldebrid, debrid-realdebrid, debrid-offcloud, debrid-premiumize)",
  "debrid: DEBRID_NAMES[id]": "one row per connected service in the picker sheet, found through the Default for new torrents entry",
  "passwords-entry: Use the previous password": "action on one saved password, found through Saved passwords",
  "passwords-saved: hostText(item.origin)": "one row per saved password",
  "passwords-never: hostText(item)": "one row per site, found through Sites that never ask",
  "passwords-import: s.title": "one row per app a file can come from, found through Import passwords",
  "passwords: Undo the last import": "shown only while an import can be undone, beside Import passwords",
  // Per-item or computed titles (no fixed text to look up).
  "saved-folders: labels[i]": "one row per folder the person saved, named after the folder; the page itself is indexed as Saved folders",
  "about: updateCopy.available(version)": "status row built from the new version number",
  "updates: updateCopy.available((info?.version ?? newerManaged?.version) as string)": "status row built from the new version number",
  "about: l.title": "list of project links",
  "about: copy.sponsors.title": "option inside the Support Maglev sheet, found through the Support Maglev entry",
  "about: copy.kofi.title": "option inside the Support Maglev sheet, found through the Support Maglev entry",
  "about: upi.title": "option inside the Support Maglev sheet, found through the Support Maglev entry",
  "licenses: l.name": "one row per open-source licence",
  "subtitle-languages: phoneLanguageLabel()": "the phone's own language, a fixed first row of the list",
  "subtitle-languages: l.name": "one row per language in the add list, indexed as 'All languages'",
  "browser-blocklists: c.regions.count(regions.length)": "the Regions row that opens the regional lists, indexed as 'Regions'",
  "scheduling: settingsBCopy.scheduling.ruleTitle({ start: r.start, end: r.end, action: actionLabel(r) })": "one row per schedule rule",
  "feeds: r.name || settingsACopy.feeds.untitledRule": "one row per feed rule",
  "browser-site-list: Add": "adds a new site to the already indexed site settings list",
  "watch: w.paused ? `${w.query} · ${watchCopy.paused}` : w.query": "one row per watched title",
  // Shown only while Download right away is on and notifications are off; search lands on When you share a link.
  "video-sites: Turn on notifications": "a fix-it row under the share setting's caption, found through When you share a link",
  // The imported cookies file: a status line that exists only after an import, found through its parent row.
  "video-sites-sign-in: Cookies file": "only after an import; search lands on Other ways to sign in",
  // Fixed choice lists whose options are each indexed (the stale check keeps them honest).
  "backup: copy.parts[part]": "restore parts, indexed as 'What to restore' entries",
  "search-providers: CATEGORY_LABEL[c]": "category choices indexed through Show sources for",
  "browser-blocking: c.title": "pop-up choices, indexed as Ask, Block, Allow",
  "browser-site-rules: to": "a destination entered by the user",
  "browser-site-rules: Add destination": "per-site action, indexed through the shared site manager",
  "browser-site-rules: Pop-ups": "per-site choice, indexed through the shared site manager",
  "browser-site-rules: Block automatic redirects": "per-site choice, indexed through the shared site manager",
  "browser-site-rules: Allow cookies from other sites": "per-site choice, indexed through the shared site manager",
  "browser-privacy: copy.ranges[r]": "time ranges inside the Clear data sheet",
  "storage: folders[id]": "seven configurable type folder rows under Type folders, indexed by 'Type folders'",
  "subtitles: osStatus.title": "always-visible Add OpenSubtitles / OpenSubtitles row wrapped in FocusAnchor('OpenSubtitles')",
};
// Row component props that hold a user-facing label.
const LABEL_PROP = { ListRow: "title", ChipGroup: "label", SliderSetting: "label" };

const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Reads the JSX element starting at `start` (index of '<') and returns its attribute text. */
function elementProps(src, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\" && quote !== "`") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth === 0 && (c === ">" || (c === "/" && src[i + 1] === ">")) && src[i - 1] !== "=") {
      return src.slice(start, i);
    }
  }
  return src.slice(start);
}

/** Value text of attribute `name` inside an element's props text, or null. */
function attrValue(props, name) {
  const m = new RegExp(`\\s${name}=`).exec(props);
  if (!m) return null;
  let i = m.index + m[0].length;
  const c = props[i];
  if (c === '"' || c === "'") return { kind: "str", text: props.slice(i + 1, props.indexOf(c, i + 1)) };
  if (c !== "{") return null;
  let depth = 0;
  let quote = null;
  for (let j = i; j < props.length; j++) {
    const d = props[j];
    if (quote) {
      if (d === "\\" && quote !== "`") j++;
      else if (d === quote) quote = null;
      continue;
    }
    if (d === '"' || d === "'" || d === "`") quote = d;
    else if (d === "{") depth++;
    else if (d === "}" && --depth === 0) return { kind: "expr", text: props.slice(i + 1, j).trim() };
  }
  return null;
}

async function main() {
  // Every constants/*.ts module a page imports copy from, by file name.
  const mods = {};
  for (const f of fs.readdirSync(path.join(root, "constants")).filter((f) => f.endsWith(".ts"))) {
    const name = f.replace(/\.ts$/, "");
    try {
      mods[name] = await import(pathToFileURL(path.join(root, "constants", f)).href);
    } catch {
      // The module imports a component or other file Node cannot load: drop the imports, stub their names.
      let src = read(`constants/${f}`);
      let stubs = "";
      src = src.replace(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*['"];?/g, (_m, names) => {
        stubs += names.split(",").map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean).map((n) => `const ${n} = '';`).join("");
        return "";
      });
      try {
        const js = require("module").stripTypeScriptTypes(stubs + src);
        mods[name] = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
      } catch {} // not a copy module (for example haptics)
    }
  }
  mods["subtitles/copy"] = await import(pathToFileURL(path.join(root, "utils/subtitles/copy.ts")).href);
  const IMPORT_RE = /import\s*\{([^}]+)\}\s*from\s*['"][^'"]*(?:constants\/(\w+)|utils\/(subtitles\/copy))(?:\.ts)?['"]/g;
  const importedBindings = (src) => {
    const values = new Map();
    for (const im of src.matchAll(IMPORT_RE)) {
      for (const part of im[1].split(",")) {
        const [name, alias] = part.trim().split(/\s+as\s+/);
        if (name && mods[im[2] ?? im[3]]?.[name] !== undefined) values.set(alias || name, mods[im[2] ?? im[3]][name]);
      }
    }
    return values;
  };
  const { SETTINGS_INDEX, searchSettings } = await import(pathToFileURL(path.join(root, "utils/settingsIndex.ts")).href);
  const { pickAnchor, rowKey } = await import(pathToFileURL(path.join(root, "components/settings/settingsFocusMatch.ts")).href);
  assert.equal(new Set(SETTINGS_INDEX.map(({ id }) => id)).size, SETTINGS_INDEX.length, "Settings search IDs must be unique");
  for (const entry of SETTINGS_INDEX) {
    assert.ok(entry.title?.length && entry.pageTitle?.length, `Settings search entry '${entry.id}' needs resolved labels`);
  }

  const pages = fs.readdirSync(path.join(root, "app/settings")).filter((f) => f.endsWith(".tsx")).map((f) => f.replace(/\.tsx$/, ""));
  const errors = [];

  /** Files that render rows for a page: the page and the components it renders (two levels of imports). */
  const SKIP = /components\/(ui\/|settings\/(SettingsParts|SettingsSearch|settingsFocus))/;
  const filesFor = (page) => {
    const files = [`app/settings/${page}.tsx`];
    const rel = (from, spec) => {
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
      return ["tsx", "ts"].map((x) => `${base}.${x}`).find((f) => fs.existsSync(path.join(root, f)));
    };
    const depth = { [files[0]]: 0 };
    for (let i = 0; i < files.length; i++) {
      if (depth[files[i]] >= 2) continue;
      for (const m of read(files[i]).matchAll(/from\s+['"](\.[^'"]*components\/[^'"]+)['"]/g)) {
        const f = rel(files[i], m[1]);
        if (!f || !f.endsWith(".tsx") || SKIP.test(f) || files.includes(f)) continue;
        depth[f] = depth[files[i]] + 1;
        files.push(f);
      }
    }
    return files;
  };

  /** Resolve imported copy and local aliases without running the React Native screen. */
  const scope = (file, src) => {
    const values = importedBindings(src);
    const ast = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const evalCopy = (expr) => {
      if (!expr) return undefined;
      if (ts.isStringLiteralLike(expr)) return expr.text;
      if (ts.isIdentifier(expr)) return values.get(expr.text);
      if (ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr) || ts.isSatisfiesExpression(expr)) {
        return evalCopy(expr.expression);
      }
      if (ts.isPropertyAccessExpression(expr)) return evalCopy(expr.expression)?.[expr.name.text];
      if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) {
        return evalCopy(expr.expression)?.[expr.argumentExpression.text];
      }
      if (ts.isObjectLiteralExpression(expr)) {
        return Object.fromEntries(expr.properties.flatMap((prop) => {
          if (ts.isPropertyAssignment(prop)) return [[prop.name.getText(ast).replace(/^['"]|['"]$/g, ""), evalCopy(prop.initializer)]];
          if (ts.isShorthandPropertyAssignment(prop)) return [[prop.name.text, values.get(prop.name.text)]];
          return [];
        }));
      }
      return undefined;
    };

    const visit = (node) => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const value = evalCopy(node.initializer);
        if (value !== undefined && ts.isIdentifier(node.name)) values.set(node.name.text, value);
        if (value && ts.isObjectBindingPattern(node.name)) {
          for (const name of node.name.elements) {
            if (ts.isIdentifier(name.name)) values.set(name.name.text, value[name.propertyName?.getText(ast) ?? name.name.text]);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);

    return {
      values,
      string(val) {
        if (!val) return null;
        if (val.kind === "str") return val.text;
        const expression = ts.createSourceFile("expression.tsx", val.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).statements[0];
        const value = expression && ts.isExpressionStatement(expression) ? evalCopy(expression.expression) : undefined;
        return typeof value === "string" ? value : null;
      },
    };
  };

  for (const page of pages) {
    const entries = SETTINGS_INDEX.filter((e) => e.page === page);
    const have = new Set(entries.map((e) => norm(e.title)));
    const known = new Set(); // every string a row, header or button on this page can show
    const anchored = new Set(); // titles a search result can scroll to: a wrapped row, a section header, or an explicit FocusAnchor
    for (const file of filesFor(page)) {
      const src = read(file);
      const copy = scope(file, src);
      // An explicit FocusAnchor around a group without a ListRow.
      for (const m of src.matchAll(/(?:rowKey|sectionKey)\(\s*([^()]+?)\s*\)/g)) {
        const label = copy.string({ kind: "expr", text: m[1] });
        if (label) {
          known.add(norm(label));
          anchored.add(norm(label));
        }
      }
      for (const m of src.matchAll(/<SectionHeader\b/g)) {
        const t = copy.string(attrValue(elementProps(src, m.index), "title"));
        if (t) {
          known.add(norm(t));
          anchored.add(norm(t));
        }
      }
      for (const m of src.matchAll(/<(ListRow|ChipGroup|SliderSetting)\b/g)) {
        const props = elementProps(src, m.index);
        const val = attrValue(props, LABEL_PROP[m[1]]);
        const title = copy.string(val);
        if (title == null) {
          const key = `${page}: ${val ? val.text : "(no title)"}`;
          if (!ALLOW[key]) errors.push(`Row with a dynamic title '${val ? val.text : "?"}' in ${file} cannot be checked. Use a literal or a copy constant, or add "${key}" to ALLOW in scripts/test-settings-coverage.js with a reason.`);
          continue;
        }
        known.add(norm(title));
        anchored.add(norm(title));
        if (have.has(norm(title)) || ALLOW[`${page}: ${title}`] || ALLOW[`${page}: ${val.text}`]) continue;
        errors.push(`Setting '${title}' on app/settings/${page}.tsx has no entry in utils/settingsIndex.ts. Add one (with keywords) and wrap the row in FocusAnchor.`);
      }
    }
    if (usingTestCatalog && page === "language") {
      const language = SETTINGS_INDEX.find(({ id }) => id === "appearance-language");
      assert.equal(language.title, "语言");
      assert.equal(language.page, "language");
      assert.equal(language.pageTitle, "语言");
      for (const query of ["语言", "通用 语言", "手机语言", "preferencia lingüística", "idioma experimental", "App language"]) {
        const first = searchSettings(query)[0];
        assert.equal(first?.id, language.id, `Language must rank first for '${query}'`);
        assert.equal(first.page, "language");
      }
      for (const name of ["English", "Español", "日本語"]) assert.ok(searchSettings(name).some(({ id }) => id === language.id), "every language is found by its own name");
      assert.ok(searchSettings("phone language").some(({ id }) => id === language.id), "The picker remains discoverable by phone language");
      const font = SETTINGS_INDEX.find(({ id }) => id === "appearance-font");
      assert.equal(font.pageTitle, "Pruebas de apariencia");
      assert.deepEqual(searchSettings("Appearance", [font]).map(({ id }) => id), [font.id], "English page aliases remain searchable");
      const other = { ...language, id: "other", title: "Reference", keywords: ["localizacion"] };
      const rankings = (query) => searchSettings(query, [language, other]).map(({ id }) => id);
      assert.deepEqual(rankings("localización"), [language.id, other.id]);
      assert.deepEqual(rankings("localizacion"), rankings("localización"), "Latin accents must not change rank");
      const keys = [...anchored].map(rowKey);
      assert.equal(pickAnchor(language, keys), rowKey(language.title), "The localized search result must highlight the actual row");
    }

    // Stale entries: the title must still be a string somewhere in the page's files or in the copy they import.
    const text = filesFor(page).map(read).join("\n");
    const copyText = [];
    const walk = (v) => (typeof v === "string" ? copyText.push(v) : v && typeof v === "object" ? Object.values(v).forEach(walk) : null);
    for (const im of text.matchAll(IMPORT_RE)) {
      for (const part of im[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0];
        if (name && typeof mods[im[2] ?? im[3]]?.[name] !== "function") walk(mods[im[2] ?? im[3]]?.[name]);
      }
    }
    const hay = norm(text + "\n" + copyText.join("\n"));
    for (const e of entries) {
      if (!known.has(norm(e.title)) && !hay.includes(norm(e.title))) {
        errors.push(`Index entry '${e.id}' (title '${e.title}') on ${page} points at no row: the text is not in app/settings/${page}.tsx or the components it renders. Update or remove the entry in utils/settingsIndex.ts.`);
      } else if (!anchored.has(norm(e.title))) {
        // A title kept in a plain constant is drawn by a <Text>, which is no anchor: the result would land on the page
        // with nothing scrolled or highlighted. It needs a FocusAnchor with anchorKey={rowKey(CONSTANT)} around the group.
        const constant = filesFor(page).map(read).find((t) => new RegExp(`const\\s+[A-Z_]+\\s*=\\s*(['"])${e.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`).test(t));
        if (constant) errors.push(`Index entry '${e.id}' (title '${e.title}') on ${page} is drawn from a constant that no FocusAnchor wraps, so a search result would not scroll to or highlight it. Wrap the group in <FocusAnchor anchorKey={rowKey(...)}>.`);
      }
    }
  }

  console.log("Settings coverage");
  if (errors.length) {
    for (const e of errors) console.error(`  FAIL ${e}`);
    console.error(`\n${errors.length} problem(s)`);
    process.exit(1);
  }
  console.log(`  ok   every setting row on ${pages.length} pages has an index entry, and every entry has a row`);
  if (!usingTestCatalog) {
    const localized = spawnSync(process.execPath, [__filename, "--localised"], { stdio: "inherit" });
    if (localized.error) throw localized.error;
    if (localized.status !== 0) process.exit(localized.status ?? 1);
  } else {
    console.log("  ok   localized labels, query phrases and English aliases keep the same search ID and row anchor");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
