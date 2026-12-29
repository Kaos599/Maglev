#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const localIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWMAgv8AAQQBAP8H9UQAAAAASUVORK5CYII=';
  const remoteIcon = 'https://remote.test/icon.png';
  const prefs = { showSiteIcons: true, saveHistory: true, privateBrowsing: false };
  const requests = [];
  const signIn = new Set(['login', 'unrelated-login']);
  const app = createApp({
    stubs: {
      'modules/maglev-engine/src/MaglevBrowser': { TabThumbnail: props => app.React.createElement(app.primitive('Thumbnail'), props) },
      'utils/prefs/browser': {
        useBrowserPrefs: () => [prefs], getBrowserPrefs: () => prefs, subscribeBrowserPrefs: () => () => {},
      },
      'utils/browser/siteIcons': {
        usePageIcons(hosts) {
          requests.push([...hosts]);
          // Deliberately retain the old answer after navigation and preference changes.
          return { 'ordinary.test': localIcon + '?tone=0-0', 'remote.test': remoteIcon };
        },
      },
    },
    sheets: ['GroupSheet', 'GroupPicker', 'TabMenu', 'PixelIcon'],
  });
  const { TabSwitcher } = app.use('components/browser/TabSwitcher');
  const { switcherEntries } = app.use('utils/browser/tabs');
  const tab = (id, url, title, privateTab = false) => ({
    id, url, title, private: privateTab, state: 'live', group: null, opener: null, lastActive: 0,
  });
  const ordinary = tab('ordinary', 'https://ordinary.test/article', 'Article');
  const state = {
    activeId: ordinary.id,
    tabs: [
      ordinary,
      tab('login', 'https://ordinary.test/sign-in', 'Sign in'),
      tab('unrelated-login', 'https://auth.test', 'Other sign-in'),
      tab('private', 'https://ordinary.test/private', 'Private page', true),
      tab('unrelated-private', 'https://private.test', 'Other private page', true),
      tab('remote', 'https://remote.test/article', 'Remote icon'),
      tab('blank', '', ''),
    ],
    groups: [],
  };
  const props = { activeId: ordinary.id, groups: {}, canGroup: (id) => !signIn.has(id) };
  const overview = (current = state) => app.React.createElement(TabSwitcher, {
    ...props, state: current, entries: switcherEntries(current),
  });
  const hosts = () => [...new Set(requests.at(-1))].sort();
  const images = () => app.all('Image').map(({ source }) => source.uri);
  const originalFetch = globalThis.fetch;
  const network = [];
  globalThis.fetch = async (url) => {
    network.push(url);
    throw new Error('An overview must not request websites');
  };
  try {
    const { previewDocument } = app.use('utils/browser/tabData');
    const page = { url: ordinary.url, documentId: 'doc1', secure: true, private: false, committed: true, loading: false, progress: 100 };
    const check = (tab, data, permitted = true) => previewDocument(tab, { page, ...data }, permitted);
    assert.equal(check(ordinary, {}), 'doc1');
    const privateTab = { ...ordinary, private: true };
    const privatePage = { ...page, private: true, session: 'live' };
    assert.equal(check(privateTab, { page: privatePage }), 'doc1');
    assert.equal(check(privateTab, { page: privatePage }, false), '');
    assert.equal(check(privateTab, { page: { ...privatePage, session: null } }), '');
    assert.equal(check(ordinary, { page: privatePage }), '');
    assert.equal(check(ordinary, {}, false), '');
    for (const patch of [{state:'asleep'}, {private:true}, {url:''}, {url:'https://next.test'}]) {
      assert.equal(check({...ordinary, ...patch}, {}), '');
    }
    for (const flag of ['loadError','crashed','refused','loadRetrying','blockedPage']) {
      assert.equal(check(ordinary, {[flag]: true}), '');
    }
    for (const patch of [{private:true}, {session:'private'}, {committed:false}, {loadFailed:true}, {sslRefused:true}]) {
      assert.equal(check(ordinary, {page: {...page, ...patch}}), '');
    }
    for (const patch of [{loading:true, progress:60}, {secure:false}]) {
      assert.equal(check(ordinary, {page: {...page, ...patch}}), 'doc1', 'any page the tab shows');
    }
    props.previewDocuments = new Map(state.tabs.map(item => [item, 'doc-' + item.id]));
    const previews = () => app.all('Thumbnail').map(p => p.documentId ?? `${p.tabId} at ${p.address}`).sort();
    await app.mount(overview());
    assert.deepEqual(previews(), ['doc-ordinary', 'doc-remote'], 'no blank, sign-in or private preview');
    await app.show(overview({ ...state, tabs: state.tabs.map(item => ({ ...item })) }));
    assert.deepEqual(previews(), [], 'same tab ids cannot reuse document requests');
    const asleep = { ...state, tabs: state.tabs.map(item => ({ ...item, state: 'asleep' })) };
    await app.show(overview(asleep));
    assert.deepEqual(previews(), ['ordinary at https://ordinary.test/article', 'remote at https://remote.test/article'],
      'an unloaded tab asks for the picture drawn at its address, and never for a blank, sign-in or private one');
    prefs.hideTabPreviews = true;
    await app.show(overview(asleep));
    assert.deepEqual(previews(), [], 'hidden previews cannot reuse sleeping tab images');
    await app.show(overview());
    assert.deepEqual(previews(), [], 'hidden previews cannot request live page images');
    assert.deepEqual(images(), [localIcon], 'hiding previews keeps site icons');
    prefs.hideTabPreviews = false;
    prefs.privateBrowsing = true;
    await app.show(overview(asleep));
    assert.deepEqual(previews(), ['private at https://ordinary.test/private', 'unrelated-private at https://private.test'],
      'only private tabs request a sleeping preview in a private session');
    assert(app.all('Thumbnail').every(p => p.privateMode === true));
    prefs.saveHistory = false;
    await app.show(overview());
    assert.deepEqual(previews(), ['doc-private', 'doc-unrelated-private']);
    assert(app.all('Thumbnail').every(p => p.privateMode === true));
    prefs.hideTabPreviews = true;
    await app.show(overview());
    assert.deepEqual(previews(), [], 'private previews respect the same switch');
    prefs.hideTabPreviews = false;
    prefs.privateBrowsing = false;
    prefs.saveHistory = false;
    await app.show(overview());
    assert.deepEqual(previews(), [], 'disabled history removes every preview');
    prefs.saveHistory = true;
    await app.show(overview());
    assert.deepEqual(hosts(), ['ordinary.test', 'remote.test'], 'only ordinary sites reach the local icon cache');
    assert.deepEqual(images(), [localIcon], 'same-host sign-in and private cards stay generic and a remote icon is rejected');

    prefs.privateBrowsing = true;
    await app.show(overview());
    assert.deepEqual(hosts(), [], 'the private session stops icon requests');
    assert.deepEqual(images(), [], 'the private session hides icons already in memory');

    prefs.privateBrowsing = false;
    prefs.showSiteIcons = false;
    await app.show(overview());
    assert.deepEqual(previews(), ['doc-ordinary', 'doc-remote'], 'page previews are independent of icons');
    assert.deepEqual(hosts(), [], 'the site-icon setting stops icon requests');
    assert.deepEqual(images(), [], 'the site-icon setting hides icons already in memory');

    prefs.showSiteIcons = true;
    signIn.add(ordinary.id);
    await app.show(overview());
    assert.deepEqual(hosts(), ['remote.test'], 'a tab that starts signing in no longer supplies a host');
    assert.deepEqual(images(), [], 'a tab that starts signing in drops its previously available icon');

    signIn.delete(ordinary.id);
    const moved = { ...state, tabs: [{ ...ordinary, url: 'https://next.test', title: 'Next page' }, ...state.tabs.slice(1)] };
    await app.show(overview(moved));
    assert.deepEqual(hosts(), ['next.test', 'remote.test']);
    assert.deepEqual(images(), [], 'a late icon for an old host cannot label the new page');
    assert.deepEqual(network, [], 'the overview makes no website requests');
  } finally {
    globalThis.fetch = originalFetch;
    await app.unmount();
  }
  console.log('Browser overview icons respect privacy, site changes and local-only sources');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
