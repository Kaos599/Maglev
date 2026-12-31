#!/usr/bin/env node
// Confirm the indexed labels actually match the controls on site and filter list screens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const { SETTINGS_INDEX } = require('../utils/settingsIndex.ts');
const { pickAnchor, rowKey } = require('../components/settings/settingsFocusMatch.ts');
const { browserSettingsCopy } = require('../constants/browserSettingsCopy.ts');
const { filterListsCopy } = require('../constants/filterListsCopy.ts');
const { siteSheetCopy } = require('../constants/copy.ts');

/** Check the destination, its displayed copy and the control wrapped by the anchor. */
function target(id, page, label, source, anchor, control) {
  const entry = SETTINGS_INDEX.find(e => e.id === id);
  assert.equal(entry?.page, page, id);
  assert.equal(pickAnchor(entry, [rowKey(label)]), rowKey(label), id);
  const start = source.indexOf('<FocusAnchor anchorKey={rowKey(' + anchor + ')}>');
  assert.ok(start >= 0, id + ' needs a focus anchor');
  assert.match(source.slice(start, source.indexOf('</FocusAnchor>', start)), control, id);
}

const screen = page => read('app/settings/' + page + '.tsx');
target('browser-update-list', 'browser-blocklists', filterListsCopy.updateNow, screen('browser-blocklists'),
  'c.updateNow', /<Button\s+label=\{updating \? c.updating : c.updateNow\}/);
target('browser-site-redirect-destination', 'browser-site-list', browserSettingsCopy.siteRules.addDestination,
  screen('browser-site-list'), 'copy.addDestination', /<ListRow icon="plus" title=\{copy.add\}/);
target('browser-blocking-this-site', 'browser-ad-sites', siteSheetCopy.adsToggle, screen('browser-ad-sites'),
  'siteSheetCopy.adsToggle', /<Caption>[\s\S]*browserSettingsCopy.blocking.adSitesCaption/);
const hosts = read('components/browser/HostList.tsx');
for (const [id, page] of [
  ['browser-site-rules-search', 'browser-site-list'],
  ['browser-ad-sites-search', 'browser-ad-sites'],
  ['browser-blocked-popups-search', 'browser-blocked-popups'],
]) {
  assert.match(screen(page), /<HostList\s/);
  target(id, page, browserSettingsCopy.sites.search, hosts, 'browserSettingsCopy.sites.search', /<TextField\s/);
  target(id, page, browserSettingsCopy.sites.search, hosts, 'browserSettingsCopy.sites.search', /<EmptyBlock\s/);
}
assert.match(screen('browser-site-list'), /focus === 'browser-site-redirect-destination'/);
assert.match(screen('browser-site-list'), /subtitle=\{[^}]*Select or add a site[\s\S]*?siteSheetCopy\.redirectToggle/);
console.log('PASS browser settings search anchors match their destinations');
