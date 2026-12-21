#!/usr/bin/env node
/**
 * Builds modules/maglev-engine/.../ui/screens/settings/licenses/LicensesData.kt from
 * constants/licenses.generated.ts, so the Compose Licenses screen lists exactly the rows the
 * React Native one does, with the same names, versions, licences and project pages. Nothing is
 * retyped: the data is read from the TS module and only its syntax changes.
 *
 *   node scripts/gen-compose-licenses.js           write the file
 *   node scripts/gen-compose-licenses.js --check   exit 1 when the file is stale (npm test runs this)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'constants', 'licenses.generated.ts');
const OUT = path.join(
  ROOT,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/licenses/LicensesData.kt',
);

function load(paths) {
  const src = fs.readFileSync(paths, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  new Function('exports', 'module', js)(module.exports, module);
  return module.exports;
}

/** Kotlin string literal for a value that came from the TS file (names carry quotes, URLs none today). */
function literal(value) {
  return `"${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

function render() {
  const { LICENSES } = load(SOURCE);
  if (!Array.isArray(LICENSES)) throw new Error('LICENSES is not an array in constants/licenses.generated.ts');
  for (const row of LICENSES) {
    for (const field of ['name', 'version', 'license', 'url']) {
      if (typeof row[field] !== 'string') throw new Error(`LICENSES row ${JSON.stringify(row.name)} has no ${field}`);
    }
  }
  const lines = [
    '// Generated from constants/licenses.generated.ts by scripts/gen-compose-licenses.js: do not edit.',
    'package com.maglev.engine.ui.screens.settings.licenses',
    '',
    '/** One row of Settings › Licenses: what Maglev ships, its version, licence and project page. */',
    'internal data class LicenseRow(',
    '    val name: String,',
    '    val version: String,',
    '    val license: String,',
    '    val url: String,',
    ')',
    '',
    '/** Every row, in the generated order (alphabetical by name, as scripts/gen-licenses.js writes it). */',
    'internal val LICENSE_ROWS: List<LicenseRow> =',
    '    listOf(',
    ...LICENSES.map(
      (row) =>
        `        LicenseRow(${literal(row.name)}, ${literal(row.version)}, ${literal(row.license)}, ${literal(row.url)}),`,
    ),
    '    )',
    '',
  ];
  return lines.join('\n');
}

const text = render();
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== text) {
    console.error('LicensesData.kt is stale: run node scripts/gen-compose-licenses.js');
    process.exit(1);
  }
  console.log(`LicensesData.kt is current (${load(SOURCE).LICENSES.length} rows)`);
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${load(SOURCE).LICENSES.length} rows)`);
}
