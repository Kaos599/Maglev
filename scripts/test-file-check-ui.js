#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

async function main() {
  const { compareChecksum, virusTotalReport } = await import('../utils/checksum.ts');
  const hash = 'abcd1234'.repeat(8);
  for (const input of [hash, '  ' + hash.toUpperCase() + '\r\n', hash + '  a file.zip', hash + ' *file.bin', 'SHA256 (a file.zip) = ' + hash, 'SHA-256 (a) = ' + hash]) {
    assert.equal(compareChecksum(input, hash), 'match', input);
    assert.equal(compareChecksum(input, '0'.repeat(64)), 'mismatch', input);
  }
  for (const input of [hash.slice(1), hash + 'x', 'z'.repeat(64), hash + '  a\n' + hash + '  b', 'MD5 (a) = ' + hash, 'https://test/' + hash, hash + '  ' + 'x'.repeat(4096)]) {
    assert.equal(compareChecksum(input, hash), 'invalid');
  }
  assert.equal(compareChecksum(' ', hash), 'empty');
  assert.equal(virusTotalReport(hash), 'https://www.virustotal.com/gui/file/' + hash);
  for (const bad of ['abc', hash + '?x', hash + '\n', hash + '/etc', 'z'.repeat(64)]) {
    assert.equal(virusTotalReport(bad), null);
  }
  const page = read('app/download/[id].tsx');
  const card = read('components/FileCheck.tsx');
  assert.match(page, /fileThere && !d.copyPending && !d.copyFailed \? <FileCheck key=\{d.transferInstance \?\? d.id\} download=\{d\}/);
  assert.match(card, /useFileCheck\(download\)/);
  assert.match(card, /<Dialog[\s\S]*visible=\{confirming === result.sha256\}[\s\S]*onPress=\{openReport\}/);
  assert.match(card, /if \(!url \|\| confirming !== result.sha256\) return;[\s\S]*Linking.openURL\(url\)/);
  assert.match(card, /may share it with its community/);
  assert.doesNotMatch(card, /fetch\(|getStringAsync\(/);
  console.log('File check UI and publisher checksums passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
