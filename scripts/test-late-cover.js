const assert = require('node:assert/strict');
const fs = require('node:fs');
const dir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
const read = file => fs.readFileSync(dir + file + '.kt', 'utf8');
for (const name of ['VideoJobs', 'PlaylistQueue']) {
  const src = read('videosites/' + name);
  assert(src.includes('!hidden && audio?.wantsCover == true'));
  assert(src.includes('CoverFetch.pending(') && src.includes('cover?.added(') && src.includes('cover?.close()'));
}
const worker = read('videosites/LateCoverWorker');
assert(worker.includes('StorageManager.isStagingPath'));
assert(worker.includes('nativeAddCover') && worker.includes('fd.sync()'));
assert(!worker.includes('openPage') && !worker.includes('https://'));
assert(read('EngineHost').includes('LateCoverWorker.discard('));
const host = read('EngineHost');
const thumb = read('videosites/CoverFetch');
for (const [entry, boundary] of [
  ['downloadConflict', 'checkDownload(c, url, opts'],
  ['addDownload', 'checkDownload(c, url, opts'],
  ['refreshDownloadUrl', 'NativeCore.nativeRefreshDownloadUrl'],
]) {
  const method = host.slice(host.indexOf('fun ' + entry + '('));
  const intake = method.indexOf('CoverFetch.consume(opts)');
  assert(method.indexOf('Json.snakeify(options)') >= 0 && intake > method.indexOf('Json.snakeify(options)'));
  assert(intake < method.indexOf(boundary), entry + ' strips the thumbnail URL before any native handoff');
}
assert(thumb.includes('opts.remove("audio_cover_url")'));
assert(/val artwork = CoverFetch\.consume\(opts\)[\s\S]*?nativeAddDownload\(url, optsJson\)[\s\S]*?CoverFetch\.afterAdd\(c, artwork, res\)/.test(host));
assert(thumb.includes('VideoJobs.newDownloadId(response) ?: return'));
console.log('Late artwork contract passed');
