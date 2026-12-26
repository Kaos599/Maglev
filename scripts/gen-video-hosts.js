#!/usr/bin/env node
/**
 * Builds constants/videoHosts.generated.ts from constants/videoHosts.json, the one list of video sites, and
 * constants/readerSites.generated.ts from constants/readerSites.json, every site the reader knows. Kotlin reads the same
 * JSON from the APK's assets (plugins/withShareIntents.js copies both at prebuild). scripts/test-video-sites.js fails
 * when a generated file is out of date.
 * Run: node scripts/gen-video-hosts.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'constants', 'videoHosts.generated.ts');

function render() {
  const { hosts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'constants', 'videoHosts.json'), 'utf8'));
  const rows = hosts.map((h) => {
    const extra = (h.music ? ', music: true' : '') + (h.list ? `, list: ${JSON.stringify(h.list)}` : '') + (h.query ? `, query: ${JSON.stringify(h.query)}` : '')
      + (h.also ? `, also: ${JSON.stringify(h.also)}` : '');
    return `  { host: ${JSON.stringify(h.host)}, name: ${JSON.stringify(h.name)}, path: ${JSON.stringify(h.path)}${extra} },`;
  });
  return [
    '// generated — run node scripts/gen-video-hosts.js (source: constants/videoHosts.json)',
    '/* eslint-disable */',
    'export interface VideoHostRule {',
    '  host: string;',
    '  name: string;',
    '  /** A regular expression on the path (no query) that one video\'s page matches. */',
    '  path: string;',
    '  /** A music site: its links open on Audio and are called songs. */',
    '  music?: boolean;',
    '  /** A regular expression on the path of an album or playlist page, which opens Choose videos. */',
    '  list?: string;',
    '  /** A regular expression on the query string (no "?") that also marks one video\'s page, for a site that opens a video over another page (vk.com/feed?z=video-1_2). */',
    '  query?: string;',
    '  /** More hosts of the same site, such as its country sites, with the same rules. */',
    '  also?: readonly string[];',
    '}',
    '',
    'export const VIDEO_HOST_RULES: readonly VideoHostRule[] = [',
    ...rows,
    '];',
    '',
  ].join('\n');
}

const SITES_OUT = path.join(ROOT, 'constants', 'readerSites.generated.ts');

function renderSites() {
  const { sites } = JSON.parse(fs.readFileSync(path.join(ROOT, 'constants', 'readerSites.json'), 'utf8'));
  return [
    '// generated — run node scripts/gen-video-hosts.js (source: constants/readerSites.json)',
    '/* eslint-disable */',
    'export const READER_SITES: readonly string[] = [',
    ...sites.map((s) => `  ${JSON.stringify(s)},`),
    '];',
    '',
  ].join('\n');
}

if (require.main === module) {
  for (const [out, text] of [[OUT, render()], [SITES_OUT, renderSites()]]) {
    fs.writeFileSync(out, text);
    console.log(`wrote ${path.relative(ROOT, out)}`);
  }
}
module.exports = { render, OUT, renderSites, SITES_OUT };
