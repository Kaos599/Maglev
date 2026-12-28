#!/usr/bin/env node
// The same synthetic formats are checked by VideoSiteInfoTest on Android.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

(async () => {
  const { buildVideoSiteInfo } = await import('../utils/videoSites.ts');
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/video-sites/format-safety.json'), 'utf8'));
  let failed = 0;
  for (const [name, c] of Object.entries(cases)) {
    const result = buildVideoSiteInfo(c.read, c.track ? { track: c.track } : {});
    try {
      // These older fixtures assumed an unlabelled video had the ranked sound track.
      const unknownPicture = ['rankedFlac', 'rankedMp3', 'unrankedPictureWithRankedDub'].includes(name);
      assert.deepEqual(result.options.map(o => o.id), unknownPicture ? c.options.filter(id => id !== 'audio-extract-picture') : c.options);
      assert.deepEqual(result.audioSources.map(s => s.id), c.sounds);
      assert.ok(result.options.every(o => !o.video.url.includes('locked') && !o.audio?.url.includes('locked')));
      console.log(`ok ${name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${name}: ${e.message}`);
    }
  }
  const audio = (id, language, rank, codec = 'm4a') => ({ format_id: id, url: `https://example.test/${id}.${codec}`, protocol: 'https', ext: codec, vcodec: 'none', acodec: codec === 'm4a' ? 'mp4a.40.2' : 'flac', language, ...(rank === null ? {} : { language_preference: rank }), abr: 128 });
  const picture = (id, language, rank, stream = false) => ({ format_id: id, url: `https://example.test/${id}.${stream ? 'm3u8' : 'mp4'}`, protocol: stream ? 'm3u8_native' : 'https', ext: 'mp4', height: 720, vcodec: 'avc1.4d401f', acodec: 'mp4a.40.2', language, ...(rank === null ? {} : { language_preference: rank }) });
  const stream = (id, language, rank, note) => ({ ...audio(id, language, rank), url: `https://example.test/${id}.m3u8`, protocol: 'm3u8_native', format_note: note });
  const { audioLadder, pickRung, sourceFor } = await import('../utils/audioLadder.ts');
  const mixedCases = [
    ['original HLS before plain dub', [stream('en-hls', 'en', 10), { ...audio('de-opus', 'de', -1), ext: 'opus', acodec: 'opus' }], {}, 'audio-en-hls', 'en-hls'],
    ['original HLS before plain AAC dub', [stream('en-hls', 'en', 10), audio('de-aac', 'de', -1)], {}, 'audio-en-hls', 'en-hls'],
    ['unranked first stream before later plain language', [stream('en-hls', 'en', null), audio('de-aac', 'de', null)], {}, 'audio-en-hls', 'en-hls'],
    ['explicit plain language beats other stream', [stream('en-hls', 'en', 10), audio('de-aac', 'de', -1)], { track: 'de' }, 'audio-de-aac', 'de-aac'],
    ['explicit stream language beats plain dub', [stream('en-hls', 'en', 10), audio('de-aac', 'de', -1)], { track: 'en' }, 'audio-en-hls', 'en-hls'],
    ['explicit description excludes normal sound', [audio('en-normal', 'en', 10), { ...audio('en-ad', 'en', -10), format_note: 'audio description' }, stream('en-stream', 'en', 10)], { track: 'en#ad' }, 'audio-en-ad', 'en-ad'],
    ['explicit stream description excludes normal sound', [audio('en-normal', 'en', 10), stream('en-ad-hls', 'en', -10, 'audio description')], { track: 'en#ad' }, 'audio-en-ad-hls', 'en-ad-hls'],
    ['unknown plain sound cannot replace selected stream', [stream('en-hls', 'en', 10), { ...audio('unknown', null, null), ext: 'opus', acodec: 'opus' }], {}, 'audio-en-hls', 'en-hls'],
    ['unknown stream cannot replace selected language', [stream('en-hls', 'en', 10), { ...stream('unknown-hls', null, null), abr: 500 }], {}, 'audio-en-hls', 'en-hls'],
    ['audio description cannot replace original stream', [stream('en-hls', 'en', 10), { ...audio('en-ad', 'en', -10, 'flac'), format_note: 'audio description' }], {}, 'audio-en-hls', 'en-hls'],
  ];
  for (const [name, formats, pick, option, source] of mixedCases) {
    try {
      const info = buildVideoSiteInfo({ formats }, pick);
      assert.equal(info.options.find(o => o.audioOnly)?.id, option);
      assert.deepEqual(info.audioSources.map(s => s.id), [source]);
      assert.equal(sourceFor(pickRung(audioLadder(info.audioSources, 'best'), 'best'))?.id, source);
      console.log(`ok ${name}`);
    } catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`); }
  }
  try {
    const original = { ...audio('en-opus', 'en', 10), ext: 'opus', acodec: 'opus' };
    const description = { ...audio('en-ad', 'en', -10), format_note: 'audio description' };
    const info = buildVideoSiteInfo({ formats: [original, description] });
    assert.ok(info.options.every(o => !o.id.includes('en-ad')));
    assert.deepEqual(info.audioSources.map(s => s.id), ['en-opus']);
    console.log('ok plain description does not replace original');
  } catch (e) { failed++; console.error(`FAIL plain description does not replace original: ${e.message}`); }
  const cases2 = [
    ['default rejects labeled mismatch without rank', [picture('de-video', 'de', null), audio('en-audio', 'en', 10)], {}, ['audio-en-audio']],
    ['same rank cannot override different languages', [picture('de-video', 'de', 10), audio('en-audio', 'en', 10)], {}, ['audio-en-audio']],
    ['known matching picture beats higher bitrate unknown', [{ ...picture('unknown', null, null), tbr: 2000 }, { ...picture('matched', 'en', 10), tbr: 1000 }, audio('en-audio', 'en', 10)], {}, ['matched', 'audio-en-audio']],
    ['implicit default retains unknown picture', [picture('unknown', null, null), audio('en-audio', 'en', 10)], {}, ['unknown', 'audio-en-audio']],
    ['explicit default rejects unknown picture', [picture('unknown', null, null), audio('en-audio', 'en', 10)], { track: 'en' }, ['audio-en-audio']],
    ['explicit default rejects wrong stream', [picture('de-stream', 'de', -1, true), audio('en-audio', 'en', 10)], { track: 'en' }, ['audio-en-audio']],
    ['default rejects labeled mismatch with original flac', [picture('de-video', 'de', null), audio('en-flac', 'en', 10, 'flac')], {}, ['audio-en-flac']],
    ['unlabeled combined default remains playable', [picture('unknown', null, null)], {}, ['unknown', 'audio-extract-unknown']],
  ];
  for (const [name, formats, pick, expected] of cases2) {
    try { assert.deepEqual(buildVideoSiteInfo({ formats }, pick).options.map(o => o.id), expected); console.log(`ok ${name}`); }
    catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`); }
  }
  try {
    const info = buildVideoSiteInfo({ formats: [audio('english', 'en', null), { ...audio('german', 'de', null), abr: 256 }] });
    assert.deepEqual(info.audioTracks.map(t => t.key).sort(), ['de', 'en']);
    assert.deepEqual(info.audioSources.map(s => s.id), ['english']);
    console.log('ok unranked labeled audio remains separate');
  } catch (e) { failed++; console.error(`FAIL unranked labeled audio remains separate: ${e.message}`); }
  try {
    const hls = (id, language, rank, abr) => ({ ...audio(id, language, rank), url: `https://example.test/${id}.m3u8`, protocol: 'm3u8_native', abr });
    const info = buildVideoSiteInfo({ formats: [hls('english-stream', 'en', 10, 64), hls('german-stream', 'de', -1, 256)] });
    assert.deepEqual(info.options.map(o => o.id), ['audio-english-stream']);
    assert.deepEqual(info.audioSources.map(s => s.id), ['english-stream']);
    console.log('ok stream-only sources retain the default language');
  } catch (e) { failed++; console.error(`FAIL stream-only sources retain the default language: ${e.message}`); }
  try {
    const locked = { ...audio('locked', 'en', 10), has_drm: 'true' };
    const info = buildVideoSiteInfo({ formats: [locked] });
    assert.deepEqual(info.options, []);
    assert.deepEqual(info.audioSources, []);
    console.log('ok string-marked locked sound is excluded');
  } catch (e) { failed++; console.error(`FAIL string-marked locked sound is excluded: ${e.message}`); }
  try {
    const unplayable = { ...picture('matched', 'en', 10), vcodec: 'vp09.00.41.08' };
    const info = buildVideoSiteInfo({ formats: [picture('unknown', null, null), unplayable, audio('english', 'en', 10)] }, {}, { avc: 'hardware', vp9: 'none' });
    assert.deepEqual(info.options.map(o => o.id), ['unknown', 'audio-english']);
    console.log('ok uniquely playable unknown default remains available');
  } catch (e) { failed++; console.error(`FAIL uniquely playable unknown default remains available: ${e.message}`); }
  try {
    const info = buildVideoSiteInfo({ formats: [audio('english', 'en', 10)] }, { track: 'de' });
    assert.deepEqual(info.options, []);
    assert.deepEqual(info.audioSources, []);
    console.log('ok missing explicit track does not substitute default');
  } catch (e) { failed++; console.error(`FAIL missing explicit track does not substitute default: ${e.message}`); }
  // An explicit track can be identified by rank even when the source supplies no language code.
  const ranked = structuredClone(cases.selectedLanguageDoesNotUseUnknownPicture.read);
  for (const format of ranked.formats) delete format.language;
  const selected = buildVideoSiteInfo(ranked, { track: 'rank-1' });
  try {
    assert.deepEqual(selected.options.map(o => o.id), ['audio-german']);
    console.log('ok selectedRankDoesNotUseUnknownPicture');
  } catch (e) {
    failed++;
    console.error(`FAIL selectedRankDoesNotUseUnknownPicture: ${e.message}`);
  }
  process.exitCode = failed ? 1 : 0;
})();
