#!/usr/bin/env node
/**
 * Expo inventory: fails when a new Expo import appears outside the allow-list.
 *
 * The port replaces Expo modules with Kotlin behind the TS facade in
 * modules/maglev-engine/src/platform/. This check keeps the remaining surface
 * honest while that happens: every `expo*` or `@expo-google-fonts/*` import or
 * require in source is counted, and one that is not listed in ALLOW fails.
 *
 * Run: node scripts/test-expo-inventory.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');

// Where the inventory looks: the app's source folders, the port's scripts, and the
// root files that are source or build config. plugins/ and site/ are outside it: the
// Expo config plugins are ported by their own tasks, and the website is not the app.
const SOURCE_DIRS = ['app', 'components', 'constants', 'context', 'modules', 'utils', 'scripts'];
const SOURCE_FILES = ['index.ts', 'metro.config.js'];
const SOURCE_EXT = /\.(?:ts|tsx|js)$/;

// `files: ANY_FILE` allows the package in every file at this stage.
const ANY_FILE = '*';

// What may still import Expo, and why. Keyed by package name: `expo` covers every
// `expo/...` subpath, and `expo-router` covers `expo-router/entry` too.
// To shrink it: port a file, delete it from `files`, and delete the row when nothing
// is left. Anything not listed here fails the check, so a new Expo dependency cannot
// slip in.
const ALLOW = {
  'expo-router': {
    files: ANY_FILE,
    why: 'aliased to the Kotlin-backed facade in metro.config.js and tsconfig.json',
  },
  'expo-modules-core': {
    files: ANY_FILE,
    why: 'the Expo module host, until the plain React Native host replaces it',
  },
  expo: {
    files: ['metro.config.js', 'scripts/rehearsal-retarget.js', 'scripts/test-window-background.js'],
    why: 'build tooling only: the Metro config and Expo config-plugin scripts',
  },
  'expo-clipboard': {
    files: ['components/browser/ConnectionTestPanel.tsx'],
    why: 'the last clipboard consumer; platform/clipboard.ts replaces it',
  },
  'expo-constants': {
    files: ['utils/installFlag.ts'],
    why: 'reads expoConfig.extra.canInstallApks; platform/constants.ts replaces it',
  },
  'expo-document-picker': {
    files: ['utils/browser/bookmarkTransfer.ts'],
    why: 'bookmark import; platform/docpicker.ts replaces it',
  },
  'expo-file-system': {
    files: ['utils/browser/bookmarkTransfer.ts'],
    why: 'bookmark import; platform/filesystem.ts replaces it',
  },
  'expo-sqlite': {
    files: ['modules/maglev-engine/src/platform/sqlite.ts'],
    why: 'fallback where the native SQLite module is missing (web, Node tests)',
  },
};

function sourceFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  });
  return out
    .split('\0')
    .filter(Boolean)
    .filter((file) => SOURCE_EXT.test(file))
    .filter((file) => SOURCE_FILES.includes(file) || SOURCE_DIRS.some((dir) => file.startsWith(`${dir}/`)));
}

// Comments may name an import without being one. Both replacements keep every
// newline, so a reported line number is the line in the file.
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

// The imported module: an expo package (with an optional subpath) or a Google font package.
const SPEC = String.raw`(?:@expo-google-fonts/[^'"]+|expo(?:-[^'"]*)?(?:\/[^'"]*)?)`;
const IMPORT_PATTERNS = [
  new RegExp(String.raw`\bfrom\s*['"](${SPEC})['"]`, 'g'), // import/export ... from
  new RegExp(String.raw`\bimport\s*['"](${SPEC})['"]`, 'g'), // import 'side effect'
  new RegExp(String.raw`\bimport\s*\(\s*['"](${SPEC})['"]\s*\)`, 'g'), // import('lazy')
  new RegExp(String.raw`\brequire\s*\(\s*['"](${SPEC})['"]\s*\)`, 'g'), // require()
];

function packageOf(spec) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function importsIn(file) {
  const src = stripComments(fs.readFileSync(path.join(root, file), 'utf8'));
  const found = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of src.matchAll(pattern)) {
      found.push({
        file,
        spec: match[1],
        pkg: packageOf(match[1]),
        line: src.slice(0, match.index).split('\n').length,
      });
    }
  }
  return found;
}

const imports = sourceFiles().sort().flatMap(importsIn);

// One row per package, the biggest remaining surface first.
const byPackage = new Map();
for (const item of imports) {
  if (!byPackage.has(item.pkg)) byPackage.set(item.pkg, []);
  byPackage.get(item.pkg).push(item);
}
const packages = [...byPackage.keys()].sort(
  (a, b) => byPackage.get(b).length - byPackage.get(a).length || a.localeCompare(b)
);

console.log('Expo imports remaining:');
if (!packages.length) console.log('  none');
for (const pkg of packages) {
  const sites = byPackage.get(pkg);
  const files = new Set(sites.map((site) => site.file));
  console.log(`  ${pkg.padEnd(24)} ${String(sites.length).padStart(3)} in ${files.size} file${files.size === 1 ? '' : 's'}`);
}
console.log('');

let failed = 0;
for (const pkg of packages) {
  const sites = byPackage.get(pkg);
  const row = ALLOW[pkg];
  const outside = sites.filter((site) => !row || (row.files !== ANY_FILE && !row.files.includes(site.file)));
  if (!outside.length) {
    console.log(`  ok   ${pkg}: ${sites.length} import${sites.length === 1 ? '' : 's'} allowed (${row.why})`);
    continue;
  }
  failed++;
  console.error(`  FAIL ${pkg}: ${outside.length} import${outside.length === 1 ? '' : 's'} outside the allow-list`);
  for (const site of outside) console.error(`         ${site.file}:${site.line} imports ${site.spec}`);
}

const stale = Object.keys(ALLOW).filter((pkg) => !byPackage.has(pkg));
if (stale.length) console.log(`\nAllow-list rows with no imports left, delete them: ${stale.join(', ')}`);

if (failed) {
  console.error(
    `\n${failed} package${failed === 1 ? '' : 's'} import Expo outside the allow-list. Port the file to the facade, or add it to ALLOW with a reason.`
  );
  process.exit(1);
}
console.log('\nExpo inventory OK');
