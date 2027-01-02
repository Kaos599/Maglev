#!/usr/bin/env node
/** Add menu sheet and add-download rename (static checks). */
const fs = require('fs');
const path = require('path');
const { addCopy } = require('../constants/addCopy.ts');
const { addMenu } = require('../constants/copy.ts');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}
let sheet = '';
try { sheet = read('components', 'add', 'AddMenuSheet.tsx'); } catch { /* red */ }
const dl = read('app', 'add-download.tsx');

check('AddMenuSheet exports AddMenuSheet and AddMenuSheetProps', /export function AddMenuSheet\b/.test(sheet) && /export interface AddMenuSheetProps/.test(sheet));
for (const p of ['visible', 'onClose', 'clipboard\\?', 'onPaste', 'onType', 'onAddMultiple', 'onOpenFile', 'onSearch', 'onBrowse']) {
  check(`prop ${p.replace('\\', '')}`, new RegExp(`\\b${p}:`).test(sheet));
}
const menuRows = [
  ['addCopy.pasteLinkMenu', addCopy.pasteLinkMenu, 'Paste link'],
  ['addCopy.typeLink', addCopy.typeLink, 'Type a link'],
  ['addMenu.multipleTitle', addMenu.multipleTitle, 'Add multiple links'],
  ['addCopy.openTorrentMenu', addCopy.openTorrentMenu, 'Open a .torrent file'],
  ['addCopy.findSearch', addCopy.findSearch, 'Find on Search'],
  ['addCopy.openBrowserMenu', addCopy.openBrowserMenu, 'Open the browser'],
];
const actualRows = [...sheet.matchAll(/<ListRow[^\n]*?title=\{([^}]+)\}/g)].map((match) => match[1]);
check('six rows in order', actualRows.length === menuRows.length &&
  menuRows.every(([key, actual, label], index) => actualRows[index] === key && actual === label));
check('rows use ListRow', (sheet.match(/<ListRow/g) || []).length === 6 || /ROWS|rows\.map/.test(sheet));
check('browser row uses the network icon', /icon[:=]\s*['"{]*\s*['"]network['"]/.test(sheet));
check('search row uses the search icon', /['"]search['"]/.test(sheet));
check('paste is never disabled: it reads the clipboard on the tap', /addMenu\.pasteHint/.test(sheet) && !/disabled=/.test(sheet));
check('no hex colours', !/#[0-9a-fA-F]{6}\b/.test(sheet));
check('add-download has an editable file name', /accessibilityLabel=\{addCopy\.fileName\}/.test(dl) && addCopy.fileName === 'File name' && /name:\s*newName|name: renamed|\.\.\.\(renamed/.test(dl));
check('rename rejects slashes and empty', /[\\/].*test\(|\[\\\/\\\\\]/.test(dl) && /nameError|nameInvalid/.test(dl));
process.exit(failed ? 1 : 0);
