#!/usr/bin/env node
/**
 * Generates JargonGlossary.kt from utils/assistant/glossary.ts, so the Compose Assistant and
 * the React Native app explain a term with the same words.
 *
 *   node scripts/gen-compose-glossary.js          write the file
 *   node scripts/gen-compose-glossary.js --check  exit 1 when the file is out of date
 *
 * The TS glossary is data only (string, string[], boolean values), so the object literal is
 * read from the source and evaluated; the token key order comes from TOKEN_KEYS in
 * utils/assistant/releaseName.ts, the list the parser can emit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SOURCE = 'utils/assistant/glossary.ts';
const KEYS_SOURCE = 'utils/assistant/releaseName.ts';
const OUTPUT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/assistant/JargonGlossary.kt';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** The text between `start` and its matching `end` bracket, from the first `start` after `marker`. */
function balanced(src, marker, open, close) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error(`not found: ${marker}`);
  const start = src.indexOf(open, at);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unbalanced: ${marker}`);
}

const keysSrc = read(KEYS_SOURCE);
const keysLiteral = balanced(keysSrc, 'export const TOKEN_KEYS', '[', ']');
const TOKEN_KEYS = new Function(`return ${keysLiteral}`)();
if (!Array.isArray(TOKEN_KEYS) || TOKEN_KEYS.length < 50) throw new Error('TOKEN_KEYS did not parse');

const glossarySrc = read(SOURCE);
const glossaryLiteral = balanced(glossarySrc, 'export const GLOSSARY', '{', '}');
const GLOSSARY = new Function(`return (${glossaryLiteral})`)();
for (const key of TOKEN_KEYS) if (!GLOSSARY[key]) throw new Error(`glossary is missing ${key}`);

/** A Kotlin string literal for one JS string. */
function kotlinString(value) {
  return (
    '"' +
    value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\$/g, '\\$')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t') +
    '"'
  );
}

function entryLines(key) {
  const entry = GLOSSARY[key];
  const fields = [
    `label = ${kotlinString(entry.label)}`,
    `plain = ${kotlinString(entry.plain)}`,
  ];
  if (entry.tradeoff) fields.push(`tradeoff = ${kotlinString(entry.tradeoff)}`);
  if (entry.phoneNote) fields.push(`phoneNote = ${kotlinString(entry.phoneNote)}`);
  if (entry.aka && entry.aka.length) fields.push(`aka = listOf(${entry.aka.map(kotlinString).join(', ')})`);
  fields.push(`chip = ${entry.chip === true}`);
  return [
    `        ${kotlinString(key)} to`,
    '            GlossaryEntry(',
    ...fields.map((f) => `                ${f},`),
    '            ),',
  ];
}

const lines = [
  '// Generated from utils/assistant/glossary.ts by scripts/gen-compose-glossary.js: do not edit.',
  'package com.maglev.engine.ui.screens.assistant',
  '',
  '/** One glossary entry: the short label, everyday sentences, other names, and whether it shows as a chip. */',
  'internal data class GlossaryEntry(',
  '    val label: String,',
  '    val plain: String,',
  '    val tradeoff: String? = null,',
  '    val phoneNote: String? = null,',
  '    val aka: List<String> = emptyList(),',
  '    val chip: Boolean,',
  ')',
  '',
  '/** Every term the release-name parser can emit, keyed by its TokenKey, in TOKEN_KEYS order. */',
  'internal val GLOSSARY: Map<String, GlossaryEntry> =',
  '    mapOf(',
  ...TOKEN_KEYS.flatMap(entryLines),
  '    )',
  '',
  '/** The glossary entry for one token key, or null for a key it does not know. */',
  'internal fun explain(key: String?): GlossaryEntry? = key?.let { GLOSSARY[it] }',
  '',
];
const text = lines.join('\n');

if (process.argv.includes('--check')) {
  const current = fs.existsSync(path.join(ROOT, OUTPUT)) ? read(OUTPUT) : '';
  if (current !== text) {
    console.error(`${OUTPUT} is out of date: run node scripts/gen-compose-glossary.js`);
    process.exit(1);
  }
  console.log(`ok   ${OUTPUT} matches ${SOURCE}`);
} else {
  fs.writeFileSync(path.join(ROOT, OUTPUT), text);
  console.log(`wrote ${OUTPUT} (${TOKEN_KEYS.length} entries)`);
}
