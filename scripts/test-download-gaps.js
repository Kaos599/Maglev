#!/usr/bin/env node
// "Basic downloader" gaps: open folder everywhere, Saved to row, Clear finished, undo for link removal, notification deep link.
// Needs Node 22.18+ (runs the TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

async function main() {
  const { finishedTransfers, clearFinishedCopy } = await import('../components/transfers/model.ts');
  const { transfersCopy } = await import('../constants/transfersCopy.ts');
  const t = (id, state, pausedBy = null) => ({ id, state, pausedBy });
  const d = (id, state) => ({ id, state });

  const r = finishedTransfers(
    [t('a', 'COMPLETED'), t('b', 'SEEDING'), t('c', 'PAUSED', 'seed_limit'), t('d', 'PAUSED', 'user'), t('e', 'DOWNLOADING'), t('f', 'ERROR')],
    [d('x', 'finished'), d('y', 'downloading'), d('z', 'error'), d('w', 'paused')],
  );
  check('finished torrents: completed, seeding and seed-limit (0.14)', JSON.stringify(r.torrents) === '["a","b","c"]', JSON.stringify(r.torrents));
  check('seeding torrents are cleared too (0.14)', r.torrents.includes('b'));
  check('finished link downloads only', JSON.stringify(r.downloads) === '["x"]', JSON.stringify(r.downloads));
  check('nothing finished gives empty lists', finishedTransfers([t('a', 'DOWNLOADING')], [d('x', 'paused')]).torrents.length === 0);

  check('copy for one', clearFinishedCopy(1).title === 'Clear 1 finished transfer?');
  check('copy for many', clearFinishedCopy(3).title === 'Clear 3 finished transfers?');

  const sheet = read('app/download/[id].tsx');
  check('link page has Open folder', transfersCopy.downloadPage.openFolder === 'Open folder' &&
    /<Button label=\{transfersCopy\.downloadPage\.openFolder\}[^>]*onPress=\{\(\) => actions\.openFolder\(d\.id\)\}/.test(sheet));
  check('link page has Saved to row', transfersCopy.downloadPage.savedTo === 'Saved to' &&
    /<InfoRow\s+label=\{transfersCopy\.downloadPage\.savedTo\}\s+value=\{friendlyPath\(savedToFolder\(d\.folder, d\.copyTargetPath\)\)\}\s+onPress=\{\(\) => actions\.openFolder\(d\.id\)\}/.test(sheet));
  check('link page has Share when finished', transfersCopy.downloadPage.share === 'Share' &&
    /\{fileThere \? \(\s*<ButtonPair[^>]*>\s*<Button label=\{transfersCopy\.downloadPage\.share\}[^>]*onPress=\{\(\) => actions\.share\(d\.id\)\}/.test(sheet));

  const detail = read('app/torrent/[id].tsx');
  const done = read('components/detail/DoneActions.tsx');
  check('torrent detail renders Open folder for both finished and unfinished files', transfersCopy.detailRows.openFolder === 'Open folder' &&
    /allDone \? \(\s*<DoneActions id=\{id\}[^>]*\/>\s*\) : \([\s\S]*?<OpenFolderButton id=\{id\}/.test(detail) &&
    /<Button label=\{transfersCopy\.detailRows\.openFolder\}[^>]*onPress=\{\(\) => void folder\(\)\}/.test(done));
  const openFolderButton = done.split('export function OpenFolderButton')[1] ?? '';
  check('DoneActions exports a state-independent folder button', openFolderButton.includes('maglevEngine.openFolder(id)') &&
    /<Button label=\{transfersCopy\.detailRows\.openFolder\}[^>]*onPress=\{\(\) => void onPress\(\)\}/.test(openFolderButton));
  check('torrent detail has Saved to row', transfersCopy.torrentPage.savedTo === 'Saved to' &&
    /<InfoRow\s+label=\{transfersCopy\.torrentPage\.savedTo\}\s+value=\{friendlyPath\(savedToFolder\(snap\.outputFolder, snap\.copyTargetPath\)\)\}\s+onPress=\{\(\) => void openSavedFolder\(\)\}/.test(detail));

  const ctx = read('context/EngineContext.tsx');
  check('link removal goes through the undo window', /removingDl/.test(ctx) && /removeTransfers/.test(ctx));
  check('engine exposes removeTransfers', /removeTransfers: \(/.test(ctx));
  check('open folder helper for downloads', /openDownloadFolder/.test(read('components/transfers/useDownloadActions.ts')));

  const tabs = read('app/(tabs)/index.tsx');
  check('a tap on a link card opens the download page (no sheet state, no param)', /pathname: '\/download\/\[id\]'/.test(tabs) && !/setSheetDownloadId/.test(tabs) && !/download\?: string/.test(tabs));
  check('transfers has Clear finished', transfersCopy.sort.clearFinished === 'Clear finished' &&
    /<Button label=\{transfersCopy\.sort\.clearFinished\}[^>]*onPress=\{openClearFinished\}/.test(tabs) &&
    /<ClearFinishedSheet\s+visible=\{!!clearChoice\}/.test(tabs));
  const clearSheet = read('components/transfers/ClearFinishedSheet.tsx');
  check('clear finished sheet says the files stay on the device',
    [1, 3].every((n) => clearFinishedCopy(n).body.includes('The files stay on your device.')) &&
    /const copy = clearFinishedCopy\(count\)/.test(clearSheet) &&
    /<Sheet\b[^>]*title=\{copy\.title\}\s+subtitle=\{copy\.body\}/.test(clearSheet));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall download-gap checks passed');
}
main();
