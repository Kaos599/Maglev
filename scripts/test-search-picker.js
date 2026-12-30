const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function test() {
  const searches = [];
  let fileSearches = 0;
  let more = 0, downloads = 0;
  let notify;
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
        return Object.assign(() => {}, { more: () => {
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
    console.log('Unified search picker, explicit submission, paging and focus passed.');
  } finally { await app.unmount(); }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
