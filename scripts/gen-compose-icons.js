#!/usr/bin/env node
/**
 * Builds modules/maglev-engine/.../ui/kit/MaglevIcons.kt from components/icons.generated.ts, so
 * the Compose kit draws the same icon set as the React Native side, with the same paths.
 *
 *   node scripts/gen-compose-icons.js           write the file
 *   node scripts/gen-compose-icons.js --check   exit 1 when the file is stale (npm test runs this)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'components', 'icons.generated.ts');
const OUT = path.join(
  ROOT,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/MaglevIcons.kt',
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

/** Kotlin string literal for an SVG path (paths are digits and letters, but never trust that). */
function literal(value) {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`;
}

function render() {
  const { ICON_PATHS, ICON_VIEWBOX } = load(SOURCE);
  const names = Object.keys(ICON_PATHS);
  const lines = [
    '// Generated from components/icons.generated.ts by scripts/gen-compose-icons.js: do not edit.',
    '// Source: pixelarticons 2.4.2 (MIT), see assets/licenses/pixelarticons-LICENSE',
    'package com.maglev.engine.ui.kit',
    '',
    `/** The grid every Pixelarticons glyph is drawn on (ICON_VIEWBOX in the TS set). */`,
    `internal const val ICON_GRID: Float = ${Number(ICON_VIEWBOX)}f`,
    '',
    '/** Every icon the app draws, by name, with its SVG path on the ICON_GRID square. */',
    'internal val MAGLEV_ICON_PATHS: Map<String, String> =',
    '    mapOf(',
    ...names.map((name) => `        ${literal(name)} to ${literal(ICON_PATHS[name])},`),
    '    )',
    '',
  ];
  return lines.join('\n');
}

const text = render();
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== text) {
    console.error('MaglevIcons.kt is stale: run node scripts/gen-compose-icons.js');
    process.exit(1);
  }
  console.log(`MaglevIcons.kt is current (${Object.keys(load(SOURCE).ICON_PATHS).length} icons)`);
} else {
  fs.writeFileSync(OUT, text);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${Object.keys(load(SOURCE).ICON_PATHS).length} icons)`);
}
