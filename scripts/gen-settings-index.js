#!/usr/bin/env node
// Builds the Kotlin settings index from the one TypeScript source, utils/settingsIndex.ts.
//
// The Settings tab's search box and every settings page's focus param read the same entries:
// an id, its visible title, the page that holds it, its section and the words people type.
// Writing them twice would let the two UIs drift, so the Kotlin file is generated from the
// exported SETTINGS_INDEX and SYNONYM_GROUPS and a check regenerates it on every run.
//
//   node scripts/gen-settings-index.js          write the Kotlin file
//   node scripts/gen-settings-index.js --check  compare only (what the ui check runs)
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const TS = path.join(ROOT, 'utils/settingsIndex.ts');
const OUT = path.join(
  ROOT,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/SettingsIndex.kt',
);

/** A Kotlin string literal. JSON's escaping is Kotlin's, plus `$` which Kotlin interpolates. */
const kt = (value) => JSON.stringify(value).replace(/\$/g, '\\$');

function render(entries, groups) {
  const entryLines = entries.map((e) => {
    const parts = [kt(e.id), kt(e.title), kt(e.page), kt(e.pageTitle), e.section ? kt(e.section) : 'null', `listOf(${e.keywords.map(kt).join(', ')})`];
    if (e.lead && e.lead.length) parts.push(`listOf(${e.lead.map(kt).join(', ')})`);
    else if (e.route) parts.push('emptyList()');
    if (e.route) parts.push(kt(e.route));
    return `        SettingEntry(${parts.join(', ')}),`;
  });
  const groupLines = groups.map((group) => `        listOf(${group.map(kt).join(', ')}),`);
  return `// Generated from utils/settingsIndex.ts by scripts/gen-settings-index.js: do not edit.
package com.maglev.engine.ui.screens.settings

/**
 * One searchable setting: the row or control's id, its visible label, the page that holds it,
 * that page's title, the section inside it, and the extra words the search treats as matches.
 */
internal data class SettingEntry(
    val id: String,
    val title: String,
    /** Route segment under app/settings, for example "network" for app/settings/network.tsx. */
    val page: String,
    val pageTitle: String,
    val section: String?,
    val keywords: List<String>,
    /** Whole queries for which this entry is pinned first (utils/settingsIndex.ts lead). */
    val lead: List<String> = emptyList(),
    /** A screen outside app/settings that holds the row, for example "/stats". */
    val route: String? = null,
)

/** What the Settings search box can reach, in the RN index order. */
internal val SETTINGS_INDEX: List<SettingEntry> =
    listOf(
${entryLines.join('\n')}
    )

/** Concept groups: a query word also matches the other members of its group. */
internal val SYNONYM_GROUPS: List<List<String>> =
    listOf(
${groupLines.join('\n')}
    )
`;
}

async function load() {
  const mod = await import(pathToFileURL(TS).href);
  return { entries: mod.SETTINGS_INDEX, groups: mod.SYNONYM_GROUPS };
}

async function main() {
  const { entries, groups } = await load();
  const text = render(entries, groups);
  if (process.argv.includes('--check')) {
    const committed = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (committed !== text) {
      console.error('SettingsIndex.kt is out of date: run node scripts/gen-settings-index.js');
      process.exit(1);
    }
    console.log(`SettingsIndex.kt is up to date (${entries.length} entries, ${groups.length} synonym groups)`);
    return;
  }
  fs.writeFileSync(OUT, text);
  console.log(`wrote ${path.relative(ROOT, OUT)} (${entries.length} entries, ${groups.length} synonym groups)`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { render, kt };
