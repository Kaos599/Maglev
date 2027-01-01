#!/usr/bin/env node
const assert = require('node:assert/strict');
const { scanAnchors } = require('./lib/capture-page');
const links = hrefs => scanAnchors(hrefs, 'https://example.org/').reports;

async function test() {
  const decoys = Array.from({ length: 500 }, (_, i) => '/preview/' + i + '?label=manual.pdf');
  assert.deepEqual(links([...decoys, '/real.PDF?x=1#p2']), ['https://example.org/real.PDF?x=1#p2']);
  assert.deepEqual(links(['/preview#book.epub', 'https://host.zip', '/bad.pdf.html', '/part.ts', '/part.m4s', '/picture.jpg']), []);
  assert.deepEqual(links(['/folder/Report%2eP%44F?original=1', '/%E2%9C%93%2Ezip', '/a%252epdf',
    '/preview?filename=a%2epdf', '/folder%2fbook.pdf', '/folder%5cbook.pdf', '/a.pdf/more', '/%ZZ.pdf', '/folder%C2%85Manual.pdf']),
  ['https://example.org/folder/Report%2eP%44F?original=1', 'https://example.org/%E2%9C%93%2Ezip']);
  const extra = ['azw3', 'cbz', 'cbr', 'tgz', 'wmv', 'wma', 'flv', 'mpg', 'mpeg', 'ogv', 'zst', 'm4b', '3gp', 'aiff', 'fb2', 'xlsm', 'zipx', 'apks', 'deb', 'msix', 'pkg', 'gguf', 'parquet', 'stl'];
  assert.deepEqual(links(extra.map(ext => '/a.' + ext)), extra.map(ext => 'https://example.org/a.' + ext));
  const { FILE_RULES } = await import('../constants/fileRegistry.ts');
  const { fileKind, isApk } = await import('../utils/fileKind.ts');
  const { isInstaller } = await import('../components/browser/foundFilter.ts');
  const { fileTypeOf } = await import('../components/browser/foundList.ts');
  const paths = [], expected = [], installers = [];
  for (const rule of FILE_RULES) {
    for (const ext of rule.extensions) {
      const name = 'sample.' + ext.toUpperCase();
      const path = '/folder/' + name + '?original=1';
      paths.push(path);
      if (rule.anchor) expected.push('https://example.org' + path);
      assert.equal(fileKind(name), rule.saved, ext);
      assert.equal(isInstaller({ ext: null, name }), !!rule.installer, ext);
      assert.equal(isApk(name), ext === 'apk', ext);
      if (rule.installer) installers.push(ext);
      if (rule.browser === 'other') {
        const type = rule.installer ? 'app' : rule.subtitle ? 'subtitle' : rule.saved === 'archive' ? 'archive' : 'other';
        assert.equal(fileTypeOf({ kind: 'other', ext: null, mime: null, name }), type, ext);
      }
    }
  }
  assert.deepEqual(links(paths), expected);
  assert.deepEqual(installers.sort(), ['aab', 'apk', 'apkm', 'apks', 'appx', 'bat', 'cmd', 'deb', 'dmg', 'exe', 'flatpak', 'ipa', 'msi', 'msix', 'pkg', 'rpm', 'scr', 'xapk']);
  assert.equal(fileKind('folder.zip/notes.txt'), 'doc');
  assert.equal(fileKind('no-extension'), 'other');
  await require('./gen-file-registry').generate(true);
  console.log('PASS ' + paths.length + ' file types, ' + expected.length + ' anchor types, installer warnings and scan allowance');
}

test().catch(error => { console.error(error); process.exitCode = 1; });
