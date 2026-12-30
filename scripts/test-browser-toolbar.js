const assert = require('node:assert/strict');
const { defaultBrowserPrefs, normalizeBrowserPrefs } = require('../utils/prefs/browser.ts');
const defaults = defaultBrowserPrefs();
assert.equal(defaults.toolbarPosition, 'top');
assert.equal(defaults.toolbarShortcut, 'newTab');
assert.equal(normalizeBrowserPrefs({ toolbarPosition: 'bottom', toolbarShortcut: 'found' }).toolbarShortcut, 'found');
assert.equal(normalizeBrowserPrefs({ toolbarPosition: 'bad', toolbarShortcut: 'bad' }).toolbarPosition, 'top');
assert.equal(normalizeBrowserPrefs({ toolbarPosition: 'bad', toolbarShortcut: 'bad' }).toolbarShortcut, 'newTab');
