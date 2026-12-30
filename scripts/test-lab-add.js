const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');
const app = createApp({ stubs: { 'expo-crypto': {randomUUID: () => 'test'} } });
const { openMediaLabDownload, takeMediaLabPick } = app.use('utils/search/mediaLabAdd');
for (const url of ['https://www.youtube.com/watch?v=xSdHina-fTk','https://soundcloud.com/nasa/apollo-11-eagle-has-landed-1','https://www.bilibili.com/video/av123']) {
  assert.equal(openMediaLabDownload(url),true);
  assert.equal(takeMediaLabPick('other',url),false);
  assert.equal(takeMediaLabPick('media-lab-test',url),true);
  assert.equal(takeMediaLabPick('media-lab-test',url),false);
}
for (const url of ['http://soundcloud.com/nasa/sound', 'https://example.com/a','https://soundcloud.com/user/track?secret_token=q','https://www.youtube.com/watch?v=xSdHina-fTk&list=1']){
  assert.equal(openMediaLabDownload(url),false);
  assert.equal(takeMediaLabPick('media-lab-test',url),false);
}
console.log('Media Lab Add handoff passed');
