const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function testSettings() {
  const values = new Map();
  const store = {
    getItemSync: key => values.get(key) ?? null,
    setItemSync: (key, value) => values.set(key, value),
    removeItemSync: key => values.delete(key),
  };
  const stubs = { 'expo-sqlite/kv-store': { __esModule: true, default: store } };
  const params = { focus: 'search-manage' };
  const app = createApp({ stubs, params });
  const settings = () => app.React.createElement(app.use('app/settings/search-providers').default);
  const row = () => app.find('ListRow', p => p.title === 'Search provider picker');
  await app.mount(settings());
  try {
    assert(!row());
    params.focus = 'search-provider-picker';
    await app.show(settings());
    assert.equal(row().accessory.props.value, true);
    await app.run(() => row().accessory.props.onValueChange(false));
    assert.equal(row().accessory.props.value, false);
    params.focus = 'search-manage';
    await app.show(settings());
    assert(!row());
    assert(app.find('Button', p => p.accessibilityLabel === 'Add sources'));
  } finally { await app.unmount(); }
  const restarted = createApp({ stubs });
  assert.equal(restarted.use('utils/prefs/search').getSearchPrefs().providerPicker, false);
}

async function test() {
  await testSettings();
  const searches = [];
  let fileSearches = 0;
  let more = 0, downloads = 0;
  let notify, cancellations = 0;
  const row = { provider: 'youtube', title: 'Clip', url: 'https://www.youtube.com/watch?v=xSdHina-fTk' };
  const app = createApp({ extraSlots: ['actions'], stubs: {
    'components/search/extra': {
      buildExtraProviders: () => [],
      loadExtraProviders: async () => { fileSearches++; return []; },
    },
    'utils/search/mediaLabAdd': { openMediaLabDownload: () => { downloads++; return true; } },
    'utils/search/mediaLab': {
      mediaNames: { youtube: 'YouTube', soundcloud: 'SoundCloud', all: 'All media', bilibili: 'Bilibili' },
      mediaDuration: () => '',
      searchMedia: (_api, scope, query, update) => {
        searches.push([scope, query]);
        notify = update;
        notify({ items: [row], pending: 0, hasMore: true, errors: [] });
        return Object.assign(() => { cancellations++; }, { more: () => {
          more++;
          notify({ items: [row], pending: 1, errors: [] });
        } });
      },
    },
    'expo-modules-core': { requireOptionalNativeModule: () => ({ mediaLabSearch: true }), requireNativeViewManager: () => 'View', requireNativeModule: () => ({}), Platform: { OS: 'android' } },
  } });
  const field = () => app.find('TextField');
  const icon = label => app.find('IconButton', p => p.accessibilityLabel === label);
  const select = async title => {
    await app.run(() => app.find('PressableScale', p => p.accessibilityLabel?.startsWith('Search with ')).onPress());
    if (title === 'YouTube') {
      await app.run(() => new Promise(resolve => setTimeout(resolve, 500)));
      assert.equal(fileSearches, 0, 'opening the picker pauses the pending file search');
    }
    await app.run(() => app.find('ListRow', p => p.title === title).onPress());
  };
  await app.mount(app.React.createElement(app.use('app/(tabs)/search').default));
  try {
    assert.equal(field().accessibilityLabel, 'Search files and torrents');
    assert(!icon('Search videos and audio'));
    await app.run(() => field().onChangeText('Frankenstein'));
    await select('YouTube');
    assert.equal(field().value, 'Frankenstein');
    assert.equal(searches.length, 0);
    await app.run(() => icon('Search now').onPress());
    assert.deepEqual(searches, [['youtube','Frankenstein']]);
    await app.run(() => app.find('Button', p => p.label === 'Load more').onPress());
    assert.equal(more, 1);
    const click = () => icon('Download Clip').onPress();
    await app.run(() => { click(); click(); });
    assert.equal(downloads, 1);
    await app.setFront(false);
    await app.setFront(true);
    assert.equal(app.find('FlatList').data.length, 1);
    assert(app.find('Button', p => p.label === 'Try again'));
    await app.run(() => app.find('Button', p => p.label === 'Try again').onPress());
    assert.equal(more, 2);
    await app.run(() => notify({ items: [row], pending: 0, hasMore: true, errors: ['Timeout'] }));
    assert(app.find('Button', p => p.label === 'Try again'));
    await select('SoundCloud');
    assert.equal(field().value, 'Frankenstein');
    assert.equal(app.find('FlatList').data.length, 0);
    await select('Files and torrents');
    assert.equal(field().value, 'Frankenstein');
    assert.equal(searches.length, 1);
    assert(app.find('EmptyBlock', p => p.primary?.label === 'Search'));
    const prefs = app.use('utils/prefs/search');
    assert.equal(prefs.normalizeSearchPrefs({ enabled: [] }, []).providerPicker, true, 'upgrades keep the picker');
    assert.equal(prefs.normalizeSearchPrefs({ providerPicker: false }, []).providerPicker, false, 'saved opt-out survives loading');
    await select('YouTube');
    await app.run(() => icon('Search now').onPress());
    await app.run(() => app.find('Button', p => p.label === 'Load more').onPress());
    const before = cancellations;
    const toggle = providerPicker => app.run(() => { prefs.updateSearchPrefs({ providerPicker }); });
    const picker = () => app.find('PressableScale', p => p.accessibilityLabel?.startsWith('Search with '));
    await toggle(false);
    assert(cancellations > before, 'disabling the picker cancels active media requests');
    assert(!picker());
    assert.equal(field().leadingIcon, 'search');
    assert.equal(field().value, 'Frankenstein');
    await app.run(() => new Promise(resolve => setTimeout(resolve, 500)));
    assert.equal(fileSearches, 0, 'a media draft must never run automatically in files');
    await toggle(true);
    assert.equal(picker().accessibilityLabel, 'Search with Files and torrents');
    assert.equal(searches.length, 2, 're-enabling must not repeat a search');
    await app.run(() => picker().onPress());
    await toggle(false);
    assert(!app.find('ListRow', p => p.title === 'YouTube'));
    await toggle(true);
    assert(!app.find('ListRow', p => p.title === 'YouTube'), 'the old sheet stays closed');
    await toggle(false);
    await app.run(() => field().onSubmitEditing());
    await app.run(() => new Promise(resolve => setTimeout(resolve, 500)));
    assert.equal(fileSearches, 1, 'classic search still submits to file sources');
    console.log('Unified search picker, explicit submission, paging and focus passed.');
  } finally { await app.unmount(); }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
