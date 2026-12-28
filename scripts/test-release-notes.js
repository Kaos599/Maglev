#!/usr/bin/env node
/** Release notes: sections are optional and ordered, the current version has notes, and the release uses them. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parse, build, thanks, SECTIONS } = require('./release-notes.js');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? '  ok  ' : 'FAIL  '} ${name}`); };

t('three sections, in order', SECTIONS.join('|') === "What's new|What's changed|What's fixed");
t('a fixes-only file is valid', parse("## What's fixed\n- A crash on start.\n").errors.length === 0);
t('a new-only file is valid', parse("## What's new\n- App icons.\n").errors.length === 0);
t('empty file fails', parse('').errors.length > 0);
t('unknown heading fails', parse("## Bug fixes\n- x\n").errors.length > 0);
t('empty section fails', parse("## What's new\n\n## What's fixed\n- x\n").errors.length > 0);
t('wrong order fails', parse("## What's fixed\n- x\n## What's new\n- y\n").errors.length > 0);
t('duplicate section fails', parse("## What's new\n- x\n## What's new\n- y\n").errors.length > 0);
t('text outside a list fails', parse("## What's new\nSome prose.\n").errors.length > 0);

const version = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo.version;
t(`notes exist and parse for app.json version ${version}`, (() => {
  const p = path.join(root, 'release-notes', `${version}.md`);
  return fs.existsSync(p) && parse(fs.readFileSync(p, 'utf8')).errors.length === 0;
})());
for (const f of fs.readdirSync(path.join(root, 'release-notes')).filter((f) => /^\d+\.\d+(\.\d+)?\.md$/.test(f))) {
  t(`release-notes/${f} parses`, parse(fs.readFileSync(path.join(root, 'release-notes', f), 'utf8')).errors.length === 0);
}

const body = build(`v${version}`);
t('release text has the title and tagline', body.startsWith(`# Maglev v${version}`) && !body.includes('Beta build.'));
t('release text has install steps', body.includes('## Which APK?') && body.includes('## Install'));
t('no old torrent-client tagline', !/minimal[^\n]{0,20}torrent client/i.test(body));
t('only sections the file has', (() => {
  const notes = parse(fs.readFileSync(path.join(root, 'release-notes', `${version}.md`), 'utf8')).sections.map((s) => s.title);
  return SECTIONS.every((s) => body.includes(`## ${s}`) === notes.includes(s));
})());

// GitHub-only Thanks: from <version>.thanks.md, in the release text, never in the app's bundled notes.
const people = thanks(version);
t('thanks lines appear on the release page when the file exists', people.length === 0 ? !body.includes('## Thanks') : body.includes('## Thanks') && people.every((p) => body.includes(`- ${p}`)));
t('a version with no thanks file has no Thanks section', thanks('0.0').length === 0);
t('thanks files are not bundled as app notes', !fs.readdirSync(path.join(root, 'release-notes')).filter((f) => /^\d+\.\d+(\.\d+)?\.md$/.test(f)).some((f) => f.includes('thanks')));

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-release-notes-'));
try {
  const fixtureNotes = path.join(fixture, 'release-notes');
  fs.mkdirSync(fixtureNotes);
  // The builder resolves notes from its parent directory.
  const fixtureScripts = path.join(fixture, 'scripts');
  fs.mkdirSync(fixtureScripts);
  const builder = path.join(fixtureScripts, 'release-notes.js');
  fs.copyFileSync(path.join(__dirname, 'release-notes.js'), builder);
  const { build: buildFixture } = require(builder);

  fs.writeFileSync(path.join(fixtureNotes, '2.0.md'), "## What's new\n- Short notes.\n");
  fs.writeFileSync(path.join(fixtureNotes, '2.0.thanks.md'), '- @contributor\n');
  const shortBody = buildFixture('v2.0');

  const fullDir = path.join(fixtureNotes, 'full');
  fs.mkdirSync(fullDir);
  const companion = path.join(fullDir, '2.0.md');
  fs.writeFileSync(companion, ' \n');
  t('a blank companion leaves the release body unchanged', buildFixture('v2.0') === shortBody);

  const detail = '### Downloads\n\n' + '- Detail with [a link](https://example.com).\n'.repeat(100).trimEnd();
  fs.writeFileSync(companion, detail + '\n');
  const fullBody = buildFixture('v2.0');
  t('the full changelog appends to the intact release body', fullBody === shortBody + '\n## Full changelog\n\n' + detail + '\n');
  t('the legacy 4,000-character prefix retains the whole original body', fullBody.length > 4000 && fullBody.slice(0, 4000).startsWith(shortBody));
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

const wf = fs.readFileSync(path.join(root, '.github/workflows/release-apk.yml'), 'utf8');
t('release workflow checks notes before building', /release-notes\.js build "\$\{\{ github\.ref_name \}\}" > \/dev\/null/.test(wf));
t('release body comes from the notes file', wf.includes('body_path: release-body.md') && !/^\s+body: \|/m.test(wf));
t('publish job checks out the notes', /sparse-checkout: \|[\s\S]*release-notes[\s\S]*scripts\/release-notes\.js/.test(wf));
t('release writes SHA256SUMS for every published file', /name: Write SHA256SUMS[\s\S]*cd build-artifacts[\s\S]*sha256sum Maglev-\*\.apk[\s\S]*> SHA256SUMS/.test(wf));
t('SHA256SUMS is written after the APK set is named', wf.indexOf('name: Write SHA256SUMS') > wf.indexOf('name: Name APK set'));
t('SHA256SUMS is attached to the release', /files: \|[\s\S]*build-artifacts\/SHA256SUMS/.test(wf));
t('old tagline gone from the workflow', !/Minimal Android torrent client/i.test(wf));

console.log(`\nRelease notes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
