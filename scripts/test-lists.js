#!/usr/bin/env node
// Self-updating lists: schema validation, the serial rule, mirror precedence,
// disabled sources, trackers, the default ad list address rule, the 24 h gate, network rules, state machine L1, a
// full check with fakes, and a real signature round trip. Pure plus fakes. Needs Node 22.18+ (runs the TypeScript
// source directly). The signature check here uses node:crypto, which stands in for the Kotlin verifier.
process.removeAllListeners('warning');

const crypto = require('crypto');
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const T = (n) => Array.from({ length: n }, (_, i) => `udp://t${i}.example.org:80/announce`);
const base = (over = {}) => ({ schema: 1, serial: 2026111402, generatedAt: '2026-11-14T10:00:00Z', sources: {}, trackers: T(4), blocklistUrls: ['https://lists.example.org/hosts'], ...over });

(async () => {
  const S = await import('../utils/lists/schema.ts');
  const M = await import('../utils/lists/machine.ts');
  const C = await import('../utils/lists/check.ts');
  const store = await import('../utils/lists/store.ts');
  const agg = await import('../utils/search/aggregate.ts');
  const magnet = await import('../utils/search/magnet.ts');
  const prefsLists = await import('../utils/prefs/lists.ts');
  const browserPrefs = await import('../utils/prefs/browser.ts');
  const known = new Set(['nyaa', 'tpb', 'fake']);

  console.log('[schema]');
  const ok = S.validateFile(base({ sources: { nyaa: { mirrors: ['https://a.example', 'https://b.example'], enabled: true, note: 'Back soon', unsafeReason: null }, ghost: { enabled: false } } }), known);
  check('a good file passes', ok.ok && ok.file.serial === 2026111402);
  check('unknown provider ids are ignored', ok.ok && !('ghost' in ok.file.sources) && 'nyaa' in ok.file.sources);
  check('unsafeReason null is kept (it clears the warning)', ok.ok && ok.file.sources.nyaa.unsafeReason === null);
  check('a different schema number is rejected', !S.validateFile(base({ schema: 2 }), known).ok && S.validateFile(base({ schema: 2 }), known).reason === 'schema');
  check('a missing or non-integer serial is rejected', ['x', 1.5, -1, 0, undefined, null].every((serial) => !S.validateFile(base({ serial }), known).ok));
  check('not JSON, not an object', S.parseSourcesFile('nope', known).reason === 'schema' && S.parseSourcesFile('[]', known).reason === 'schema');
  check('over 256 KB is rejected as too big', S.parseSourcesFile(JSON.stringify(base({ pad: 'x'.repeat(S.MAX_FILE_BYTES) })), known).reason === 'size');
  check('exactly the cap is read', S.parseSourcesFile(JSON.stringify(base()), known).ok);
  const drop = (src) => S.validateFile(base({ sources: { nyaa: src } }), known).file.sources.nyaa;
  check('http mirrors drop the mirrors field, nothing else', eq(drop({ mirrors: ['http://a.example'], enabled: false }), { enabled: false }));
  check('more than 5 mirrors drops the field', drop({ mirrors: Array.from({ length: 6 }, (_, i) => `https://m${i}.example`), enabled: true }).mirrors === undefined);
  check('exactly 5 mirrors is fine', drop({ mirrors: Array.from({ length: 5 }, (_, i) => `https://m${i}.example`) }).mirrors.length === 5);
  check('mirror with credentials or spaces drops the field', drop({ mirrors: ['https://user:pw@a.example'] }).mirrors === undefined && drop({ mirrors: ['https://a b.example'] }).mirrors === undefined);
  check('enabled must be boolean', drop({ enabled: 'no' }).enabled === undefined);
  check('note over 140 characters is dropped', drop({ note: 'x'.repeat(141), enabled: false }).note === undefined && drop({ note: 'x'.repeat(140) }).note.length === 140);
  check('note with markup is dropped (plain text only)', drop({ note: '<b>hi</b>' }).note === undefined);
  check('a bad field never costs the other fields', eq(drop({ mirrors: 5, enabled: false, note: 'Gone' }), { enabled: false, note: 'Gone' }));
  const tr = (trackers) => S.validateFile(base({ trackers }), known).file.trackers;
  check('trackers: udp, http, https and wss pass', eq(tr(['udp://a.example:1/announce', 'http://b.example/announce', 'https://c.example/announce', 'wss://d.example/announce']).length, 4));
  check('trackers: ws, ftp and magnet are not announce schemes', tr(['udp://a.example:1', 'ws://b.example', 'udp://c.example:2']) === undefined && tr(['ftp://a.example', 'udp://b.example:1', 'udp://c.example:2']) === undefined);
  check('trackers: fewer than 3 or more than 40 drops the field', tr(T(2)) === undefined && tr(T(41)) === undefined && tr(T(3)).length === 3 && tr(T(40)).length === 40);
  check('trackers dropped, the rest still applies', (() => { const r = S.validateFile(base({ trackers: T(1) }), known); return r.ok && r.file.trackers === undefined && r.file.blocklistUrls.length === 1; })());
  const bl = (u) => S.validateFile(base({ blocklistUrls: u }), known).file.blocklistUrls;
  check('blocklistUrls: https only, 1 to 5', bl(['http://a.example']) === undefined && bl([]) === undefined && bl(Array.from({ length: 6 }, (_, i) => `https://l${i}.example/x`)) === undefined && bl(['https://a.example/x']).length === 1);

  console.log('[committed lists/sources.json]');
  const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lists', 'sources.json'), 'utf8'));
  const realOk = S.validateFile(real);
  check('it passes the schema', realOk.ok && realOk.file.serial === real.serial);
  check('its trackers are the built-in ones and its list address is the built-in one', eq(real.trackers, magnet.DEFAULT_TRACKERS) && eq(real.blocklistUrls, [browserPrefs.DEFAULT_BLOCKLIST_URL]));

  console.log('[serial and rollback rule]');
  check('higher applies', M.serialDecision(5, 4) === 'apply');
  check('equal is unchanged', M.serialDecision(4, 4) === 'unchanged');
  check('lower is a rollback', M.serialDecision(3, 4) === 'rollback');
  check('bundled defaults are serial 0', prefsLists.defaultListPrefs().appliedSerial === 0 && M.serialDecision(1, 0) === 'apply');
  check('stored serial follows the stored file', prefsLists.normalizeListPrefs({ sourcesFile: base(), appliedSerial: 7 }).appliedSerial === 2026111402);
  check('an invalid stored file means built-in defaults', prefsLists.normalizeListPrefs({ sourcesFile: { schema: 9 } }).appliedSerial === 0);
  check('auto update defaults to on', prefsLists.defaultListPrefs().listsAutoCheck === true && prefsLists.normalizeListPrefs({ listsAutoCheck: false }).listsAutoCheck === false);

  console.log('[mirror precedence: user override, then file, then built-in]');
  const seen = [];
  const fake = {
    id: 'fake', name: 'Fake', abbr: 'FK', homepage: 'https://built-in.example', mirrors: ['https://built-in.example', 'https://built-in2.example'], categories: ['other'], nsfw: false,
    unsafeReason: 'Built-in warning', enabledByDefault: false, method: 'json', canPage: false,
    async search(_q, _c, _p, ctx) { seen.push(ctx.baseUrl); return []; },
  };
  agg.PROVIDERS.push(fake);
  const run = async (mirrorOverride) => { seen.length = 0; await agg.searchAll('x', 'all', { enabled: ['fake'], mirrorOverride }); return seen[0]; };
  store.setAppliedFile(null);
  check('no file: built-in mirror', (await run(undefined)) === 'https://built-in.example');
  store.setAppliedFile(base({ sources: { fake: { mirrors: ['https://file.example'] } } }));
  check('file mirror beats built-in', (await run(undefined)) === 'https://file.example');
  check('user override beats file', (await run({ fake: 'https://mine.example' })) === 'https://mine.example');
  check('the built-in provider object is not changed', fake.mirrors[0] === 'https://built-in.example');
  check('the same override copy is returned for the same file', store.applyListOverrides(fake) === store.applyListOverrides(fake));
  console.log('[disabled sources, notes and warnings]');
  store.setAppliedFile(base({ sources: { fake: { enabled: false, note: 'Shut down for now' } } }));
  seen.length = 0;
  await agg.searchAll('x', 'all', { enabled: ['fake'] });
  check('enabled:false skips the source in search', seen.length === 0 && agg.eligibleProviders('all', { enabled: ['fake'] }).length === 0);
  check('the note is available for the row', eq(store.listDisabled('fake'), { note: 'Shut down for now' }));
  store.setAppliedFile(base({ sources: { fake: { enabled: true } } }));
  check('enabled:true brings it back', agg.eligibleProviders('all', { enabled: ['fake'] }).length === 1 && store.listDisabled('fake') === null);
  store.setAppliedFile(base({ sources: {} }));
  check('removing the entry brings it back too', agg.eligibleProviders('all', { enabled: ['fake'] }).length === 1);
  store.setAppliedFile(base({ sources: { fake: { unsafeReason: 'Fake uploads reported' } } }));
  check('unsafeReason replaces the built-in warning', store.applyListOverrides(fake).unsafeReason === 'Fake uploads reported');
  store.setAppliedFile(base({ sources: { fake: { unsafeReason: null } } }));
  check('unsafeReason null clears it', store.applyListOverrides(fake).unsafeReason === undefined && fake.unsafeReason === 'Built-in warning');
  store.setAppliedFile(null);
  check('without a file the warning is the built-in one', store.applyListOverrides(fake).unsafeReason === 'Built-in warning');
  agg.PROVIDERS.splice(agg.PROVIDERS.indexOf(fake), 1);

  console.log('[trackers]');
  const A = 'a'.repeat(40);
  const trackersFor = (extra) => new URLSearchParams(magnet.buildMagnet(A, 'x', extra).split('?')[1]).getAll('tr');
  store.setAppliedFile(null);
  check('a provider repeating the first built-in tracker adds no duplicate', eq(trackersFor([magnet.DEFAULT_TRACKERS[0], magnet.DEFAULT_TRACKERS[0]]), [magnet.DEFAULT_TRACKERS[0]]));
  check('built-in trackers without a file', magnet.defaultTrackers().some(t => t.includes('tracker.opentrackr.org')));
  store.setAppliedFile(base({ trackers: T(3) }));
  check('the file replaces the default trackers', eq(magnet.defaultTrackers(), T(3)));
  check('the magnet keeps only the tracker the provider supplied', eq(trackersFor(['udp://extra.example:1']), ['udp://extra.example:1']));
  const [firstTracker, second, third] = T(3);
  const preferred = 'udp://T1.example.org:80/announce';
  const https = 'https://Example.org:443/A?k=X';
  const distinct = ['https://example.org/a?k=X', 'https://example.org/A?k=x'];
  store.setAppliedFile(base({ trackers: [firstTracker, second, 'https://example.org/A?k=X', third, preferred] }));
  check('first spelling wins, preserving provider order, path and query case',
    eq(trackersFor([preferred, https, preferred, ...distinct, second, 'https://example.org/A?k=X']), [preferred, https, ...distinct]));
  check('provider order does not change the applied list', eq(magnet.defaultTrackers(), [firstTracker, second, 'https://example.org/A?k=X', third, preferred]));
  const torznab = await import('../utils/search/providers/torznab.ts');
  const privateMagnet = `magnet:?xt=urn:btih:${A}&tr=https%3A%2F%2Fprivate.example%2Fannounce`;
  const restrictedMagnet = privateMagnet + '&x.maglev.private=1';
  const feed = `<rss><channel><item><title>Private</title><link>${privateMagnet.replace('&', '&amp;')}</link></item></channel></rss>`;
  check('a supplied private indexer magnet gets no public trackers', torznab.parse(feed, { limit: 1 })[0]?.magnet === privateMagnet);
  const indexerItem = fields => torznab.parse(
    `<rss><channel><item><title>Example</title>${fields}</item></channel></rss>`, { limit: 1 })[0];
  const itemMagnet = fields => indexerItem(fields)?.magnet;
  const onlyHash = `<torznab:attr name="infohash" value="${A}"/>`;
  check('magnet enclosure retains the supplied tracker even with an HTTP link',
    itemMagnet(`<link>https://indexer.example/file</link><enclosure url="${privateMagnet.replace('&', '&amp;')}"/>`) === privateMagnet);
  const privateFlag = '<torznab:attr name="private" value="1"/>';
  check('unclassified indexer hashes receive no public trackers',
    itemMagnet(onlyHash) === `magnet:?xt=urn:btih:${A.toLowerCase()}&dn=Example`);
  const enclosed = `<enclosure url="${privateMagnet.replace('&', '&amp;')}"/>`;
  // Both indexers can return only a proxy link, even for an ordinary public torrent.
  const proxy = '<link>https://indexer.example/download/1</link><enclosure type="application/x-bittorrent" url="https://indexer.example/download/1"/>';
  const prowlarr = type => `<prowlarrindexer id="3" type="${type}">Example</prowlarrindexer>`;
  const jackett = type => `<jackettindexer id="example">Example</jackettindexer><type>${type}</type>`;
  const plain = magnet.bareMagnet(A, 'Example');
  for (const marker of [jackett, prowlarr]) {
    check(marker.name + ' public proxy defers applied trackers until public metadata',
      itemMagnet(marker('public') + proxy + onlyHash) === plain);
    check(marker.name + ' unknown proxy stays bare', itemMagnet(marker('other') + proxy + onlyHash) === plain);
    check(marker.name + ' unknown keeps its https .torrent link',
      indexerItem(marker('other') + proxy + onlyHash)?.torrentUrl === 'https://indexer.example/download/1');
    check(marker.name + ' private enclosure stays intact', itemMagnet(marker('private') + enclosed) === privateMagnet);
    check(marker.name + ' public tracker is preserved', itemMagnet(marker('public') + enclosed) === privateMagnet);
  }
  for (const tags of ['<title><![CDATA[<type>public</type>]]></title>',
    '<description><type>public</type></description>', '<extension>' + prowlarr('public') + '</extension>',
    '<!--<type>public</type>-->', `<prowlarrindexer note="type='public'">X</prowlarrindexer>`]) {
    check('ambiguous or quoted privacy never grants defaults ' + tags, itemMagnet(tags + onlyHash) === plain);
  }
  const parsed = (id, fields, seeds) => torznab.parse(
    `<rss><channel><item><title>Example</title>${fields}${onlyHash}<torznab:attr name="seeders" value="${seeds}"/></item></channel></rss>`,
    { limit: 1 }, id)[0];
  const publicRow = { ...parsed('public', prowlarr('public') + proxy, 100),
    magnet: magnet.buildMagnet(A, 'Example'), torrentUrl: 'https://public.example/file.torrent' };
  const priority = ['public', 'bare', 'tracked'];
  for (const type of ['private', 'unknown', 'public']) {
    const bare = parsed('bare', type === 'unknown' ? '' : prowlarr(type), 90);
    const tracked = parsed('tracked', (type === 'unknown' ? '' : jackett(type)) + enclosed, 1);
    for (const rows of [[bare, tracked], [tracked, bare], [publicRow, tracked], [tracked, publicRow],
      ...(type === 'public' ? [] : [[bare, publicRow], [publicRow, bare]])]) {
      const expected = rows.includes(tracked) ? privateMagnet : type === 'private' ? '' : plain;
      for (const [path, mergedRow] of [
        ['batch', agg.mergeResults(rows, priority)[0]],
        ['late', agg.mergeInto(agg.mergeResults([rows[0]], priority), [rows[1]], priority)[0]],
      ]) {
        check(`${type} ${path} ${rows.map(r => r.providerId)} keeps the safe source and peak seeders`,
          mergedRow.magnet === expected && mergedRow.seeders === Math.max(...rows.map(r => r.seeders)) && mergedRow.sources.length === 2);
      }
    }
  }
  const privateSource = (id, seeders) => ({
    ...parsed(id, jackett('private') + enclosed.replace('private.example', id + '.example'), 1), seeders,
  });
  for (const [label, first, second, winner] of [
    ['higher own count', 1, 60, 'b'],
    ['priority breaks a tie', 60, 60, 'b'],
    ['known zero beats unknown', undefined, 0, 'b'],
    ['priority breaks an unknown tie', undefined, undefined, 'b'],
    ['higher count beats priority', 60, 1, 'a'],
  ]) {
    const order = ['public', 'b', 'a'];
    const a = privateSource('a', first);
    const b = privateSource('b', second);
    const expected = winner === 'a' ? a : b;
    for (const [path, result] of [
      ['batch', agg.mergeResults([publicRow, a, b], order)[0]],
      ['late', agg.mergeInto(agg.mergeResults([publicRow, a], order), [b], order)[0]],
      ['sequential', [publicRow, a, b].reduce((acc, row) => agg.mergeInto(acc, [row], order), [])[0]],
    ]) {
      const added = await agg.resolveResult(result, new AbortController().signal);
      check(path + ' private source selection: ' + label, added.providerId === winner &&
        added.magnet === expected.magnet && !added.torrentUrl && added.seeders === 100 && eq(added.sources, order));
    }
  }
  const tied = [privateSource('a', 2), privateSource('b', 2)];
  check('late provider priority breaks a tie even without a public peak',
    agg.mergeInto(agg.mergeResults([tied[0]], ['b', 'a']), [tied[1]], ['b', 'a'])[0].providerId === 'b');
  const fakeTracker = parsed('bare', `<link>magnet:?xt=urn:btih:${A}&amp;dn=test?tr=none</link>`, 99);
  const realTracker = parsed('tracked', enclosed, 1);
  check('tracker-like display names cannot win over an actual tracker',
    agg.mergeResults([fakeTracker, realTracker], priority)[0].magnet === privateMagnet &&
    agg.mergeInto(agg.mergeResults([fakeTracker], priority), [realTracker], priority)[0].magnet === privateMagnet);
  const mixed = [parsed('bare', jackett('private'), 1), parsed('tracked', enclosed, 9), publicRow];
  const late = mixed.reduce((rows, r) => agg.mergeInto(rows, [r], priority), []);
  check('neither unknown nor public trackers override private provenance across merges',
    [agg.mergeResults(mixed, priority)[0], late[0]].every(r => r.trackerPolicy === 'private' && r.magnet === '' && !r.torrentUrl));
  const restrictedFile = 'https://indexer.example/download/1#x.maglev.private=1&xt=urn:btih:' + A;
  const protectedRows = [
    ['explicit flag', privateFlag],
    ['Jackett private', jackett('private')],
    ['Jackett semi-private', jackett('semi-private')],
    ['Prowlarr private', prowlarr('private')],
    ['Prowlarr semi-private', prowlarr('semi-private')],
    ['conflicting indexer types', prowlarr('public') + '<type>private</type >'],
  ];
  for (const [label, marker] of protectedRows) {
    const missing = parsed('bare', marker + '<link>magnet:?xt=urn:btih:' + A + '&amp;tr=ftp://tracker.example/announce</link>', 0);
    const tracked = parsed('tracked', marker + enclosed, 1);
    const sources = [publicRow, missing].filter(Boolean);
    const batch = agg.mergeResults(sources, priority)[0];
    const late = agg.mergeInto(agg.mergeResults([publicRow], priority), sources.slice(1), priority)[0];
    check(label + ': carries the hash but no source for Add or prefetch', missing?.trackerPolicy === 'private' && missing.magnet === '' && !missing.torrentUrl);
    for (const [order, row] of [['batch', batch], ['late', late]]) {
      let resolvedByProvider = false;
      let refused = false;
      try {
        await agg.resolveResult(row, new AbortController().signal, [{
          id: row.providerId, resolveMagnet: async () => {
            resolvedByProvider = true;
            return { magnet: publicRow.magnet, infoHash: A };
          },
        }]);
      } catch (e) {
        refused = e instanceof Error && /private tracker/i.test(e.message);
      }
      check(label + ' ' + order + ': rejects Add without trying either public fallback', refused && !resolvedByProvider && row.seeders === 100);
    }
    const upgraded = agg.mergeInto([late], [tracked], priority)[0];
    const ready = await agg.resolveResult(upgraded, new AbortController().signal);
    check(label + ': a tracked private arrival restores Add with its own tracker',
      ready.providerId === 'tracked' && ready.magnet === privateMagnet && !ready.torrentUrl);
    check(label + ': Add dispatches the tracker with the local restriction',
      agg.selectResolvedResult(ready, upgraded, upgraded).magnet === restrictedMagnet);
    // No tracker, but the indexer's own .torrent file: it holds the tracker, so Add opens the file, still restricted.
    const fileOnly = parsed('file', marker + proxy, 0);
    const orders = [[publicRow, fileOnly], [fileOnly, missing], [missing, fileOnly, publicRow]];
    for (const rows of orders) {
      const names = rows.map(r => r.providerId).join(' ');
      for (const [path, row] of [['batch', agg.mergeResults(rows, priority)[0]],
        ['late', rows.reduce((acc, r) => agg.mergeInto(acc, [r], priority), [])[0]]]) {
        let source;
        try {
          source = agg.selectResolvedResult(await agg.resolveResult(row, new AbortController().signal), row, row);
        } catch (e) {
          source = { magnet: String(e) };
        }
        check(`${label} ${path} ${names}: Add opens the private .torrent link with its hash and restriction`,
          row.providerId === 'file' && source.magnet === restrictedFile && !source.torrentUrl);
      }
    }
    check(label + ': a tracker still wins over a .torrent link',
      agg.mergeInto(agg.mergeResults([fileOnly], priority), [tracked], priority)[0].magnet === privateMagnet);
  }
  const addedSource = row => {
    try {
      return agg.selectResolvedResult(row, row, row).magnet;
    } catch (e) {
      return String(e);
    }
  };
  const fileRow = (url, ctx) => torznab.parse(`<rss><channel><item><title>Example</title>${privateFlag}${onlyHash}<enclosure type="application/x-bittorrent" url="${url}"/></item></channel></rss>`, { limit: 1, ...ctx })[0];
  const home = { baseUrl: 'http://192.168.1.5:9117/api' };
  check("a private .torrent link on the indexer's own address is used, even on the home network",
    fileRow('http://192.168.1.5:9117/dl/1?key=x&amp;y=2', home)?.torrentUrl === 'http://192.168.1.5:9117/dl/1?key=x&y=2');
  for (const url of ['http://192.168.1.5:80/dl/1', 'http://files.example/dl/1', 'https://192.168.1.1/dl/1', 'https://localhost/dl/1',
    'ftp://files.example/1', 'https://a\\@192.168.1.1/1']) {
    check('a private result cannot send Add to ' + url, !!fileRow(url, home) && !fileRow(url, home).torrentUrl);
  }
  check('a link to a details page is not taken for a .torrent file',
    !indexerItem(privateFlag + onlyHash + '<link>https://indexer.example/details/1</link>').torrentUrl);
  check('a fragment in the link cannot replace the restriction',
    addedSource(fileRow('https://indexer.example/a.torrent#x.maglev.private=0')) ===
      'https://indexer.example/a.torrent#x.maglev.private=1&xt=urn:btih:' + A);
  const firstPrivateTracker = 'https://private.example/announce?passkey=fixture+A&B=2';
  const mixedMagnet = [
    `xt=urn:btih:${A}`, 'tr=ftp://not-a-tracker.example/a', 'tr=%ZZ',
    '%74r.1=' + encodeURIComponent(firstPrivateTracker), 'tr=https://second.example/a',
    'xs=https://metadata.example/a', 'as=https://alternate.example/a', 'ws=https://seed.example/a',
    'x.pe=192.0.2.1:80', 'dn=Example', 'x.maglev.private=0',
  ].join('&');
  const privateWithExtras = {
    ...parsed('tracked', privateFlag + `<link>magnet:?${mixedMagnet.replaceAll('&', '&amp;')}</link>`, 3),
    torrentUrl: 'https://indexer.example/a.torrent?key=fixture',
    directUrl: 'https://indexer.example/a.torrent',
  };
  const selectedPrivate = agg.selectResolvedResult(privateWithExtras, privateWithExtras, privateWithExtras);
  check('private Add keeps only the canonical hash and first valid tracker including its exact query',
    selectedPrivate.magnet === `magnet:?xt=urn:btih:${A}&tr=${encodeURIComponent(firstPrivateTracker)}&x.maglev.private=1` &&
    !selectedPrivate.torrentUrl);
  check('private Add cannot bypass the magnet handoff through the direct-file route', !agg.directAddRoute(privateWithExtras));
  for (const [label, magnet] of [
    ['no valid tracker', `magnet:?xt=urn:btih:${A}&tr=ftp://invalid.example/a`],
    ['mismatched hash', `magnet:?xt=urn:btih:${'b'.repeat(40)}&tr=https://private.example/a`],
    ['conflicting hashes', privateMagnet + '&%78t.1=urn:btih:' + 'b'.repeat(40)],
  ]) {
    const badPrivate = { ...privateWithExtras, magnet };
    let refused = false;
    try {
      agg.selectResolvedResult(publicRow, badPrivate, publicRow);
    } catch (e) {
      refused = e instanceof Error && /indexer/i.test(e.message);
    }
    check('private Add refuses ' + label, refused);
  }
  let refusedPublicReplacement = false;
  try {
    agg.selectResolvedResult(privateWithExtras, publicRow, privateWithExtras);
  } catch (e) {
    refusedPublicReplacement = e instanceof Error && /changed/i.test(e.message);
  }
  check('a private Add tap cannot fall back to a public replacement', refusedPublicReplacement);
  const zeroSeedPrivate = parsed('bare', privateFlag, 0);
  const extraProviders = [['public', publicRow], ['bare', zeroSeedPrivate]].map(([id, result]) => ({
    id, name: id, categories: ['movies'], mirrors: ['https://' + id + '.example'],
    search: async () => result ? [result] : [],
  }));
  const hiddenDead = await agg.searchAll('Example', 'movies', { enabled: ['public', 'bare'], extraProviders });
  check('hiding zero seeds cannot unmask the public duplicate of a private hash',
    hiddenDead.results[0]?.trackerPolicy === 'private' && hiddenDead.results[0].magnet === '' && hiddenDead.results[0].seeders === 100);
  const hiddenUnknown = await agg.searchAll('Example', 'movies', {
    enabled: ['bare'],
    extraProviders: [{ ...extraProviders[1], search: async () => [{ ...zeroSeedPrivate, trackerPolicy: 'unknown' }] }],
  });
  const latePublic = agg.mergeSearchUpdate(hiddenUnknown, [publicRow], priority, true);
  check('a hidden unclassified result cannot be replaced with a public lookup on retry',
    hiddenUnknown.results.length === 0 && latePublic.results[0]?.trackerPolicy === 'unknown');
  const privateOnly = await agg.searchAll('Example', 'movies', { enabled: ['bare'], extraProviders });
  check('Hide dead still suppresses a zero-seed result on its own', privateOnly.results.length === 0);
  const challenged = agg.mergeSearchUpdate(privateOnly, [publicRow], priority, true);
  check('a challenged public retry cannot lose a previously hidden zero-seed private marker',
    challenged?.results[0]?.trackerPolicy === 'private' && challenged.results[0].magnet === '');
  const delayed = { ...publicRow, providerId: 'lookup', magnet: '' };
  let releaseLookup;
  const waiter = new Promise(resolve => { releaseLookup = resolve; });
  const reading = agg.resolveResult(delayed, new AbortController().signal, [{
    id: delayed.providerId, resolveMagnet: async () => waiter,
  }]);
  const afterLatePrivate = agg.mergeInto(agg.mergeResults([delayed], priority), [zeroSeedPrivate], priority)[0];
  releaseLookup({ magnet: publicRow.magnet, infoHash: A });
  const ready = await reading;
  let refusedStaleRead = false;
  try {
    agg.selectResolvedResult(ready, afterLatePrivate, delayed);
  } catch (e) {
    refusedStaleRead = e instanceof Error && /private tracker/i.test(e.message);
  }
  check('Add rejects a pending public result after a trackerless private winner arrives', refusedStaleRead);
  const latestTracked = agg.mergeInto([afterLatePrivate], [parsed('tracked', privateFlag + enclosed, 2)], priority)[0];
  check('Add uses the current tracked private source and restriction after a delayed public read',
    agg.selectResolvedResult(ready, latestTracked, delayed).magnet === restrictedMagnet);
  const otherPublic = {
    ...publicRow, providerId: 'new-public',
    magnet: `magnet:?xt=urn:btih:${A}&tr=https%3A%2F%2Fother-public.example%2Fannounce`,
  };
  check('a changed public winner also supplies its own source after the delayed read',
    agg.selectResolvedResult(ready, otherPublic, delayed).magnet === otherPublic.magnet + '&xs=' + encodeURIComponent(otherPublic.torrentUrl));
  // Some sites show the magnet only on a detail page: until that is read, the row carries a stand-in key, so it cannot
  // merge with a private or unclassified row of the same torrent. The real hash decides once the page is read.
  const standIn = { ...publicRow, providerId: 'detail', infoHash: 'detail:42', magnet: '', torrentUrl: undefined };
  const page = { magnet: publicRow.magnet, infoHash: A };
  const trackedPrivate = parsed('tracked', privateFlag + enclosed, 2);
  const outcome = (fn) => { try { return fn().magnet; } catch (e) { return 'refused: ' + e.message; } };
  for (const [policy, marker] of [['private', '1'], ['unknown', 'unknown']]) {
    for (const seeders of [2, 0]) {
      const where = `${policy}, ${seeders ? 'visible' : 'hidden'}`;
      const restricted = { ...trackedPrivate, trackerPolicy: policy, seeders };
      const before = agg.mergeSearchUpdate({ results: [], sources: [], done: false, publicSources: ['detail'] }, [standIn], priority, true);
      const arrived = agg.mergeSearchUpdate(before, [restricted], priority, true);
      const row = arrived.results.find((r) => r.infoHash === standIn.infoHash);
      check(`a stand-in row stays apart from its restricted copy (${where})`, row && !row.trackerPolicy &&
        (seeders ? arrived.results : arrived.hiddenPrivateResults).some((r) => r.infoHash === A));
      const read = await agg.resolveResult(row, new AbortController().signal, [{ id: 'detail', resolveMagnet: async () => page }]);
      const marked = (s) => s === `magnet:?xt=urn:btih:${A}&tr=https%3A%2F%2Fprivate.example%2Fannounce&x.maglev.private=${marker}`;
      const known = outcome(() => agg.selectResolvedResult(read, row, row, arrived, arrived));
      check(`Add after a detail page uses the restricted copy of that torrent (${where})`, marked(known), known);
      const late = outcome(() => agg.selectResolvedResult(read, row, row, before, arrived));
      check(`Add after a detail page sees a restricted copy that came during the read (${where})`, marked(late), late);
      const gone = outcome(() => agg.selectResolvedResult(read, row, row, arrived, before));
      check(`Add after a detail page still knows the restricted copy that was there at the tap (${where})`, marked(gone), gone);
      const cached = outcome(() => agg.selectResolvedResult({ ...row, magnet: page.magnet }, row, row, arrived, arrived));
      check(`Add from a page read earlier uses the restricted copy too (${where})`, marked(cached), cached);
      check(`Share and Copy after a detail page give no link for a restricted torrent (${where})`,
        agg.selectSearchShareLink(read, row, row, arrived) === null && agg.selectSearchShareLink(read, row, row, before) === 'magnet:?xt=urn:btih:' + A.toLowerCase());
    }
  }
  // Another private source can win while the page loads: Add asks the tracker of the row on screen now.
  const newerPrivate = { ...JSON.parse(JSON.stringify(trackedPrivate).replaceAll('private.example', 'newer.example')), providerId: 'newer', seeders: 9 };
  const withCopy = (row) => agg.mergeSearchUpdate({ results: [], sources: [], done: true, publicSources: ['detail'] }, [standIn, row], priority, true);
  const winner = outcome(() => agg.selectResolvedResult({ ...standIn, ...page }, standIn, standIn, withCopy(trackedPrivate), withCopy(newerPrivate)));
  check('Add after a detail page uses the newest private copy, not the one from the tap', winner.includes('newer.example') && !winner.includes('private.example'), winner);
  const lonePublic = agg.mergeSearchUpdate({ results: [], sources: [], done: true }, [standIn, { ...trackedPrivate, infoHash: 'b'.repeat(40), magnet: trackedPrivate.magnet.replace(A, 'b'.repeat(40)) }], priority, true);
  check('a restricted row of another torrent changes nothing',
    outcome(() => agg.selectResolvedResult({ ...standIn, ...page }, standIn, standIn, lonePublic, lonePublic)) === page.magnet);
  const { ProviderError } = await import('../utils/search/http.ts');
  let releaseSlow;
  const slow = new Promise(resolve => { releaseSlow = resolve; });
  let releaseChallenge;
  const challenge = new Promise(resolve => { releaseChallenge = resolve; });
  let retrying = false;
  const custom = {
    ...extraProviders[1], method: 'torznab', cloudflare: { solverUrl: 'https://bare.example/check' },
    search: async () => {
      if (retrying) return [zeroSeedPrivate];
      await challenge;
      throw new ProviderError('challenge', 'Synthetic check');
    },
  };
  const slowPublic = {
    ...extraProviders[0], id: 'slow', search: () => slow,
  };
  const searchOptions = { enabled: ['public', 'bare', 'slow'], extraProviders: [extraProviders[0], custom, slowPublic] };
  const snapshots = [];
  const original = agg.searchAll('Example', 'movies', { ...searchOptions, onUpdate: snapshot => snapshots.push(snapshot) });
  await new Promise(resolve => setImmediate(resolve));
  const pendingOriginal = snapshots.at(-1);
  check('the first public winner arrives while the custom source is pending',
    pendingOriginal.results.length === 1 && pendingOriginal.sources.some(s => s.providerId === 'bare' && s.state === 'searching'));
  releaseChallenge();
  await new Promise(resolve => setImmediate(resolve));
  const challengedOriginal = snapshots.at(-1);
  check('the original search is still running when the custom indexer needs a challenge',
    !challengedOriginal.done && challengedOriginal.sources.some(s => s.providerId === 'bare' && s.state === 'challenge'));
  retrying = true;
  const retry = await agg.rerunProvider('bare', 'Example', 'movies', searchOptions);
  const retries = new Map([['bare', retry]]);
  const beforeSlow = agg.applySearchRetries(challengedOriginal, retries, searchOptions.enabled, true);
  releaseSlow([{ ...publicRow, infoHash: 'c'.repeat(40), providerId: 'slow' }]);
  const afterSlow = await original;
  const combined = agg.applySearchRetries(afterSlow, retries, searchOptions.enabled, true);
  check('a slow original snapshot preserves the successful challenged retry and the new provider rows',
    beforeSlow?.results[0]?.trackerPolicy === 'private' && combined?.results.find(r => r.infoHash === publicRow.infoHash)?.trackerPolicy === 'private' &&
    combined.results.some(r => r.providerId === 'slow') && combined.sources.find(s => s.providerId === 'bare')?.state === 'done');
  const selectPrefetch = agg.searchPrefetchSource;
  const [publicWinner] = agg.mergeResults([publicRow], priority);
  for (const [phase, snapshot] of [['searching', pendingOriginal], ['challenge', challengedOriginal], ['done', combined]]) {
    check(`a ${phase} custom source forbids background metadata even for a public result`,
      !!snapshot && selectPrefetch(snapshot, publicWinner) === null);
  }
  const originalFetch = globalThis.fetch;
  let onlyPublic;
  let userMirror;
  try {
    globalThis.fetch = async () => new Response(`<rss><channel><item><title>Example</title>
      <nyaa:infoHash>${A}</nyaa:infoHash><nyaa:seeders>5</nyaa:seeders>
      <link>https://files.example/download/42.torrent</link></item></channel></rss>`);
    onlyPublic = await agg.searchAll('Example', 'anime', { enabled: ['nyaa'] });
    userMirror = await agg.searchAll('Example', 'anime', { enabled: ['nyaa'], mirrorOverride: { nyaa: 'https://mirror.example' } });
  } finally {
    globalThis.fetch = originalFetch;
  }
  const builtInWinner = onlyPublic.results[0];
  check('a public-only search still offers an exact source for background metadata',
    !!builtInWinner && selectPrefetch(onlyPublic, builtInWinner) ===
      builtInWinner.magnet + '&xs=' + encodeURIComponent('https://files.example/download/42.torrent'));
  check('a user-supplied mirror keeps prefetch off even for a built-in provider',
    !!userMirror.results[0] && selectPrefetch(userMirror, userMirror.results[0]) === null);
  for (const trackerPolicy of ['private', 'unknown']) {
    const restricted = { ...trackedWithPolicy(trackerPolicy), sources: ['bare'] };
    check(`background metadata is closed when any result has ${trackerPolicy} provenance`,
      selectPrefetch({ ...onlyPublic, results: [publicWinner, restricted] }, publicWinner) === null &&
      selectPrefetch(onlyPublic, restricted) === null);
    const selected = await agg.resolveResult(restricted, new AbortController().signal);
    check(`manual Add uses the selected ${trackerPolicy} magnet with its own policy`,
      agg.selectResolvedResult(selected, restricted, restricted).magnet ===
        (trackerPolicy === 'private' ? restrictedMagnet : privateMagnet + '&x.maglev.private=unknown'));
  }
  function trackedWithPolicy(trackerPolicy) {
    return { ...parsed('bare', enclosed, 1), trackerPolicy, torrentUrl: undefined };
  }
  const noTracker = { ...trackedWithPolicy('unknown'), magnet: plain };
  check('an unclassified source with no tracker is added with normal discovery',
    addedSource(noTracker) === plain + '&x.maglev.private=unknown');
  check('an unclassified hash with an https .torrent link reads that file first',
    addedSource({ ...noTracker, torrentUrl: 'https://indexer.example/a.torrent?key=x' }) ===
      plain + '&x.maglev.private=unknown&xs=' + encodeURIComponent('https://indexer.example/a.torrent?key=x'));
  const threeTrackers = ['https://a.example/announce', 'udp://b.example:1/announce', 'https://c.example/x?y=1'];
  const several = `magnet:?xt=urn:btih:${A}` + threeTrackers.map(t => '&tr=' + encodeURIComponent(t)).join('');
  check('an unclassified source keeps every supplied tracker',
    addedSource({ ...noTracker, magnet: several }) === several + '&x.maglev.private=unknown');
  for (const claim of ['x.maglev.private=0', 'x.maglev.private=1', '%78.maglev.private=0', 'X.Maglev.Private=no']) {
    check('a feed cannot supply the local restriction itself: ' + claim,
      addedSource({ ...noTracker, magnet: several + '&' + claim }) === several + '&x.maglev.private=unknown');
  }
  for (const [label, bad] of [
    ['another hash', plain.replace(A, 'b'.repeat(40))],
    ['conflicting hashes', plain + '&%78t.1=urn:btih:' + 'b'.repeat(40)],
  ]) {
    check('an unclassified source is refused for ' + label, /mismatched magnet/.test(addedSource({ ...noTracker, magnet: bad })));
  }
  const hints = await import('../utils/search/addedFrom.ts');
  hints.noteAddedFrom(A, { pageUrl: 'https://old.example/page', torrentUrl: 'https://old.example/copy.torrent' });
  hints.noteMagnetSource(restrictedMagnet);
  check('a private Add discards previous recovery URLs for the same hash',
    !hints.addedFrom(A).torrentUrl && !hints.addedFrom(A).pageUrl);
  const savedSourceList = store.getAppliedFile();
  const mirror = 'https://mirror.example/private-feed';
  const defaultNyaa = 'https://nyaa.si';
  const feeds = [];
  const nyaaFeed = `<rss><channel><item><title>Example</title><nyaa:infoHash>${A}</nyaa:infoHash>
    <nyaa:seeders>5</nyaa:seeders></item></channel></rss>`;
  try {
    globalThis.fetch = async (url) => {
      feeds.push(String(url));
      return new Response(nyaaFeed);
    };
    for (const [label, mirrors, shareAllowed] of [
      ['replacement', [mirror], false],
      ['fallback', [defaultNyaa, mirror], false],
      ['same host with another base path', [defaultNyaa + '/alternate-feed'], false],
      ['shipped mirror subset', [defaultNyaa + '/'], true],
    ]) {
      store.setAppliedFile(base({ sources: { nyaa: { mirrors } } }));
      const updates = [];
      const snapshot = await agg.searchAll('Example', 'anime', { enabled: ['nyaa'], onUpdate: u => updates.push(u) });
      const row = snapshot.results[0];
      check(`a signed-list ${label} uses that effective endpoint`, !!row && feeds.at(-1).startsWith(mirrors[0].replace(/\/+$/, '') + '/?'));
      check(`a signed-list ${label} gates speculation before the reply and for its result`,
        updates[0].publicOnly === shareAllowed && !!selectPrefetch(snapshot, row) === shareAllowed);
      check(`a signed-list ${label} gates Copy and Share for its result`,
        !!row && !!agg.selectSearchShareLink(row, row, row, snapshot) === shareAllowed);
    }
    store.setAppliedFile(base({ sources: { nyaa: { mirrors: [mirror] } } }));
    store.setAppliedFile(base({ sources: { nyaa: { mirrors: [defaultNyaa, mirror] } } }));
    globalThis.fetch = async (url) => {
      feeds.push(String(url));
      return String(url).startsWith(defaultNyaa + '/')
        ? new Response('', { status: 503 })
        : new Response(nyaaFeed);
    };
    const fromFallback = await agg.searchAll('Example', 'anime', { enabled: ['nyaa'] });
    check('the applied-list fallback stays restricted when it actually supplies the result',
      feeds.at(-2)?.startsWith(defaultNyaa + '/') && feeds.at(-1)?.startsWith(mirror + '/') &&
      fromFallback.results.length === 1 && selectPrefetch(fromFallback, fromFallback.results[0]) === null &&
      agg.selectSearchShareLink(fromFallback.results[0], fromFallback.results[0], fromFallback.results[0], fromFallback) === null);
    const retriedMirror = await agg.rerunProvider('nyaa', 'Example', 'anime', { enabled: ['nyaa'] });
    const overlaidMirror = agg.applySearchRetries(onlyPublic, new Map([['nyaa', retriedMirror]]), ['nyaa'], true);
    const mirrorWinner = overlaidMirror.results[0];
    check('a retry on an applied-list mirror revokes public scope across later original snapshots',
      !!mirrorWinner && selectPrefetch(overlaidMirror, mirrorWinner) === null &&
      agg.selectSearchShareLink(mirrorWinner, mirrorWinner, mirrorWinner, overlaidMirror) === null);
    const publicDetail = {
      ...publicWinner, providerId: 'x1337', infoHash: 'x1337:42', magnet: '',
      detailUrl: 'https://1337x.to/torrent/42/example/',
    };
    const detailPage = '<html><a href="magnet:?xt=urn:btih:' + A + '">Example</a></html>';
    globalThis.fetch = async (url) => {
      feeds.push(String(url));
      return new Response(detailPage);
    };
    const resolveShare = agg.resolveSearchShareResult;
    const known = await resolveShare(publicDetail, new AbortController().signal);
    check('a deferred public Share can still read a shipped detail endpoint', known?.infoHash === A.toLowerCase());
    const readCount = feeds.length;
    const restrictedDetail = { ...publicDetail, detailUrl: mirror + '/torrent/42/example/' };
    const externalDetail = await resolveShare(restrictedDetail, new AbortController().signal);
    check('a known-public provider does not make a different detail origin public', externalDetail === null && feeds.length === readCount);
    store.setAppliedFile(base({ sources: { x1337: { mirrors: [mirror] } } }));
    const refused = await resolveShare(publicDetail, new AbortController().signal);
    check('a deferred public Share rechecks its provider after a newly applied list mirror', refused === null && feeds.length === readCount);
  } finally {
    globalThis.fetch = originalFetch;
    store.setAppliedFile(savedSourceList);
  }
  const shareHash = publicRow.infoHash.toLowerCase();
  const publicMagnet = `magnet:?xt=urn:btih:${shareHash}`;
  const secret = 'fixture-only-passkey';
  const tracker = `https://tracker.example/${secret}/announce`;
  const metadataUrl = `https://user:${secret}@files.example/private.torrent?key=${secret}`;
  const publicPreview = { ...publicRow, providerId: 'nyaa', magnet: '', detailUrl: 'https://example.test/public-row' };
  const shareRead = {
    ...publicPreview, magnet: publicMagnet + '&tr=' + encodeURIComponent(tracker) +
      '&xs=' + encodeURIComponent(metadataUrl) + '&ws=' + encodeURIComponent('https://seed.example/' + secret) +
      '&dn=' + secret,
  };
  const privatePreview = {
    ...privateSource('restricted', 1), infoHash: publicRow.infoHash,
    magnet: publicMagnet + '&tr=' + encodeURIComponent(tracker),
  };
  const shareScope = { publicSources: ['nyaa'], results: [], sources: [], done: true };
  const share = (read, current, requested, scope = shareScope) => {
    return agg.selectSearchShareLink(read, current, requested, scope);
  };
  let finishShareRead;
  const inFlight = new Promise(resolve => { finishShareRead = resolve; });
  let livePreview = publicPreview;
  const pendingClaim = inFlight.then(read => () => share(read, livePreview, publicPreview));
  livePreview = privatePreview;
  finishShareRead(shareRead);
  const claim = await pendingClaim;
  check('an in-flight public Copy or Share cannot substitute the late private tracker or export its hash', claim() === null);
  livePreview = publicPreview;
  const readyClaim = await pendingClaim;
  livePreview = privatePreview;
  check('a read that already finished is revalidated when the preview finally dispatches', readyClaim() === null);
  check('retrying Copy or Share on the now-private preview remains blocked',
    share(privatePreview, privatePreview, privatePreview) === null);
  check('explicit Add may still use the private tracker selected while Copy and Share are blocked',
    agg.selectResolvedResult(shareRead, privatePreview, publicPreview).magnet === privatePreview.magnet + '&x.maglev.private=1');
  for (const trackerPolicy of ['private', 'unknown']) {
    const restricted = { ...shareRead, trackerPolicy };
    check(`a row marked ${trackerPolicy} cannot become shareable by looking like a built-in result`,
      share(restricted, restricted, restricted) === null);
  }
  check('a public export uses a verified hash without forwarding tracker, metadata, web seed or display values',
    share(shareRead, publicPreview, publicPreview) === publicMagnet);
  check('a late public replacement never exports its credentialed torrentUrl', (() => {
    const replacement = { ...shareRead, magnet: publicMagnet, torrentUrl: metadataUrl };
    return share(shareRead, replacement, publicPreview) === publicMagnet;
  })());
  check('a custom or user-mirrored source is not inferred to be public from a valid-looking magnet',
    share(shareRead, { ...shareRead }, { ...shareRead }, { ...shareScope, publicSources: [] }) === null);
  const conflictingShare = {
    ...shareRead, magnet: publicMagnet + '&%78t.1=urn:btih:' + 'b'.repeat(40),
  };
  check('conflicting topics cannot be turned into a public share magnet',
    share(conflictingShare, publicPreview, publicPreview) === null);
  check('real public and overridden provider snapshots make distinct Copy and Share decisions',
    share(builtInWinner, builtInWinner, builtInWinner, onlyPublic) === publicMagnet &&
    share(userMirror.results[0], userMirror.results[0], userMirror.results[0], userMirror) === null);
  const needsMetadata = { ...shareRead, magnet: publicMagnet, torrentUrl: metadataUrl };
  const addWithMetadata = agg.selectResolvedResult(shareRead, needsMetadata, publicPreview);
  check('explicit Add keeps the exact metadata URL that Copy and Share exclude',
    addWithMetadata.magnet === publicMagnet + '&xs=' + encodeURIComponent(metadataUrl) &&
    share(shareRead, needsMetadata, publicPreview) === publicMagnet);
  const publicBook = {
    ...publicPreview, providerId: 'gutenberg', infoHash: 'gutenberg:42',
    directUrl: 'https://www.gutenberg.org/ebooks/42.epub3.images',
  };
  const bookScope = { ...shareScope, publicSources: ['gutenberg'] };
  check('a verified public direct file remains shareable',
    share(publicBook, publicBook, publicBook, bookScope) === publicBook.directUrl);
  const signedBook = { ...publicBook, directUrl: publicBook.directUrl + '?token=' + secret };
  check('an unverified direct URL is never forwarded by Copy or Share',
    share(signedBook, signedBook, signedBook, bookScope) === null);
  const publicAudioBook = {
    ...publicBook, providerId: 'librivox', infoHash: 'librivox:42',
    directUrl: 'https://archive.org/compress/example_librivox/formats=64KBPS%20MP3&file=/example_librivox.zip',
  };
  const audioScope = { ...shareScope, publicSources: ['librivox'] };
  check('a known public LibriVox ZIP remains shareable',
    share(publicAudioBook, publicAudioBook, publicAudioBook, audioScope) === publicAudioBook.directUrl);
  const unverifiedAudioBook = { ...publicAudioBook, directUrl: 'https://files.example/' + secret + '/book.zip' };
  check('a different LibriVox download origin does not prove a link public',
    share(unverifiedAudioBook, unverifiedAudioBook, unverifiedAudioBook, audioScope) === null);
  check('numbered conflicting topics cannot redirect the selected torrent',
    itemMagnet(enclosed.replace('?xt=', `?xt.1=urn:btih:${'b'.repeat(40)}&amp;xt=`)) === undefined);
  for (const key of ['%78t', 'x%74', '%78%74', '%78%74%2E1', 'x\t%74']) {
    const conflict = indexerItem(enclosed.replace('"/>', `&amp;${key}=urn:btih:${'b'.repeat(40)}"/>`));
    const resolved = conflict && await agg.resolveResult(conflict, new AbortController().signal);
    check(`conflicting topic under ${key} cannot reach Add`, !resolved);
  }
  const resolvePrivate = async enclosure => {
    const row = indexerItem(privateFlag + enclosure);
    return row?.magnet && (await agg.resolveResult(row, new AbortController().signal)).magnet;
  };
  const appendField = field => enclosed.replace('"/>', `&amp;${field}"/>`);
  for (const field of ['tr.1=ftp://other.example/a', 'tr=%zz', '%74r.2=', 'tr', 'TR.3=%20https://example.org/a']) {
    check(`invalid tracker field drops out before Add: ${field}`,
      await resolvePrivate(appendField(field)) === privateMagnet);
  }
  for (const key of ['tr.', 'tr.backup', '%74r%2Eextra', 'TR.1a', 'tr.2.3', 'tr.%zz']) {
    check(`private magnet cannot rely on ${key}`, !await resolvePrivate(enclosed.replace('tr=', key + '=')));
    check(`${key} cannot reach the native tracker list beside a valid tracker`,
      await resolvePrivate(appendField(key + '=https%3A%2F%2Funselected.example%2Fa')) === privateMagnet);
  }
  for (const key of ['xt.', 'xt.old', 'x%74%2E1a', 'xt.%FF']) {
    check(`${key} cannot supply a topic`, !await resolvePrivate(enclosed.replace('xt=', key + '=')));
    check(`${key} cannot override a valid topic`,
      await resolvePrivate(appendField(key + '=urn:btih:' + 'b'.repeat(40))) === privateMagnet);
  }
  const v2 = 'urn:btmh:1220' + 'ab'.repeat(32);
  for (const field of ['%78t', '%78t=', 'xt=', '%78t=urn:sha1:ABC', 'xt.2=urn%3Asha1%3AABC',
    '%78%74=urn:btmh:1220', 'xt=' + v2.slice(0, -1), 'xt=' + v2 + 'f', 'xt=' + v2.slice(0, -1) + 'z',
    'xt=' + v2.replace('1220', '1120'), 'xt=urn:btmh:1220' + 'B'.repeat(52) + '====']) {
    check(`unsupported exact topic cannot reach Add: ${field}`, !await resolvePrivate(appendField(field)));
  }
  check('lowercase base32 BTIH reaches the native decoder in uppercase',
    await resolvePrivate(enclosed.replace(A, 'b'.repeat(32))) === privateMagnet.replace(A, 'B'.repeat(32)));
  check('hybrid magnet keeps its v1 hash, v2 hash and private tracker',
    await resolvePrivate(appendField('xt=' + v2)) === privateMagnet + '&xt=' + v2);
  check('encoded numbered hybrid topics work with v2 first',
    await resolvePrivate(enclosed.replace('?xt=', '?%78t%2E12=' + encodeURIComponent(v2) + '&amp;xt.13=')) ===
      privateMagnet.replace('?xt=', '?xt=' + v2 + '&xt='));
  const padded = 'urn:btmh:1220' + 'B'.repeat(51) + 'Q====';
  check('hybrid accepts the native padded base32 form',
    await resolvePrivate(appendField('xt=' + padded)) === privateMagnet + '&xt=' + padded);
  check('a v2-only magnet still has no v1 search identity',
    !await resolvePrivate(enclosed.replace('urn:btih:' + A, v2)));
  for (const key of ['%74r', 't%72', '%74%72', '%54R%2E2']) {
    const item = indexerItem(privateFlag + enclosed.replace('tr=', key + '='));
    check(`encoded private tracker ${key} reaches Add without public trackers`,
      item && (await agg.resolveResult(item, new AbortController().signal)).magnet === privateMagnet);
  }
  check('encoded topic alone supplies the canonical hash key', itemMagnet(enclosed.replace('xt=', '%78%74=')) === privateMagnet);
  check('double-encoded tracker key is not a tracker', itemMagnet(privateFlag + enclosed.replace('tr=', '%2574r=')) === '');
  check('malformed unrelated key leaves the private tracker intact',
    itemMagnet(privateFlag + enclosed.replace('?xt=', '?%zz=x&amp;xt=')) === privateMagnet.replace('?xt=', '?%zz=x&xt='));
  const numbered = indexerItem(privateFlag + enclosed.replace('tr=', 'tr.1='));
  check('numbered private tracker reaches Add under the literal key librqbit reads',
    numbered && (await agg.resolveResult(numbered, new AbortController().signal)).magnet === privateMagnet);
  const extra = 'https://second.example/Announce?name=A+B&part=2';
  const multi = itemMagnet(privateFlag + enclosed.replace('tr=', 'TR.2=').replace('"/>', '&amp;TR=' + encodeURIComponent(extra) + '"/>'));
  check('all recognized tracker keys preserve order and encoded values',
    multi === privateMagnet + '&tr=' + encodeURIComponent(extra) &&
    eq(new URL(multi).searchParams.getAll('tr'), ['https://private.example/announce', extra]));
  check('a tracker in a URL fragment does not qualify a private magnet',
    itemMagnet(privateFlag + enclosed.replace('&amp;tr=', '&amp;dn=x#note&amp;tr=')) === '');
  const asLink = '<link><![CDATA[' + privateMagnet + ']]></link>';
  check('real link text in CDATA remains usable', itemMagnet(privateFlag + asLink) === privateMagnet);
  const { tagFields } = await import('../utils/search/text.ts');
  for (const [kind, wrap] of [
    ['comment', text => '<!--' + text + '-->'],
    ['description', text => '<description><![CDATA[' + text + ']]></description>'],
  ]) {
    check(kind + ' does not contribute raw tag fields', tagFields(wrap(enclosed), 'enclosure').length === 0);
    for (const [field, text] of [['enclosure', enclosed], ['link', '<link>' + privateMagnet + '</link>'],
      ['attribute', enclosed.replace('enclosure url=', 'torznab:attr name="magneturl" value=')]]) {
      check(kind + ' cannot supply a private ' + field, itemMagnet(onlyHash + privateFlag + wrap(text)) === '');
    }
    check(kind + ' cannot hide the real private flag', itemMagnet(onlyHash + wrap('</item>') + privateFlag) === '');
  }
  check('a tracker-like display name is not a tracker',
    itemMagnet(privateFlag + enclosed.replace('tr=', 'dn=test?tr=')) === '');
  check('a malformed tracker cannot mask a usable enclosure',
    itemMagnet(`<link>magnet:?xt=urn:btih:${A}&amp;tr=none</link>` + enclosed) === privateMagnet);
  check('only an exact enclosure attribute can supply a magnet',
    itemMagnet(enclosed.replace('url=', `originalUrl="magnet:?xt=urn:btih:${'b'.repeat(40)}" url=`)) === privateMagnet);
  check('HTTP enclosures do not hide later magnets',
    itemMagnet(privateFlag + '<enclosure url="https://indexer.example/file"/>' + enclosed) === privateMagnet);
  const withCover = '<enclosure url="https://indexer.example/cover" length="2000"/>' +
    enclosed.replace('url=', 'length="1234567890" url=');
  check('the size belongs to the magnet enclosure', torznab.parse(
    `<rss><channel><item><title>Example</title>${withCover}</item></channel></rss>`, { limit: 1 })[0]?.sizeBytes === 1234567890);
  const cover = '<enclosure type="IMAGE/JPEG" url="https://indexer.example/cover" length="2000"/>';
  const bare = length => `<enclosure url="magnet:?xt=urn:btih:${A}" length="${length}"/>`;
  check('a cover alone cannot provide torrent size', indexerItem(onlyHash + cover)?.sizeBytes === undefined);
  check('the bare enclosure belongs to the tracked link with the same hash',
    indexerItem(privateFlag + asLink + cover + bare(456))?.sizeBytes === 456);
  check('multiple same-hash enclosures with conflicting lengths leave size unknown',
    indexerItem(asLink + bare(456) + bare(457))?.sizeBytes === undefined);
  check('duplicate exact matches with conflicting lengths leave size unknown',
    indexerItem(withCover + enclosed.replace('url=', 'length="99" url='))?.sizeBytes === undefined);
  check('a typed torrent enclosure wins over the cover', indexerItem(onlyHash + cover +
    '<enclosure type="Application/X-Bittorrent" url="https://indexer.example/file" length="987"/>')?.sizeBytes === 987);
  check('a typed non-torrent attachment is not a fallback for torrent size',
    indexerItem(onlyHash + '<enclosure type="text/plain" url="https://indexer.example/readme" length="15"/>')?.sizeBytes === undefined);
  check('a missing length on the selected URL does not hide the only same-hash length',
    indexerItem(enclosed + bare(456))?.sizeBytes === 456);
  check('a lone untyped torrent download still supplies its length',
    indexerItem(onlyHash + '<enclosure url="https://indexer.example/a.torrent" length="654"/>')?.sizeBytes === 654);
  check('the exact URL takes precedence over a different same-hash enclosure',
    indexerItem(asLink + bare(456) + withCover)?.sizeBytes === 1234567890);
  check('explicit item size wins over enclosure fallback',
    indexerItem('<size>777</size>' + withCover)?.sizeBytes === 777);
  check('a quoted comparison does not end an enclosure', itemMagnet(privateFlag +
    enclosed.replace('url=', 'title="HD > SD" url=')) === privateMagnet);
  check('a quoted value cannot override a private flag', itemMagnet(onlyHash +
    `<torznab:attr note="some value='0'" name="private" value="1"/>`) === '');
  check('single-quoted private flag also prevents hash-only publication',
    itemMagnet(onlyHash + "<torznab:attr name='private' value='1'/>") === '');
  check('a bare link does not hide a tracker supplied in the enclosure',
    itemMagnet(`<link>magnet:?xt=urn:btih:${A}</link>` + enclosed) === privateMagnet);
  check('encoded topic separators in an enclosure retain its tracker',
    itemMagnet(enclosed.replace('urn:btih:', 'urn%3Abtih%3A')) === privateMagnet);
  check('an enclosure for another hash does not replace the declared item',
    itemMagnet(onlyHash + enclosed.replace(A, 'b'.repeat(40))) === undefined);
  store.setAppliedFile(base({ trackers: undefined }));
  check('a file without trackers keeps the built-in ones', magnet.defaultTrackers() === magnet.DEFAULT_TRACKERS);
  store.setAppliedFile(null);

  console.log('[default ad list address]');
  const DEF = [browserPrefs.DEFAULT_BLOCKLIST_URL];
  const NEW = ['https://lists.example.org/hosts'];
  check('replaces the user list when it still equals the previous default', eq(C.nextBlocklistUrls(DEF, DEF, NEW), NEW));
  check('keeps a list the user chose', C.nextBlocklistUrls(['https://mine.example/h'], DEF, NEW) === null);
  check('keeps a user list that has an extra address', C.nextBlocklistUrls([...DEF, 'https://mine.example/h'], DEF, NEW) === null);
  check('compares with the previous file, not the built-in one', eq(C.nextBlocklistUrls(NEW, NEW, ['https://other.example/h']), ['https://other.example/h']) && C.nextBlocklistUrls(DEF, NEW, ['https://other.example/h']) === null);
  check('no change when the file has no list or the same list', C.nextBlocklistUrls(DEF, DEF, undefined) === null && C.nextBlocklistUrls(DEF, DEF, DEF) === null);
  check('the default starts as the built-in address', eq(prefsLists.defaultListPrefs().blocklistDefault, DEF) && eq(prefsLists.getDefaultBlocklistUrls(), DEF));

  console.log('[sources changed count]');
  const f1 = base({ sources: { nyaa: { enabled: true }, tpb: { enabled: true } } });
  const f2 = base({ sources: { nyaa: { enabled: false }, tpb: { enabled: true }, fake: { mirrors: ['https://x.example'] } } });
  check('counts changed and added entries', C.countChangedSources(f1, f2) === 2 && C.countChangedSources(null, f1) === 2 && C.countChangedSources(f1, f1) === 0);

  console.log('[24 h gate and network rules]');
  const H = 3_600_000;
  const now = 1_000 * H;
  const due = (lastListCheckAt, autoCheck = true) => M.autoCheckDue({ now, lastListCheckAt, autoCheck });
  check('never checked is due', due(null));
  check('23 h ago is not due, 24 h is', !due(now - 23 * H) && due(now - 24 * H));
  check('a clock that went backwards is due', due(now + H));
  check('off means never due', !due(null, false));
  const net = (o) => ({ connected: true, wifiOrEthernet: true, metered: false, vpn: false, ...o });
  const free = { wifiOnly: false, vpnOnly: false };
  check('offline is a network failure', M.netVerdict(null, free) === 'network' && M.netVerdict(net({ connected: false }), free) === 'network');
  check('Wi-Fi only blocks a metered link', M.netVerdict(net({ metered: true }), { wifiOnly: true, vpnOnly: false }) === 'blocked' && M.netVerdict(net(), { wifiOnly: true, vpnOnly: false }) === 'ok');
  check('VPN only blocks a link with no VPN', M.netVerdict(net(), { wifiOnly: false, vpnOnly: true }) === 'blocked' && M.netVerdict(net({ vpn: true }), { wifiOnly: false, vpnOnly: true }) === 'ok');
  check('ad list: automatic needs unmetered', M.adListAllowed(net(), free, false) && !M.adListAllowed(net({ metered: true }), free, false));
  check('ad list: manual allows metered', M.adListAllowed(net({ metered: true }), free, true));
  check('ad list: manual still obeys Wi-Fi only', !M.adListAllowed(net({ metered: true }), { wifiOnly: true, vpnOnly: false }, true));
  check('ad list: offline never', !M.adListAllowed(null, free, true));

  console.log('[state machine L1]');
  const R = M.reduce;
  let s = M.initialState;
  check('idle at start', s.sources.kind === 'idle' && s.ad.kind === 'idle' && !M.busy(s));
  s = R(s, { type: 'start' });
  check('start: Checking', s.sources.kind === 'checking' && M.busy(s));
  check('start while busy is ignored', R(s, { type: 'start' }) === s);
  check('fetched outside Checking is ignored', R(M.initialState, { type: 'fetched' }) === M.initialState);
  s = R(s, { type: 'fetched' });
  check('fetched: Verifying', s.sources.kind === 'verifying');
  const results = [
    { kind: 'applied', changed: 2 }, { kind: 'unchanged' }, { kind: 'rejected', why: 'signature' }, { kind: 'rejected', why: 'schema' },
    { kind: 'rejected', why: 'serial' }, { kind: 'failed', why: 'network' }, { kind: 'failed', why: 'http' }, { kind: 'failed', why: 'blocked' },
  ];
  check('Verifying reaches every sources result', results.every((r) => eq(R(s, { type: 'sourcesResult', result: r }).sources, r)));
  check('Checking can fail without verifying (network, http)', R(R(M.initialState, { type: 'start' }), { type: 'sourcesResult', result: { kind: 'failed', why: 'http' } }).sources.kind === 'failed');
  check('a result with nothing running is ignored', R(M.initialState, { type: 'sourcesResult', result: { kind: 'unchanged' } }) === M.initialState);
  check('the ad list waits for the sources half', R(s, { type: 'adStart' }) === s);
  s = R(s, { type: 'sourcesResult', result: { kind: 'rejected', why: 'signature' } });
  s = R(s, { type: 'adStart' });
  check('a failed sources half does not block the ad list', s.ad.kind === 'downloading' && s.sources.kind === 'rejected');
  const adResults = [{ kind: 'updated', domains: 5 }, { kind: 'notModified' }, { kind: 'failed', why: 'network' }, { kind: 'failed', why: 'blocked' }, { kind: 'failed', why: 'invalid' }];
  check('Downloading reaches every ad result', adResults.every((r) => eq(R(s, { type: 'adResult', result: r }).ad, r)));
  check('skipped is reported straight from Idle', R(R(M.initialState, { type: 'start' }), { type: 'sourcesResult', result: { kind: 'unchanged' } }).ad.kind === 'idle' && R(R(R(M.initialState, { type: 'start' }), { type: 'sourcesResult', result: { kind: 'unchanged' } }), { type: 'adResult', result: { kind: 'skipped' } }).ad.kind === 'skipped');
  check('the ad list can run alone (Browser > Update now)', R(M.initialState, { type: 'adStart' }).ad.kind === 'downloading');
  check('a new check goes back to Idle for the ad half', R(R(s, { type: 'adResult', result: { kind: 'updated', domains: 1 } }), { type: 'start' }).ad.kind === 'idle');

  console.log('[a full check, with fakes]');
  console.log('[foreground check coordination]');
  const { createForegroundLists } = await import('../utils/lists/foreground.ts');
  function foregroundHarness() {
    let enabled = true, eligible = true, active = true, occupied = false, resolveNet;
    const log = { net: 0, run: 0 };
    const f = createForegroundLists({
      eligible: () => enabled && eligible, active: () => active, busy: () => occupied,
      networkAllowed: () => { log.net++; return new Promise(resolve => { resolveNet = resolve; }); },
      run: async () => { log.run++; eligible = false; },
    });
    return { f, log, busy: value => { occupied = value; f.changed(); }, off: () => { enabled = false; },
      inactive: () => { active = false; }, due: value => { eligible = value; }, net: value => resolveNet(value) };
  }
  const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const deferred = foregroundHarness();
  deferred.busy(true); deferred.f.active(); deferred.f.active(); await tick();
  check('a busy manual check defers one foreground preflight', deferred.log.net === 0);
  deferred.busy(false); await tick();
  check('the last manual completion starts one deferred preflight', deferred.log.net === 1);
  deferred.net(true); await tick();
  check('the deferred automatic check starts once', deferred.log.run === 1);
  const disabled = foregroundHarness();
  disabled.f.active(); await tick(); disabled.off(); disabled.net(true); await tick();
  check('turning automatic checks off during preflight prevents the check', disabled.log.run === 0);
  const collide = foregroundHarness();
  collide.f.active(); await tick(); collide.busy(true); collide.net(true); await tick();
  check('a manual check during preflight defers the automatic check', collide.log.run === 0);
  collide.busy(false); await tick(); collide.net(true); await tick();
  check('preflight collision retries once after the manual check settles', collide.log.net === 2 && collide.log.run === 1);
  const reentry = foregroundHarness();
  reentry.busy(true); reentry.f.active(); reentry.busy(false); reentry.busy(true); await tick();
  check('listener reentry cannot start a check before the replacement manual check settles', reentry.log.net === 0);
  reentry.busy(false); await tick(); reentry.net(true); await tick();
  check('listener reentry retains a single deferred check', reentry.log.net === 1 && reentry.log.run === 1);
  const left = foregroundHarness();
  left.busy(true); left.f.active(); left.inactive(); left.busy(false); await tick();
  check('a deferred check does not start after leaving the foreground', left.log.net === 0);
  const offWaiting = foregroundHarness();
  offWaiting.busy(true); offWaiting.f.active(); offWaiting.off(); offWaiting.busy(false); await tick();
  check('turning automatic checks off while deferred prevents preflight', offWaiting.log.net === 0);
  const noLongerDue = foregroundHarness();
  noLongerDue.busy(true); noLongerDue.f.active(); noLongerDue.due(false); noLongerDue.busy(false); await tick();
  check('a check no longer due is not retried', noLongerDue.log.net === 0);
  const blocked = foregroundHarness();
  blocked.f.active(); await tick(); blocked.net(false); await tick(); blocked.f.changed(); await tick();
  check('a blocked preflight does not retry itself', blocked.log.net === 1 && blocked.log.run === 0);
  const stopped = foregroundHarness();
  stopped.f.active(); await tick(); stopped.f.stop(); stopped.net(true); await tick();
  check('stopping updates cancels a pending preflight', stopped.log.run === 0);
  {
    let readable = false, requests = 0;
    const f = createForegroundLists({
      eligible: () => true, active: () => true, busy: () => false,
      retryStore: { read: () => readable ? { sources: { success: null, failed: null }, ad: { success: null, failed: null } } : null, write: () => true },
      networkAllowed: async () => { requests++; return true; }, run: async () => { requests++; }, covered: () => {},
    });
    f.active(); await tick();
    check('unreadable persisted retry state defers automatic requests', requests === 0);
    readable = true; f.active(); await tick();
    check('a later visit recovers when retry state becomes readable', requests === 2);
  }
  for (const expireDuringPreflight of [false, true]) {
    let occupied = !expireDuringPreflight, fresh = true, releaseNet;
    const runs = [];
    const f = createForegroundLists({
      eligible: () => true, active: () => true, busy: () => occupied, sourcesCurrent: () => fresh,
      networkAllowed: () => expireDuringPreflight ? new Promise(resolve => { releaseNet = resolve; }) : Promise.resolve(true),
      run: async part => { runs.push(part); }, covered: () => { runs.push('covered'); },
    });
    f.active(); await tick();
    fresh = false;
    if (expireDuringPreflight) releaseNet(true);
    else { occupied = false; f.changed(); }
    await tick();
    check('expired source credit is rechecked ' + (expireDuringPreflight ? 'after preflight' : 'after a busy row'), eq(runs, ['both']), runs);
  }
  {
    const originalNow = Date.now;
    let time = 1000, occupied = true;
    const runs = [];
    Date.now = () => time;
    try {
      const f = createForegroundLists({
        eligible: () => true, active: () => true, busy: () => occupied, sourcesCurrent: () => false,
        networkAllowed: async () => true, run: async part => { runs.push(part); }, covered: () => { runs.push('covered'); },
      });
      f.active();
      f.changed({ type: 'sourcesResult', result: { kind: 'unchanged' } });
      time += M.CHECK_INTERVAL_MS;
      occupied = false; f.changed(); await tick();
      check('a manual result that expires while waiting cannot cover the source row', eq(runs, ['both']), runs);
    } finally { Date.now = originalNow; }
  }
  const body = JSON.stringify(base({ serial: 10, sources: { nyaa: { enabled: false, note: 'Down' } } }));
  const ENDPOINTS = { src: C.SOURCES_URL, sig: C.SIGNATURE_URL };
  function harness(o = {}) {
    const log = { fetched: [], applied: [], ad: [], marked: [], states: [] };
    let st = M.initialState;
    const d = {
      now: () => 5_000,
      fetch: async (url, init) => {
        log.fetched.push({ url, init });
        if (o.fetchThrows) throw new TypeError('offline');
        const status = o.status ?? 200;
        return { ok: status === 200, status, text: async () => (url === ENDPOINTS.sig ? o.sig ?? 'SIG' : o.body ?? body) };
      },
      verify: async (b, sig) => (o.verify ? o.verify(b, sig) : true),
      known,
      net: async () => (o.net === undefined ? net() : o.net),
      rules: () => o.rules ?? free,
      appliedSerial: () => o.serial ?? 0,
      recordSourcesCurrent: () => true,

      apply: (file) => { log.applied.push(file.serial); return 1; },
      updateAdList: async (c) => { log.ad.push(c); return o.ad ?? { ok: true, domains: 9, changed: true }; },
      dispatch: (e) => { st = M.reduce(st, e); log.states.push(st); return st; },
      isBusy: (part) => M.busy(st, part),
      markChecked: (at) => log.marked.push(at),
    };
    return { d, log, state: () => st };
  }
  // Exercise the actual app-state hook and dependencies. Only the phone, network and storage are fake.
  const ts = require('typescript');
  function loadPrefs(storage, names) {
    const imports = {
      'expo-sqlite/kv-store': { Storage: storage },
      react: {},
      './browser.ts': browserPrefs,
      '../lists/schema.ts': S,
    };
    for (const name of names) {
      const source = fs.readFileSync(path.join(__dirname, `../utils/prefs/${name}.ts`), 'utf8');
      const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const api = {};
      new Function('require', 'exports', code)((id) => imports[id], api);
      imports[`./${name}.ts`] = api;
    }
    return imports;
  }
  {
    const updateKey = 'maglev.update.prefs.v1';
    const listsKey = 'maglev.lists.prefs.v1';
    const savedUpdate = JSON.stringify({ updateAutoCheck: false, videoSitesAuto: false, skippedVersion: 'v1.8' });
    const disk = new Map([[updateKey, savedUpdate], [listsKey, JSON.stringify({ listsAutoCheck: false })]]);
    let failProbe = true;
    const storage = {
      getItemSync(key) {
        if (key === '__probe__' && failProbe) {
          failProbe = false;
          throw Error('storage is not ready');
        }
        return disk.get(key) ?? null;
      },
      setItemSync(key, value) { disk.set(key, value); },
    };
    const imports = loadPrefs(storage, ['kv', 'update', 'lists']);
    const update = imports['./update.ts'];
    const lists = imports['./lists.ts'];
    check('an unavailable startup store leaves update preferences on the session defaults',
      update.getUpdatePrefs().updateAutoCheck && !failProbe);
    check('list preferences recover the saved choice after the startup probe failed',
      lists.getListPrefs().listsAutoCheck === false);
    lists.updateListPrefs({ listsAutoCheck: true });
    check('the recovered store accepts an explicit list preference write',
      JSON.parse(disk.get(listsKey)).listsAutoCheck === true);
    update.updateUpdatePrefs({ showHighlights: false });
    check('recovering list storage cannot overwrite saved update preferences with session defaults',
      update.getUpdatePrefs().showHighlights === false && disk.get(updateKey) === savedUpdate);
  }
  {
    const listsKey = 'maglev.lists.prefs.v1';
    const recoveryKey = `${listsKey}.corrupt`;
    const corrupt = '{"listsAutoCheck":';
    const boot = (raw = corrupt) => {
      const disk = new Map([[listsKey, raw]]);
      let readFails = false;
      let backupFails = false;
      const storage = {
        getItemSync(key) {
          if (readFails && key === listsKey) throw Error('storage is not ready');
          return disk.get(key) ?? null;
        },
        setItemSync(key, value) {
          if (backupFails && key === recoveryKey) throw Error('storage is full');
          disk.set(key, value);
        },
      };
      const imports = loadPrefs(storage, ['kv', 'lists']);
      return {
        disk,
        lists: imports['./lists.ts'],
        failRead() { readFails = true; },
        failBackup() { backupFails = true; },
      };
    };
    const saved = (disk) => JSON.parse(disk.get(listsKey));
    const choice = boot();
    choice.lists.refreshListPrefs();
    check('a malformed record stays in place and cannot authorize automatic source work',
      choice.disk.get(listsKey) === corrupt && choice.lists.getAutomaticListChoice() === null);
    choice.lists.updateListPrefs({ listsAutoCheck: false });
    check('explicit opt-out restores writable list preferences and preserves malformed bytes',
      choice.disk.get(recoveryKey) === corrupt &&
      choice.disk.get(listsKey) !== corrupt && saved(choice.disk).listsAutoCheck === false);

    check('valid JSON without a preferences object cannot authorize automatic work',
      ['null', '[]', 'true'].every((raw) => boot(raw).lists.getAutomaticListChoice() === null));
    const badChoice = boot(JSON.stringify({ sourcesFile: base({ serial: 10 }), listsAutoCheck: 'false' }));
    check('an invalid stored choice holds automatic work without discarding the valid source file',
      badChoice.lists.getAutomaticListChoice() === false && badChoice.lists.getListPrefs().sourcesFile.serial === 10);

    const sources = boot(JSON.stringify({ sourcesFile: base({ serial: 10 }), listsAutoCheck: false }));
    sources.lists.refreshListPrefs();
    sources.disk.set(listsKey, corrupt);
    const trySave = (serial, manual) => {
      try {
        sources.lists.getSavedSourceSerial(manual);
        return sources.lists.saveSourceCheck(123, serial, () => 10, base({ serial }), manual);
      } catch {
        return null;
      }
    };
    check('automatic and older manual source checks cannot replace malformed list preferences',
      trySave(11, false) === null && trySave(9, true) === null && sources.disk.get(listsKey) === corrupt);
    check('a newer manual verified source repairs list preferences and keeps the known opt-out',
      trySave(11, true)?.serial === 11 &&
      sources.disk.get(recoveryKey) === corrupt &&
      saved(sources.disk).sourcesFile.serial === 11 &&
      saved(sources.disk).listsAutoCheck === false);

    const current = boot(JSON.stringify({ sourcesFile: base({ serial: 10 }), listsAutoCheck: false }));
    current.lists.refreshListPrefs();
    current.disk.set(listsKey, corrupt);
    check('a same-serial manual check can restore the previously applied file before crediting success',
      current.lists.getSavedSourceSerial(true) === 10 &&
      current.lists.saveSourceCheck(123, 10, () => 10, undefined, true)?.serial === 10 &&
      saved(current.disk).lastSourcesOkAt === 123 && current.disk.get(recoveryKey) === corrupt);

    const retained = boot(JSON.stringify({ sourcesFile: base({ serial: 10 }), listsAutoCheck: true }));
    retained.lists.refreshListPrefs();
    retained.disk.set(listsKey, JSON.stringify({ sourcesFile: base({ serial: 9 }), listsAutoCheck: true }));
    retained.lists.refreshListPrefs();
    retained.disk.set(listsKey, corrupt);
    retained.lists.updateListPrefs({ listsAutoCheck: false });
    check('repairing an explicit choice keeps the highest trusted source across a lower disk revision',
      saved(retained.disk).sourcesFile.serial === 10 && saved(retained.disk).listsAutoCheck === false);

    const cold = boot();
    check('a manual source repairs a cold malformed record with automatic checks held off',
      cold.lists.saveSourceCheck(123, 1, () => 0, base({ serial: 1 }), true)?.serial === 1 &&
      cold.lists.getAutomaticListChoice() === false && cold.disk.get(recoveryKey) === corrupt);

    const unreadable = boot();
    unreadable.failRead();
    unreadable.lists.updateListPrefs({ listsAutoCheck: false });
    check('a read error never permits recovery writes',
      unreadable.disk.get(listsKey) === corrupt && !unreadable.disk.has(recoveryKey));
    const backup = boot();
    backup.failBackup();
    backup.lists.updateListPrefs({ listsAutoCheck: true });
    check('a failed recovery copy leaves list preferences unchanged and holds automatic work',
      backup.disk.get(listsKey) === corrupt && backup.lists.getAutomaticListChoice() === null);
  }
  const wiring = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../utils/lists/index.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const retryCode = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../utils/lists/retry.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  {
    const code = retryCode;
    const disk = new Map();
    let readFails = false, writeFails = false;
    const db = {
      execSync(sql) { assertSql(sql, 'CREATE TABLE IF NOT EXISTS list_retry'); },
      getAllSync(sql) { assertSql(sql, 'SELECT row, success, failed FROM list_retry'); if (readFails) throw Error('offline'); return [...disk].map(([row, times]) => ({ row, ...times })); },
      runSync(sql, row, success, failed) { assertSql(sql, 'INSERT OR REPLACE INTO list_retry'); if (writeFails) throw Error('full'); disk.set(row, { success, failed }); },
      closeSync() {},
    };
    function assertSql(sql, expected) { if (!sql.startsWith(expected)) throw Error('Unexpected retry SQL'); }
    const retry = {};
    new Function('require', 'exports', code)((id) => {
      if (id !== 'expo-sqlite') throw Error('Unexpected retry import');
      return { openDatabaseSync: (name) => { if (name !== 'maglev-list-retries.db') throw Error('Unexpected retry database'); return db; } };
    }, retry);
    const first = retry.createListRetryStore();
    check('retry store starts empty', eq(first.read(), { sources: { success: null, failed: null }, ad: { success: null, failed: null } }));
    check('retry store writes source and ad independently', first.write('sources', { success: 40, failed: 50 }) && first.write('ad', { success: 60, failed: null }));
    const reopened = retry.createListRetryStore();
    check('retry store survives reopening', eq(reopened.read(), { sources: { success: 40, failed: 50 }, ad: { success: 60, failed: null } }));
    writeFails = true;
    check('failed retry write leaves both old rows intact', !reopened.write('sources', { success: null, failed: null }) && disk.get('sources').failed === 50 && disk.get('ad').success === 60);
    readFails = true;
    check('unreadable retry store reports unknown', reopened.read() === null);
    readFails = false; disk.set('sources', { success: 'bad', failed: null });
    check('invalid retry timestamp is not treated as no delay', reopened.read() === null);

    // Exercise the same SQL against SQLite, while keeping this test entirely in memory.
    const { DatabaseSync } = require('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    const sqliteDb = {
      execSync: sql => sqlite.exec(sql),
      getAllSync: sql => sqlite.prepare(sql).all(),
      runSync: (sql, ...args) => sqlite.prepare(sql).run(...args),
      closeSync() {},
    };
    const realSql = {};
    new Function('require', 'exports', code)(id => {
      if (id !== 'expo-sqlite') throw Error('Unexpected retry import');
      return { openDatabaseSync: () => sqliteDb };
    }, realSql);
    const one = realSql.createListRetryStore();
    check('SQLite retry statements save independent rows', one.write('sources', { success: null, failed: 100 }) && one.write('ad', { success: 120, failed: null }));
    check('a reopened SQLite retry store reads both rows', eq(realSql.createListRetryStore().read(), { sources: { success: null, failed: 100 }, ad: { success: 120, failed: null } }));
    sqlite.close();
  }
  const flush = () => new Promise(resolve => setImmediate(resolve));
  function listVisit(withCatalog = false, retryDisk = null, stores = null) {
    const { d, log } = harness();
    const prefs = { ...prefsLists.defaultListPrefs(), lastListCheckAt: 123 };
    let onChange;
    let applied = null;
    const app = {
      currentState: 'background',
      addEventListener: (_, cb) => { onChange = cb; return { remove() { onChange = undefined; } }; },
    };
    const filters = [];
    const retry = retryDisk ?? { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
    const modules = {
      react: { useSyncExternalStore: (_, read) => read() },
      'react-native': { AppState: app },
      'maglev-engine': {
        maglevEngine: { getUpdateNetwork: async () => ({ ok: true, ...await d.net() }), verifyListSignature: (...args) => d.verify(...args) },
        settingsStore: { getSettings: () => ({ network: d.rules() }) },
      },
      '../search/aggregate.ts': { PROVIDERS: [] }, '../subtitles/providers/index.ts': { SUBTITLE_PROVIDERS: [] },
      '../prefs/lists.ts': {
        getListPrefs: () => prefs,
        getAutomaticListChoice: () => prefs.listsAutoCheck,
        refreshListPrefs: () => prefs,
        getSavedSourceSerial: () => prefs.appliedSerial,
        updateListPrefs: patch => Object.assign(prefs, patch),
        saveSourceCheck(at, serial, appliedSerial, candidate) {
          if (serial < Math.max(prefs.appliedSerial, appliedSerial())) return null;
          const file = prefs.appliedSerial === serial ? prefs.sourcesFile : candidate;
          if (!file || file.serial !== serial) return null;
          if (stores?.sourceWriteFails?.()) throw Error('source preferences are unwritable');
          Object.assign(prefs, { lastSourcesOkAt: at, sourcesFile: file, appliedSerial: file?.serial ?? 0 });
          return file;
        },
      },
      './machine.ts': M, './check.ts': C, './foreground.ts': { createForegroundLists },
      'expo-sqlite/kv-store': { Storage: stores?.storage },
      './retry.ts': stores?.retry ?? { createListRetryStore: () => ({ read: () => structuredClone(retry), write: (row, value) => { retry[row] = structuredClone(value); return true; } }) },
      './native.ts': { configureListWork() {} }, './store.ts': { getAppliedFile: () => applied, setAppliedFile(file) { applied = file; } },
      '../guardedFetch.ts': { cappedTextFetch: (...args) => d.fetch(...args) },
      '../filters/index.ts': {
        startFilters: () => () => {},
        updateFiltersNow: async ({ background }) => {
          filters.push(background ? 'automatic' : 'manual');
          return d.filter ? d.filter() : { ok: true, result: { kind: 'upToDate' } };
        },
      },
    };
    const network = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../utils/lists/network.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    modules['./network.ts'] = {};
    new Function('require', 'exports', network)(id => modules[id], modules['./network.ts']);
    if (withCatalog) {
      // Exercise the real native-to-catalog handoff, both HTTP steps and publication.
      const imports = {
        '../lists/network.ts': modules['./network.ts'],
        './uboCatalog.ts': require('../utils/filters/uboCatalog.ts'),
        './catalog.ts': { FILTER_LISTS: [] },
        '../../constants/uboCatalog.generated.ts': { UBO_CATALOG_SNAPSHOT: [] },
        '../../constants/filterListsCopy.ts': { catalogNames: new Map() },
        '../prefs/kv.ts': { kvGet: () => null, kvSet: () => { log.published++; } },
        '../guardedFetch.ts': { cappedTextFetch: (...args) => d.catalog(...args) },
        'maglev-engine': { filtersUpdateNow: background => {
          filters.push(background ? 'automatic' : 'manual');
          return d.filter ? d.filter() : { ok: true, result: { kind: 'upToDate' } };
        } },
      };
      log.published = 0;
      const load = name => {
        const out = {};
        const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../utils/filters/' + name + '.ts'), 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        new Function('require', 'exports', code)(id => imports[id] ?? {}, out);
        return out;
      };
      imports['./catalogStore.ts'] = load('catalogStore');
      modules['../filters/index.ts'].updateFiltersNow = load('index').updateFiltersNow;
    }
    const api = {};
    new Function('require', 'exports', wiring)(id => {
      if (!modules[id]) throw Error('Unexpected list dependency ' + id);
      return modules[id];
    }, api);
    const stop = api.startListUpdates();
    const change = state => { app.currentState = state; onChange(state); };
    return { api, d, log, prefs, filters, stop, change, state: api.useListsState, applied: () => applied };
  }

  {
    let fail = true;
    const retry = { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
    const v = listVisit(false, retry, { sourceWriteFails: () => fail });
    try {
      const before = v.prefs.lastListCheckAt;
      await v.api.checkListsNow('both');
      check('a failed source save leaves the applied serial, timestamp and legacy manual gate alone',
        eq(v.state().sources, { kind: 'failed', why: 'storage' }) && v.applied() === null &&
        v.prefs.appliedSerial === 0 && v.prefs.lastSourcesOkAt === null && v.prefs.lastListCheckAt === before &&
        retry.sources.success === null && v.filters.length === 1);
      fail = false;
      await v.api.checkListsNow('sources');
      check('a manual retry stores the previously failed serial and leaves filters alone',
        v.state().sources.kind === 'applied' && v.applied()?.serial === 10 &&
        v.prefs.appliedSerial === 10 && retry.sources.success !== null && v.filters.length === 1);
      fail = true;
      const sourceSuccess = v.prefs.lastSourcesOkAt;
      await v.api.checkListsNow('sources');
      check('same-serial check cannot say up to date if its timestamp write failed',
        eq(v.state().sources, { kind: 'failed', why: 'storage' }) &&
        v.prefs.lastSourcesOkAt === sourceSuccess && v.applied()?.serial === 10);
    } finally { v.stop(); }
  }

  {
    const realNow = Date.now;
    const legacyCheck = 1_000_000_000;
    let time = legacyCheck + 1_000;
    Date.now = () => time;
    const v = listVisit();
    try {
      v.prefs.lastListCheckAt = legacyCheck;
      v.prefs.lastSourcesOkAt = legacyCheck;
      v.change('active'); await flush();
      check('legacy check time with no row history survives upgrade until expiration',
        !v.log.fetched.length && !v.filters.length && v.prefs.lastListCheckAt === legacyCheck);
      v.change('background');
      time = legacyCheck + M.CHECK_INTERVAL_MS;
      v.change('active'); await flush();
      check('an expired legacy check time starts both rows', v.log.fetched.length === 2 && v.filters.length === 1);
    } finally { v.stop(); Date.now = realNow; }
  }

  for (const first of ['sources', 'ad']) {
    const realNow = Date.now;
    const start = 1_000_000_000;
    const hour = M.CHECK_INTERVAL_MS / 24;
    let time = start;
    Date.now = () => time;
    const retry = { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
    let v = listVisit(false, retry);
    try {
      if (first === 'sources') {
        v.d.filter = () => ({ ok: false, code: 'WAITS_FOR_BROWSER' });
        v.change('active'); await flush();
        v.change('background');
        v.d.filter = undefined;
      } else {
        await v.api.checkListsNow('ad');
      }
      time = start + 23 * hour;
      v.change('active'); await flush();
      const second = first === 'sources' ? 'ad' : 'sources';
      check(first + ' first: sibling refresh at hour 23 preserves the earlier success',
        retry[first].success === start && retry[second].success === time);
      const previousPrefs = v.prefs;
      v.stop();
      v = listVisit(false, retry);
      Object.assign(v.prefs, previousPrefs);

      time = start + 24 * hour;
      v.change('active'); await flush();
      check(first + ' first: foreground after restart refreshes only the row due at hour 24',
        v.log.fetched.length === (first === 'sources' ? 2 : 0)
        && v.filters.length === (first === 'ad' ? 1 : 0)
        && retry[first].success === time && retry[second].success === start + 23 * hour);

      v.change('background');
      time = start + 46 * hour;
      v.change('active'); await flush();
      check(first + ' first: neither row is due at hour 46',
        v.log.fetched.length === (first === 'sources' ? 2 : 0)
        && v.filters.length === (first === 'ad' ? 1 : 0));

      v.change('background');
      time = start + 47 * hour;
      v.change('active'); await flush();
      check(first + ' first: only the sibling becomes due at hour 47',
        v.log.fetched.length === 2 && v.filters.length === 1
        && retry[first].success === start + 24 * hour && retry[second].success === time);
    } finally { v.stop(); Date.now = realNow; }
  }

  // Recreate the coordinator and reopen the real retry store over the same in-memory SQLite file.
  function retryFixture() {
    const db = new (require('node:sqlite').DatabaseSync)(':memory:');
    const keys = new Map();
    const blocked = new Set();
    const retry = {};
    const storage = {
      getItemSync: key => keys.get(key) ?? null,
      setItemSync(key, value) {
        if (blocked.has('journal')) throw Error('journal full');
        keys.set(key, value);
      },
      removeItemSync(key) {
        if (blocked.has('cleanup')) throw Error('busy');
        return keys.delete(key);
      },
    };
    new Function('require', 'exports', retryCode)(id => {
      if (id !== 'expo-sqlite') throw Error('Unexpected retry import');
      return { openDatabaseSync: () => ({
        execSync: sql => db.exec(sql),
        getAllSync: sql => db.prepare(sql).all(),
        runSync(sql, row, ...args) {
          if (blocked.has(row)) throw Error('retry database full');
          return db.prepare(sql).run(row, ...args);
        },
      }) };
    }, retry);
    return {
      blocked, keys, open: () => retry.createListRetryStore(storage),
      visit: () => listVisit(false, null, { retry, storage }), close: () => db.close(),
    };
  }
  for (const row of ['ad', 'sources']) {
    const other = row === 'ad' ? 'sources' : 'ad';
    const clock = Date.now;
    let now = 1_000_000_000;
    Date.now = () => now;
    const fixture = retryFixture();
    try {
      const v = fixture.visit();
      if (row === 'ad') v.d.filter = () => { fixture.blocked.add(row); return { ok: false, code: 'HTTP_STATUS' }; };
      else v.d.verify = async () => { fixture.blocked.add(row); return false; };
      v.change('active'); await flush(); v.stop();
      const saved = fixture.open().read();
      check(row + ': a write failure during transport retains the failure and sibling success',
        saved[row].failed === now && saved[other].success === now && fixture.keys.size === 1 && v.prefs.lastListCheckAt === 123);
      const again = fixture.visit();
      again.change('active'); await flush(); again.stop();
      check(row + ': a reopened store suppresses the failed row without advancing the daily gate',
        !again.log.fetched.length && !again.filters.length && again.prefs.lastListCheckAt === 123);
      fixture.blocked.clear();
      check(row + ': recovery replays the failure to SQLite', fixture.open().read()[row].failed === now && !fixture.keys.size);
      fixture.blocked.add(row);
      now += 100;
      const manual = fixture.visit();
      await manual.api.checkListsNow(row); manual.stop();
      fixture.blocked.clear();
      fixture.blocked.add('cleanup');
      const after = fixture.open().read();
      check(row + ': manual success supersedes a persisted delay even when cleanup fails',
        after[row].failed === null && after[row].success === now && after[other].success === now - 100);
      now++;
      const latest = fixture.visit();
      await latest.api.checkListsNow(row); latest.stop();
      fixture.blocked.clear();
      check(row + ': stale journal cannot replace a newer result on restart',
        fixture.open().read()[row].success === now && !fixture.keys.size);
    } finally { Date.now = clock; fixture.close(); }
  }
  {
    const fixture = retryFixture();
    try {
      fixture.blocked.add('sources'); fixture.blocked.add('journal');
      const v = fixture.visit();
      v.change('active'); await flush();
      check('unwritable automatic row waits without charging the daily gate or blocking filters',
        !v.log.fetched.length && eq(v.filters, ['automatic']) && v.prefs.lastListCheckAt === 123);
      await v.api.checkListsNow('sources');
      check('manual check remains available with both stores full',
        v.log.fetched.length === 2 && fixture.open().read().sources.success === null);
      fixture.blocked.clear();
      v.change('background'); v.change('active'); await flush(); v.stop();
      check('pending manual success is flushed when storage returns without a duplicate check',
        fixture.open().read().sources.success !== null && v.log.fetched.length === 2 && v.filters.length === 1);
    } finally { fixture.close(); }
  }

  for (const row of ['sources', 'ad']) {
    const fixture = retryFixture();
    const held = Promise.withResolvers();
    try {
      fixture.blocked.add(row); fixture.blocked.add('journal');
      const v = fixture.visit();
      if (row === 'sources') v.d.filter = () => held.promise;
      else v.d.verify = () => held.promise;
      v.change('active'); await flush();
      check(row + ': the writable sibling alone started', M.busy(v.state()) && (row === 'sources'
        ? !v.log.fetched.length && v.filters.length === 1 : v.log.fetched.length === 2 && !v.filters.length));
      fixture.blocked.clear();
      v.change('active'); await flush();
      held.resolve(row === 'sources' ? { ok: true, result: { kind: 'upToDate' } } : true);
      await flush(); v.stop();
      const saved = fixture.open().read();
      check(row + ': recovery during the sibling check cannot count a skipped row as covered',
        v.log.fetched.length === 2 && v.filters.length === 1 && saved.sources.success !== null
        && saved.ad.success !== null && v.prefs.lastListCheckAt > 123);
    } finally { fixture.close(); }
  }
  {
    const fixture = retryFixture();
    try {
      const v = fixture.visit();
      v.d.verify = async () => {
        fixture.blocked.add('sources'); fixture.blocked.add('journal');
        return false;
      };
      v.change('active'); await flush();
      check('both stores can fail after preflight without granting daily credit',
        v.log.fetched.length === 2 && v.filters.length === 1 && fixture.open().read().sources.failed === null
        && v.prefs.lastListCheckAt === 123);
      fixture.blocked.clear();
      v.change('background'); v.stop();
      const restart = fixture.visit();
      restart.change('active'); await flush(); restart.stop();
      check('background flush retains the pending failure before restart',
        fixture.open().read().sources.failed !== null && !restart.log.fetched.length && !restart.filters.length
        && restart.prefs.lastListCheckAt === 123);
      fixture.blocked.add('sources');
      const store = fixture.open();
      store.write('sources', { success: null, failed: 5 });
      const [key] = fixture.keys.keys();
      fixture.keys.set(key, JSON.stringify({ success: null, failed: 'invalid' }));
      check('invalid journal timestamps defer automatic work', fixture.open().read() === null);
    } finally { fixture.close(); }
  }

  const catalogText = JSON.stringify(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [
    'item' + i, { content: 'filters', group: 'ads', title: 'List ' + i, contentURL: 'https://lists.example.org/' + i },
  ])));
  const commits = JSON.stringify([{ sha: 'b'.repeat(40) }]);
  function catalogVisit(hold) {
    const v = listVisit(true);
    const blocked = Promise.withResolvers();
    const hosts = [];
    const success = { ok: true, result: { kind: 'upToDate' } };
    let signal;
    v.d.filter = () => hold === 'native' ? blocked.promise : success;
    v.d.catalog = async (url, init) => {
      const host = new URL(url).host;
      hosts.push(host);
      signal = init.signal;
      const lookup = host === 'api.github.com';
      return { ok: true, status: 200, text: () => hold === (lookup ? 'lookup' : 'body')
        ? blocked.promise : Promise.resolve(lookup ? commits : catalogText) };
    };
    return { ...v, hosts, signal: () => signal, release: () => blocked.resolve(
      hold === 'native' ? success : hold === 'lookup' ? commits : catalogText) };
  }

  {
    const v = listVisit();
    check('the visit fixture has the same empty source timestamp as the real preferences',
      v.prefs.lastSourcesOkAt === prefsLists.defaultListPrefs().lastSourcesOkAt);
    v.stop();
  }
  check('Wi-Fi only rejects unmetered cellular even for a manual request',
    !M.adListAllowed(net({ wifiOrEthernet: false }), { ...free, wifiOnly: true }, true));
  // Use the actual redirect loop, replacing only the network transport.
  function withExpoFetch(fetch) {
    const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../utils/guardedFetch.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const guarded = {};
    new Function('require', 'exports', code)(id => {
      if (id === './ownNetwork.ts') return require('../utils/ownNetwork.ts');
      if (id === '../constants/transfersCopy.ts') return require('../constants/transfersCopy.ts');
      if (id === 'expo/fetch') return { fetch };
      throw Error(`Unexpected transport import: ${id}`);
    }, guarded);
    return guarded;
  }
  {
    const calls = [];
    let decisions = 0;
    const { guardedFetch } = withExpoFetch(async url => {
      calls.push(url);
      return { status: calls.length === 1 ? 302 : 200, headers: { get: () => 'https://other.example.org/body' } };
    });
    const result = await guardedFetch('https://source.example.org/start', {
      beforeRequest: async () => { if (++decisions > 1) throw Error('blocked'); },
    }).catch(e => e.message);
    check('a redirect obtains a fresh policy decision before transport', decisions === 2 && calls.length === 1 && result === 'blocked');
  }
  {
    const start = 'https://source.example.org/start', next = 'https://other.example.org/body';
    const original = global.fetch;
    try {
      // A React Native global can silently send both hops even with redirect set to manual.
      const hidden = [], sent = [], policy = [];
      global.fetch = async url => { hidden.push(url, next); return new Response('unguarded'); };
      const guarded = withExpoFetch(async (url, init) => {
        sent.push([url, init.redirect, init.credentials]);
        return url === start ? new Response(null, { status: 302, headers: { location: next } }) : new Response('checked');
      });
      const refused = await guarded.guardedFetch(start, { beforeRequest: async hop => {
        policy.push(hop);
        if (hop) throw Error('blocked');
      } }).catch(error => error.message);
      check('the redirect guard itself never hands policy-controlled hops to an auto-following global',
        refused === 'blocked' && !hidden.length && eq(policy, [0, 1]) && eq(sent, [[start, 'manual', 'omit']]));
      hidden.length = sent.length = policy.length = 0;
      const get = blocked => guarded.cappedTextFetch(start, { beforeRequest: async hop => {
        policy.push(hop);
        if (blocked && hop) throw Error('blocked');
      } }, 12).then(res => res.text()).catch(error => error.message);
      check('an auto-following global cannot bypass list policy on the second hop',
        await get(true) === 'blocked' && !hidden.length && eq(policy, [0, 1]) && eq(sent, [[start, 'manual', 'omit']]));
      hidden.length = sent.length = policy.length = 0;
      check('an allowed redirect uses a separate manual request for each hop and reads the capped body',
        await get(false) === 'checked' && !hidden.length && eq(policy, [0, 1])
        && eq(sent, [[start, 'manual', 'omit'], [next, 'manual', 'omit']]));
    } finally { global.fetch = original; }
  }
  for (const reason of ['offline', 'unknown']) {
    const v = listVisit();
    let entered = 0, sent = 0;
    v.d.fetch = async (url, init) => {
      entered++;
      v.d.net = async () => reason === 'offline' ? net({ connected: false }) : null;
      await init.beforeRequest(0);
      sent++;
      return { ok: false, status: 503 };
    };
    await v.api.checkListsNow('sources');
    check(reason + ': a manual check reports the connection lost before transport',
      entered === 2 && sent === 0 && eq(v.state().sources, { kind: 'failed', why: 'network' })
      && v.state().ad.kind === 'idle' && !M.busy(v.state()));
    v.stop();
  }
  const bothHosts = ['api.github.com', 'cdn.jsdelivr.net'];
  {
    const v = catalogVisit();
    let allowed = true;
    v.d.rules = () => ({ ...free, vpnOnly: true });
    v.d.net = async () => net({ vpn: allowed });
    const seen = [];
    const attempt = async (url, init) => {
      await init.beforeRequest?.(0);
      seen.push(url);
      allowed = false;
      await init.beforeRequest?.(1);
      seen.push(url + '/redirect');
      return { ok: false, status: 503 };
    };
    v.d.fetch = attempt;
    await v.api.checkListsNow('sources');
    check('both source requests check preferences again before following redirects',
      seen.length === 2 && !seen.some(url => url.endsWith('/redirect')) && v.state().sources.why === 'blocked');
    allowed = true; seen.length = 0;
    v.d.catalog = attempt;
    await v.api.checkListsNow('ad');
    check('a catalog redirect respects current network preferences', seen.length === 1 && !v.log.published);
    v.stop();
  }
  {
    const v = listVisit();
    v.d.fetch = async () => ({ ok: false, status: 503 });
    await v.api.checkListsNow('sources');
    const previous = v.state().sources;
    check('manual source error reported', previous.kind === 'failed' && previous.why === 'http');
    let sent = 0;
    v.d.fetch = async (url, init) => {
      v.d.rules = () => ({ ...free, vpnOnly: true });
      await init.beforeRequest(0);
      sent++;
      return { ok: false, status: 503 };
    };
    v.change('active'); await flush();
    check('a last-moment policy change preserves the manual source error', sent === 0 && eq(v.state().sources, previous)
      && v.prefs.lastListCheckAt === 123 && !M.busy(v.state()));
    v.d.rules = () => free;
    v.d.fetch = async url => ({ ok: true, status: 200, text: async () => url === C.SOURCES_URL ? body : 'SIG' });
    v.change('background'); v.change('active'); await flush();
    check('a source policy hold is immediately retryable', v.state().sources.kind === 'applied' && v.prefs.lastListCheckAt > 123);
    v.stop();
  }
  for (const phase of ['native', 'lookup']) {
    for (const rule of ['wifiOnly', 'vpnOnly']) {
      const v = catalogVisit(phase);
      v.d.rules = () => ({ ...free, [rule]: true });
      v.d.net = async () => net({ vpn: true });
      const tap = v.api.checkListsNow('ad');
      await flush();
      const before = phase === 'native' ? [] : ['api.github.com'];
      check(phase + ': manual check reached the barrier', eq(v.hosts, before) && M.adBusy(v.state()));
      v.d.net = async () => net({ metered: true, vpn: false });
      v.release(); await tap;
      check(phase + ': a manual catalog request respects changed ' + rule,
        eq(v.hosts, before) && !v.log.published && !M.busy(v.state()));
      v.stop();
    }
  }
  for (const code of ['WAITS_FOR_BROWSER', 'NO_WEBVIEW', 'BLOCKED', 'INVALID_STATE']) {
    const v = listVisit();
    v.d.filter = () => ({ ok: false, code: code === 'NO_WEBVIEW' ? code : 'NETWORK' });
    await v.api.checkListsNow('ad');
    const manual = v.state().ad;
    check(code + ': manual feedback exists', code === 'NO_WEBVIEW' ? manual.reason === 'noBrowser' : manual.why === 'network');
    v.d.filter = () => ({ ok: false, code });
    v.change('active'); await flush();
    check(code + ': a native deferral preserves manual feedback', eq(v.filters, ['manual', 'automatic']) &&
      eq(v.state().ad, manual) && !M.busy(v.state()) && v.prefs.lastListCheckAt === 123);
    v.change('background');
    v.d.filter = undefined;
    await v.api.checkListsNow('ad');
    check(code + ': a new manual result supersedes the old one', v.state().ad.kind === 'notModified');
    v.stop();
  }
  for (const first of ['sources', 'ad']) {
    for (const success of [true, false]) {
      const original = Date.now;
      let time = 1_000_000_000;
      Date.now = () => time;
      const expired = time - M.CHECK_INTERVAL_MS;
      const disk = {
        sources: { success: null, failed: expired + (first === 'sources' ? 0 : 1000) },
        ad: { success: null, failed: expired + (first === 'ad' ? 0 : 1000) },
      };
      const v = listVisit(false, disk);
      try {
        const release = Promise.withResolvers();
        if (first === 'sources') v.d.verify = () => release.promise;
        else v.d.filter = () => release.promise;
        v.change('active'); await flush();
        check(first + ': staggered visit starts only the expired row', M.busy(v.state(), first)
          && !M.busy(v.state(), first === 'ad' ? 'sources' : 'ad'));
        time += 1000;
        release.resolve(first === 'sources' ? success : { ok: true, result: { kind: success ? 'upToDate' : 'failed' } });
        await flush(); await flush();
        check(first + ': expiry during ' + (success ? 'success' : 'failure') + ' schedules the sibling once',
          v.filters.length === 1 && v.log.fetched.length === 2 && !M.busy(v.state())
          && v.prefs.lastListCheckAt === (success ? time : 123)
          && disk[first].failed === (success ? null : time)
          && disk[first === 'ad' ? 'sources' : 'ad'].success === time);
      } finally { v.stop(); Date.now = original; }
    }
  }
  {
    // The retry table is readable but rejects every write, including the preflight probes.
    const fixture = retryFixture();
    const slow = Promise.withResolvers();
    const v = fixture.visit();
    const original = Date.now;
    let time = 1_000_000_000;
    try {
      Date.now = () => time;
      fixture.blocked.add('sources'); fixture.blocked.add('ad');
      v.d.fetch = async url => url === C.SOURCES_URL ? { ok: true, text: () => slow.promise } : { ok: false, status: 503 };
      v.change('active'); await flush();
      const restarted = fixture.visit();
      restarted.change('active'); await flush(); restarted.stop();
      check('an unwritable retry database still protects the HTTP failure before drainage',
        M.busy(v.state()) && fixture.open().read().sources.failed === time
        && !restarted.log.fetched.length && restarted.filters.length === 1 && restarted.prefs.lastListCheckAt === 123);
      v.stop(); slow.resolve(body); await flush();
      time++;
      const tap = fixture.visit();
      tap.d.fetch = async () => ({ ok: false, status: 503 });
      await tap.api.checkListsNow('sources'); tap.stop();
      check('a manual HTTP failure cannot extend the automatic delay in the journal',
        fixture.open().read().sources.failed === time - 1);
      fixture.blocked.clear();
      const restored = fixture.open().read();
      check('both journal rows survive database recovery independently',
        restored.sources.failed === time - 1 && restored.ad.success === time - 1 && !fixture.keys.size);
    } finally { Date.now = original; slow.resolve(body); v.stop(); fixture.close(); }
  }
  for (const failedUrl of [C.SOURCES_URL, C.SIGNATURE_URL]) {
    const oldNow = Date.now, oldTimer = global.setTimeout;
    let time = 1_000_000_000, expire, requests = 0;
    const disk = { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
    const v = listVisit(false, disk);
    const delayed = Promise.withResolvers();
    const fetch = v.d.fetch;
    try {
      Date.now = () => time;
      global.setTimeout = (fn, ms, ...args) => ms === C.FETCH_TIMEOUT_MS ? (expire = fn, 1) : oldTimer(fn, ms, ...args);
      v.d.fetch = async url => {
        requests++;
        return url === failedUrl ? { ok: false, status: 503 } : { ok: true, status: 200, text: () => delayed.promise };
      };
      v.change('active'); await flush();
      const observed = time;
      const deadline = expire;
      check(failedUrl + ': terminal HTTP failure is durable before the sibling drains',
        disk.sources.failed === observed && requests === 2 && M.busy(v.state()) && !v.filters.length);
      const reopened = listVisit(false, structuredClone(disk));
      reopened.change('active'); await flush(); reopened.stop();
      check(failedUrl + ': a restart before the deadline checks only filters',
        !reopened.log.fetched.length && reopened.filters.length === 1 && reopened.prefs.lastListCheckAt === 123);
      time += C.FETCH_TIMEOUT_MS; deadline(); await flush();
      check('an HTTP failure retains the original cooldown even if the sibling ignores abort',
        disk.sources.failed === observed && v.state().sources.why === 'http' && requests === 2 && v.filters.length === 1);
      delayed.resolve(body); await flush();
      v.d.fetch = fetch;
      time = observed + M.CHECK_INTERVAL_MS - 1;
      v.change('background'); v.change('active'); await flush();
      check('drainage does not erase the HTTP delay', !v.log.fetched.length && v.prefs.lastListCheckAt === 123);
      time++; v.change('background'); v.change('active'); await flush();
      check('HTTP cooldown expires at exactly one day', v.log.fetched.length === 2 && v.prefs.lastListCheckAt === time);
    } finally { Date.now = oldNow; global.setTimeout = oldTimer; v.stop(); }
  }
  for (const phase of ['native', 'lookup', 'body']) {
    for (const reason of ['background', 'off', 'stop', 'metered', 'vpn']) {
      if (phase === 'body' && (reason === 'metered' || reason === 'vpn')) continue;
      const v = catalogVisit(phase);
      const before = bothHosts.slice(0, ['native', 'lookup', 'body'].indexOf(phase));
      v.change('active'); await flush();
      check(phase + ': reached the catalog barrier before ' + reason, eq(v.hosts, before) && M.adBusy(v.state()));
      if (reason === 'off') v.api.setListsAutoCheck(false);
      if (reason === 'stop') v.stop();
      if (reason === 'background') v.change('background');
      if (reason === 'metered') v.d.net = async () => net({ metered: true });
      if (reason === 'vpn') {
        v.d.rules = () => ({ wifiOnly: false, vpnOnly: true });
        v.d.net = async () => net({ vpn: false });
      }
      if (phase !== 'native' && !['metered', 'vpn'].includes(reason)) {
        await flush();
        check(phase + ': ' + reason + ' aborts a pending catalog request and releases the row',
          v.signal().aborted && !M.adBusy(v.state()));
      }
      v.release(); await flush();
      check(phase + ': ' + reason + ' prevents later catalog requests and publication',
        eq(v.hosts, before) && !v.log.published && !M.busy(v.state()));
      if (reason !== 'stop') v.stop();
    }
  }
  {
    const v = catalogVisit();
    v.api.setListsAutoCheck(false);
    v.d.net = async () => net({ metered: true });
    check('manual catalog update still works after opt-out on permitted mobile data',
      await v.api.checkListsNow('ad') && eq(v.hosts, bothHosts) && v.log.published === 1);
    v.stop();
  }
  for (const phase of ['lookup', 'body']) {
    const v = catalogVisit(phase);
    const original = global.setTimeout;
    let deadline;
    try {
      global.setTimeout = (cb, ms, ...rest) => ms === 15000 ? (deadline = cb, 1) : original(cb, ms, ...rest);
      v.change('active'); await flush();
      const calls = v.hosts.length;
      deadline(); await flush();
      check(phase + ': catalog deadline releases the button without transport settlement',
        v.signal().aborted && !M.busy(v.state()) && v.state().ad.kind === 'notModified');
      const retry = v.api.checkListsNow('ad'); await flush();
      check(phase + ': manual native retry can finish without overlapping a draining catalog',
        eq(v.filters, ['automatic', 'manual']) && v.hosts.length === calls && !M.busy(v.state()));
      v.release(); await retry; await flush();
      check(phase + ': late catalog body cannot publish or request the next file',
        !v.log.published && v.hosts.length === calls);
      check(phase + ': catalog can refresh normally after drainage',
        await v.api.checkListsNow('ad') && v.log.published === 1 && v.hosts.length === calls + 2);
    } finally { global.setTimeout = original; v.stop(); }
  }

  {
    const v = catalogVisit();
    v.d.filter = async () => ({ ok: true, result: { kind: 'stopped' } });
    v.change('active'); await flush();
    check('a stopped native update cannot initiate a catalog request', !v.hosts.length && !v.log.published);
    v.change('background'); v.d.filter = undefined; v.change('active'); await flush();
    check('a stopped filter update stays eligible without repeating successful sources',
      v.log.fetched.length === 2 && v.filters.length === 2 && eq(v.hosts, bothHosts) && v.log.published === 1);
    v.stop();
  }
  {
    const v = catalogVisit();
    const policy = Promise.withResolvers();
    let reads = 0;
    v.d.net = () => ++reads === 4 ? policy.promise : Promise.resolve(net());
    v.change('active'); await flush();
    check('catalog network decision is pending after native completion',
      reads === 4 && !v.hosts.length && M.adBusy(v.state()));
    v.api.setListsAutoCheck(false); await flush();
    check('opt-out releases the filter even if the policy read has not settled', !M.adBusy(v.state()));
    v.api.setListsAutoCheck(true); policy.resolve(net()); await flush();
    check('re-enabling cannot revive the cancelled catalog request', !v.hosts.length && !v.log.published);
    v.stop();
  }

  for (const error of ['rejected', 'http', 'filter', 'NO_WEBVIEW']) {
    const realNow = Date.now;
    let time = 1_000_000_000;
    Date.now = () => time;
    const v = catalogVisit();
    try {
      const sourceError = error === 'rejected' || error === 'http';
      const fetch = v.d.fetch;
      if (error === 'rejected') v.d.verify = async () => false;
      if (error === 'http') v.d.fetch = async (...args) => { await fetch(...args); return { ok: false, status: 503 }; };
      if (!sourceError) v.d.filter = () => error === 'NO_WEBVIEW' ? { ok: false, code: error } : { ok: true, result: { kind: 'refused' } };
      const visit = async () => { v.change('active'); await flush(); v.change('background'); };
      await visit();
      const firstHosts = v.hosts.length;
      if (error === 'NO_WEBVIEW') check('no WebView starts no automatic catalog transport', firstHosts === 0);
      await visit(); time += M.CHECK_INTERVAL_MS - 1; await visit();
      check(error + ': terminal automatic failure waits one interval without claiming success',
        v.log.fetched.length === 2 && v.filters.length === 1 && v.hosts.length === firstHosts && v.prefs.lastListCheckAt === 123);
      check(error + ': manual retry bypasses the automatic delay',
        await v.api.checkListsNow(sourceError ? 'sources' : 'ad') && v.log.fetched.length === (sourceError ? 4 : 2)
        && v.filters.length === (sourceError ? 1 : 2));
      time++; v.d.filter = undefined; v.d.verify = async () => true; v.d.fetch = fetch;
      await visit();
      check(error + ': automatic expiry retries exactly once', v.log.fetched.length === (sourceError ? 6 : 4)
        && v.filters.length === (sourceError ? 2 : 3) && v.prefs.lastListCheckAt === time);
    } finally { Date.now = realNow; v.stop(); }
  }

  for (const failedRow of ['sources', 'ad']) {
    const realNow = Date.now;
    let time = 1_000_000_000;
    Date.now = () => time;
    const disk = { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
    try {
      const first = listVisit(false, disk);
      if (failedRow === 'sources') first.d.verify = async () => false;
      else first.d.filter = () => ({ ok: false, code: 'NO_WEBVIEW' });
      first.change('active'); await flush(); first.stop();
      check(failedRow + ': failure records only its retry delay', disk[failedRow].failed === time && disk[failedRow === 'sources' ? 'ad' : 'sources'].success === time);
      const restarted = listVisit(false, disk);
      restarted.change('active'); await flush(); restarted.stop();
      check(failedRow + ': restart retains each row outcome without repeating requests', restarted.log.fetched.length === 0 && restarted.filters.length === 0 && restarted.prefs.lastListCheckAt === 123);
      time += M.CHECK_INTERVAL_MS - 1;
      const manual = listVisit(false, disk);
      await manual.api.checkListsNow(failedRow === 'sources' ? 'sources' : 'ad');
      check(failedRow + ': successful manual check clears only its persisted delay', disk[failedRow].failed === null && disk[failedRow].success === time && disk[failedRow === 'sources' ? 'ad' : 'sources'].success === 1_000_000_000);
      manual.stop();
      time += 1;
      const expiry = listVisit(false, disk);
      expiry.change('active'); await flush(); expiry.stop();
      check(failedRow + ': only the other row expires and runs', failedRow === 'sources'
        ? expiry.log.fetched.length === 0 && expiry.filters.length === 1
        : expiry.log.fetched.length === 2 && expiry.filters.length === 0);
    } finally { Date.now = realNow; }
  }

  {
    const v = listVisit();
    v.d.verify = async () => false;
    v.d.filter = () => ({ ok: false, code: 'WAITS_FOR_BROWSER' });
    v.change('active'); await flush(); v.change('background');
    v.d.filter = undefined; v.change('active'); await flush();
    check('source failure delays only sources and does not count as success when filters return',
      v.log.fetched.length === 2 && v.filters.length === 2 && v.prefs.lastListCheckAt === 123);
    v.d.verify = async () => true;
    await v.api.checkListsNow('sources'); v.change('background'); v.change('active'); await flush();
    check('a successful manual retry replaces the delay without repeating filters',
      v.log.fetched.length === 4 && v.filters.length === 2 && v.prefs.lastListCheckAt > 123);
    v.stop();
  }

  for (const why of ['offline', 'blocked', 'rejected', 'metered']) {
    const v = listVisit();
    v.d.filter = () => ({ ok: false, code: 'NETWORK' });
    await v.api.checkListsNow('ad');
    let reads = 0;
    v.d.rules = () => ({ wifiOnly: why === 'blocked', vpnOnly: false });
    v.d.net = async () => {
      if (++reads < 3) return net();
      if (why === 'rejected') throw Error('offline');
      return net({ connected: why !== 'offline', metered: true });
    };
    v.change('active'); await flush();
    check(why + ': final filter preflight preserves a manual error without consuming the retry',
      reads === 3 && !M.busy(v.state()) && eq(v.state().ad, { kind: 'failed', why: 'network' })
      && eq(v.filters, ['manual']) && v.prefs.lastListCheckAt === 123);
    v.change('background'); v.d.net = async () => net(); v.d.filter = undefined; v.change('active'); await flush();
    check(why + ': retry after a skipped preflight only updates filters', v.log.fetched.length === 2
      && eq(v.filters, ['manual', 'automatic']) && v.prefs.lastListCheckAt > 123);
    v.stop();
  }

  for (const settle of [true, false]) {
    const v = listVisit();
    const old = Promise.withResolvers();
    const timers = new Map();
    const originalSet = global.setTimeout, originalClear = global.clearTimeout;
    let nextTimer = 100000, count = 0;
    const fetch = v.d.fetch;
    v.d.fetch = async (url, init) => {
      count++;
      if (count <= 2 && url === ENDPOINTS.src) return { ok: true, status: 200, text: () => old.promise };
      return fetch(url, init);
    };
    try {
      global.setTimeout = (cb, ms, ...args) => {
        if (ms !== C.FETCH_TIMEOUT_MS) return originalSet(cb, ms, ...args);
        const id = nextTimer++;
        timers.set(id, cb);
        return id;
      };
      global.clearTimeout = id => { if (!timers.delete(id)) originalClear(id); };
      const expire = () => { const entry = timers.entries().next().value; if (!entry) throw Error('missing list deadline'); timers.delete(entry[0]); entry[1](); };
      v.change('active'); await flush();
      v.change('background'); expire(); await flush();
      v.change('active'); await flush();
      check('automatic retry waits for the prior transport without a duplicate pair', count === 2 && v.filters.length === 0 && v.prefs.lastListCheckAt === 123);
      if (settle) old.resolve(body);
      else if (timers.size) expire();
      await flush(); await flush();
      if (settle) {
        check('a drained automatic retry performs sources and filters once', count === 4 && v.filters.length === 1 && v.prefs.lastListCheckAt > 123);
      } else {
        check('an undrained automatic retry leaves sources due and releases the rows', count === 2 && v.prefs.lastListCheckAt === 123 && !M.busy(v.state()));
        const creditedFilters = v.filters.length;
        v.change('background'); v.change('active'); await flush();
        if (timers.size) expire();
        await flush(); await flush();
        check('a third undrained visit retains successful filter credit without a duplicate transport', count === 2 && creditedFilters === 1 && v.filters.length === 1 && v.prefs.lastListCheckAt === 123);
        old.resolve(body); await flush(); await flush();
        check('late drainage alone does not start an unbounded retry', count === 2);
        v.change('background'); v.change('active'); await flush(); await flush();
        check('a later foreground retries only sources after drainage', count === 4 && v.filters.length === 1 && v.prefs.lastListCheckAt > 123);
      }
      v.stop();
    } finally {
      global.setTimeout = originalSet; global.clearTimeout = originalClear;
    }
  }

  {
    const v = listVisit();
    const preflight = Promise.withResolvers();
    v.d.net = () => preflight.promise;
    v.change('active'); await flush();
    v.d.net = async () => net();
    await Promise.all([v.api.checkListsNow('sources'), v.api.checkListsNow('ad')]);
    preflight.resolve(net({ connected: false })); await flush();
    check('both manual successes cover a visit despite its stale offline preflight', v.prefs.lastListCheckAt > 123 && v.log.fetched.length === 2 && eq(v.filters, ['manual']));
    v.stop();
  }

  {
    const v = listVisit();
    const preflight = Promise.withResolvers();
    v.d.net = () => preflight.promise;
    v.change('active'); await flush();
    v.d.net = async () => net();
    await Promise.all([v.api.checkListsNow('sources'), v.api.checkListsNow('ad')]);
    preflight.reject(Error('offline')); await flush();
    check('both manual successes cover a visit despite a rejected stale preflight', v.prefs.lastListCheckAt > 123 && v.log.fetched.length === 2 && eq(v.filters, ['manual']));
    v.stop();
  }

  for (const at of ['dispatch', 'completion']) {
    const originalNow = Date.now;
    let clock = 1_000_000_000;
    Date.now = () => clock;
    try {
      const v = listVisit();
      await v.api.checkListsNow('ad');
      clock += M.CHECK_INTERVAL_MS - 1;
      const gate = Promise.withResolvers();
      if (at === 'dispatch') {
        let reads = 0;
        v.d.net = () => ++reads === 2 ? gate.promise : Promise.resolve(net());
      } else {
        v.d.net = async () => net();
        v.d.verify = () => gate.promise;
      }
      v.change('active'); await flush();
      clock += 2;
      gate.resolve(at === 'dispatch' ? net() : true);
      await flush(); await flush(); await flush();
      check('filter credit expiring at ' + at + ' cannot advance the daily time without a fresh filter check', v.log.fetched.length === 2 && eq(v.filters, ['manual', 'automatic']) && v.prefs.lastListCheckAt === clock);
      v.stop();
    } finally { Date.now = originalNow; }
  }

  {
    const v = listVisit();
    v.d.filter = () => ({ ok: false, code: 'WAITS_FOR_BROWSER' });
    v.change('active'); await flush();
    v.change('background');
    v.d.net = async () => net({ metered: true });
    v.d.filter = undefined;
    v.change('active'); await flush();
    check('metered filters-only return preserves the gate and source credit', v.prefs.lastListCheckAt === 123 && v.filters.length === 1 && v.log.fetched.length === 2);
    v.change('background'); v.d.net = async () => net(); v.change('active'); await flush(); await flush();
    check('eligible return retries only deferred filters after metered skip', v.log.fetched.length === 2 && v.filters.length === 2 && v.prefs.lastListCheckAt > 123);
    v.stop();
  }

  for (const at of ['dispatch', 'completion']) {
    const originalNow = Date.now;
    let clock = 1_000_000_000;
    Date.now = () => clock;
    try {
      const v = listVisit();
      v.d.filter = () => ({ ok: false, code: 'WAITS_FOR_BROWSER' });
      v.change('active'); await flush();
      v.change('background');
      clock += M.CHECK_INTERVAL_MS - 1;
      const gate = Promise.withResolvers();
      if (at === 'dispatch') {
        let reads = 0;
        v.d.net = () => ++reads === 2 ? gate.promise : Promise.resolve(net());
        v.d.filter = undefined;
      } else {
        v.d.net = async () => net();
        v.d.filter = () => gate.promise;
      }
      v.change('active'); await flush();
      clock += 2;
      gate.resolve(at === 'dispatch' ? net() : { ok: true, result: { kind: 'upToDate' } });
      await flush(); await flush(); await flush();
      check('source credit expiring at ' + at + ' cannot advance the daily time without a fresh source check', v.log.fetched.length === 4 && v.prefs.lastListCheckAt === clock);
      v.stop();
    } finally { Date.now = originalNow; }
  }

  {
    const v = listVisit();
    const verification = Promise.withResolvers();
    let network = net();
    v.d.net = async () => network;
    v.d.verify = () => verification.promise;
    v.change('active'); await flush();
    network = net({ metered: true }); verification.resolve(true);
    await flush(); await flush();
    check('a switch to metered during source verification prevents automatic filter transport', v.filters.length === 0 && v.prefs.lastListCheckAt === 123);
    v.change('background'); network = net(); v.change('active'); await flush(); await flush();
    check('Wi-Fi return runs only the filter after a metered transition', v.log.fetched.length === 2 && v.filters.length === 1 && v.prefs.lastListCheckAt > 123);
    v.stop();
  }

  {
    const h = harness();
    const old = Promise.withResolvers();
    const originalSet = global.setTimeout;
    let expire, count = 0;
    const fetch = h.d.fetch;
    h.d.fetch = async (url, init) => {
      count++;
      if (count <= 2 && url === ENDPOINTS.src) return { ok: true, status: 200, text: () => old.promise };
      return fetch(url, init);
    };
    try {
      global.setTimeout = (cb, ms, ...args) => ms === C.FETCH_TIMEOUT_MS ? (expire = cb, 1) : originalSet(cb, ms, ...args);
      const first = C.runListCheck(h.d, { manual: false });
      await flush(); expire(); await first;
      const retry = C.runListCheck(h.d, { manual: true, part: 'sources' });
      await flush();
      const manualFilter = await C.runListCheck(h.d, { manual: true, part: 'ad' });
      check('a manual filter check stays independent of a source retry waiting for drainage',
        manualFilter && M.sourcesBusy(h.state()) && !M.adBusy(h.state()) && count === 2 && h.log.ad.length === 2);
      old.resolve(body); await retry;
      check('both manual checks finish without overlapping the old pair', count === 4 && !M.busy(h.state()));
    } finally { global.setTimeout = originalSet; }
  }

  {
    const h = harness();
    const old = Promise.withResolvers();
    const originalSet = global.setTimeout;
    let expire, count = 0;
    const fetch = h.d.fetch;
    h.d.fetch = async (url, init) => {
      count++;
      if (count <= 2 && url === ENDPOINTS.src) return { ok: true, status: 200, text: () => old.promise };
      return fetch(url, init);
    };
    try {
      global.setTimeout = (cb, ms, ...args) => ms === C.FETCH_TIMEOUT_MS ? (expire = cb, 1) : originalSet(cb, ms, ...args);
      const first = C.runListCheck(h.d, { manual: false });
      await flush(); expire(); await first;
      const before = h.log.marked.length;
      const retry = C.runListCheck(h.d, { manual: true, part: 'both' });
      await flush(); expire(); await retry;
      check('a manual combined check cannot charge an undrained source', h.log.marked.length === before && count === 2 && !M.busy(h.state()));
      old.resolve(body); await flush();
    } finally { global.setTimeout = originalSet; }
  }

  {
    const v = listVisit();
    const filter = Promise.withResolvers();
    v.d.filter = () => v.filters.length === 1 ? filter.promise : { ok: true, result: { kind: 'upToDate' } };
    v.change('active'); await flush();
    check('filter is in flight before the return', v.filters.length === 1 && M.adBusy(v.state()));
    v.change('background'); v.change('active'); await flush();
    filter.resolve({ ok: false, code: 'WAITS_FOR_BROWSER' });
    await flush(); await flush();
    check('return during an in-flight filter is retained when it later waits', v.filters.length === 2 && v.log.fetched.length === 2 && v.prefs.lastListCheckAt > 123 && !M.busy(v.state()));
    v.stop();
  }

  for (const outcome of ['success', 'blocked']) {
    const v = listVisit();
    const filter = Promise.withResolvers();
    v.d.filter = () => filter.promise;
    v.change('active'); await flush();
    v.change('background'); v.change('active'); await flush();
    if (outcome === 'blocked') v.d.net = async () => net({ connected: false });
    filter.resolve(outcome === 'success' ? { ok: true, result: { kind: 'upToDate' } } : { ok: false, code: 'WAITS_FOR_BROWSER' });
    await flush(); await flush();
    check(outcome + ': return during a filter does not loop or bypass the network gate',
      v.filters.length === 1 && v.log.fetched.length === 2 && !M.busy(v.state()) &&
      (outcome === 'success' ? v.prefs.lastListCheckAt > 123 : v.prefs.lastListCheckAt === 123));
    v.stop();
  }

  // A body can ignore abort. Simulate the real deadline without waiting 15 seconds.
  for (const failSibling of [false, true]) {
    const h = harness();
    const late = Promise.withResolvers();
    const original = global.setTimeout;
    let expire, count = 0;
    const realFetch = h.d.fetch;
    h.d.fetch = async (url, init) => {
      count++;
      if (count > 2) return { ok: false, status: 503 };
      if (url === ENDPOINTS.src) return { ok: true, text: () => late.promise };
      return failSibling ? { ok: false, status: 503 } : realFetch(url, init);
    };
    try {
      global.setTimeout = (cb, ms, ...rest) => {
        if (ms === C.FETCH_TIMEOUT_MS) { expire = cb; return 1; }
        return original(cb, ms, ...rest);
      };
      const run = C.runListCheck(h.d, { manual: false });
      await flush();
      expire();
      await flush();
      check('deadline releases rows with an unresponsive body, sibling failed ' + failSibling,
        !M.busy(h.state()) && h.log.ad.length === 1 && h.state().sources.kind === 'failed');
      const retry = C.runListCheck(h.d, { manual: true, part: 'sources' });
      await flush();
      check('a timed-out pair cannot spawn duplicate traffic', count === 2);
      check('one manual retry is retained while the old pair drains', M.sourcesBusy(h.state()));
      if (failSibling) {
        expire();
        await flush();
        check('a stuck transport cannot hold a manual retry forever', !M.busy(h.state()) && count === 2);
      }
      late.resolve((await realFetch(ENDPOINTS.src, {})).text());
      await run;
      await retry;
      await flush();
      check('late results have no effects', !h.log.applied.length && !M.busy(h.state()));
      check('only a live waiting tap triggers one new pair after settlement', count === (failSibling ? 2 : 4));
      const before = count;
      await C.runListCheck(h.d, { manual: true, part: 'sources' });
      check('after the transport settles a retry can fetch again', count === before + 2);
    } finally {
      global.setTimeout = original;
    }
  }

  for (const late of [ENDPOINTS.src, ENDPOINTS.sig]) {
    const h = harness();
    const sibling = Promise.withResolvers();
    let count = 0, signal;
    h.d.fetch = async (url, init) => {
      if (url !== late) return { ok: false, status: 503 };
      count++;
      signal = init.signal;
      return sibling.promise;
    };
    const run = C.runListCheck(h.d, { manual: false });
    await flush();
    const retry = C.runListCheck(h.d, { manual: true, part: 'sources' });
    await flush();
    check('failed pair aborts and retains the outstanding ' + late, count === 1 && signal?.aborted && M.sourcesBusy(h.state()));
    sibling.resolve({ ok: false, status: 503 });
    await run;
    check('retry refused until pair settles, then releases with original failure', !(await retry)
      && !M.busy(h.state()) && h.state().sources.why === 'http' && h.log.ad.length === 1);
  }

  for (const parts of [['ad'], ['sources'], ['ad', 'sources'], ['sources', 'ad']]) {
    const v = listVisit();
    const firstNet = Promise.withResolvers();
    v.d.net = () => firstNet.promise;
    const taps = parts.map(part => v.api.checkListsNow(part));
    v.change('active');
    await flush();
    v.d.net = async () => net();
    firstNet.resolve(net());
    await Promise.all(taps);
    await flush();
    check('daily check credits successful manual work: ' + parts, v.log.fetched.length === 2
      && eq(v.filters, [parts.includes('ad') ? 'manual' : 'automatic'])
      && v.prefs.lastListCheckAt > 123 && !M.busy(v.state()));
    v.stop();
  }

  for (const reason of ['background', 'stop', 'offline', 'blocked', 'rejected', 'opt-out']) {
    const v = listVisit();
    v.d.filter = async () => ({ ok: false, code: 'NETWORK' });
    await v.api.checkListsNow('ad');
    const previous = v.state();
    const runnerNet = Promise.withResolvers();
    let calls = 0;
    v.d.net = async () => ++calls === 1 ? net() : runnerNet.promise;
    v.change('active');
    await flush();
    check(reason + ': both reserved during the final network read', calls === 2 && M.adBusy(v.state()) && M.sourcesBusy(v.state()));
    if (reason === 'background') v.change('background');
    if (reason === 'stop') v.stop();
    if (reason === 'opt-out') v.api.setListsAutoCheck(false);
    if (reason === 'blocked') v.d.rules = () => ({ wifiOnly: true, vpnOnly: false });
    if (reason === 'rejected') runnerNet.reject(Error('offline'));
    else runnerNet.resolve(net({ connected: reason !== 'offline', metered: reason === 'blocked' }));
    await flush();
    check(reason + ': no automatic traffic or daily charge', !v.log.fetched.length && eq(v.filters, ['manual']) && v.prefs.lastListCheckAt === 123);
    check(reason + ': preserve manual failure and release both rows', !M.busy(v.state())
      && eq(v.state().ad, previous.ad) && eq(v.state().sources, previous.sources) && previous.ad.kind === 'failed');
    if (reason !== 'stop') v.stop();
  }

  for (const interrupt of [false, true]) {
    const realNow = Date.now;
    const v = listVisit();
    v.d.filter = () => ({ ok: false, code: 'WAITS_FOR_BROWSER' });
    const verification = Promise.withResolvers();
    if (interrupt) v.d.verify = () => verification.promise;
    v.change('active');
    await flush();
    if (interrupt) {
      v.change('background');
      verification.resolve(true);
      await flush();
      v.change('active');
      await flush();
    }
    check('waiting for a browser leaves filters due', v.prefs.lastListCheckAt === 123 && v.filters.length === 1);
    v.change('background');
    if (interrupt) {
      v.prefs.lastSourcesOkAt = 100;
      const expiredAt = realNow() + M.CHECK_INTERVAL_MS;
      Date.now = () => expiredAt;
      v.change('active');
      await flush();
      v.change('background');
    }
    v.d.filter = undefined;
    v.change('active');
    await flush();
    if (interrupt) {
      check('repeated deferral cannot renew a stale sources result', v.log.fetched.length === 4 && v.filters.length === 3 && v.prefs.lastListCheckAt > 123, JSON.stringify({ fetches: v.log.fetched.length, filters: v.filters, prefs: v.prefs }));
    } else {
      check('browser ready retries only filters', v.log.fetched.length === 2 && v.filters.length === 2 && v.prefs.lastListCheckAt > 123);
    }
    v.stop();
    Date.now = realNow;
  }

  for (const reason of ['opt-out', 'background', 'stop']) {
    const v = listVisit();
    const verification = Promise.withResolvers();
    v.d.verify = () => verification.promise;
    v.change('active');
    await flush();
    check(reason + ': sources verifying before interruption', v.state().sources.kind === 'verifying');
    if (reason === 'opt-out') v.api.setListsAutoCheck(false);
    if (reason === 'background') v.change('background');
    if (reason === 'stop') v.stop();
    verification.resolve(true);
    await flush();
    check(reason + ': no second operation after sources, release filter reservation',
      !v.filters.length && v.state().sources.kind === 'applied' && !M.busy(v.state()));
    check(reason + ': cancelled filter still due', v.prefs.lastListCheckAt === 123);
    if (reason !== 'stop') {
      if (reason === 'opt-out') v.api.setListsAutoCheck(true);
      else v.change('active');
      await flush();
      check(reason + ': retry only filters on return', eq(v.filters, ['automatic']) &&
        v.log.fetched.length === 2 && v.prefs.lastListCheckAt > 123 && !M.busy(v.state()));
      v.stop();
    }
  }

  {
    const v = listVisit();
    const preflight = Promise.withResolvers();
    v.d.net = () => preflight.promise;
    v.change('active');
    await flush();
    v.d.net = async () => net();
    await v.api.checkListsNow('sources');
    preflight.resolve(net());
    await flush();
    check('manual success during preflight also covers the row', v.log.fetched.length === 2
      && eq(v.filters, ['automatic']) && v.prefs.lastListCheckAt > 123);
    v.stop();
  }

  {
    const v = listVisit();
    const stale = Promise.withResolvers();
    const fresh = Promise.withResolvers();
    let reads = 0;
    v.d.net = async () => [net(), stale.promise, fresh.promise, net(), net()][reads++];
    v.change('active');
    await flush();
    v.change('background');
    v.change('active');
    stale.resolve(net());
    await flush();
    check('returning cannot revive an old reservation', reads === 3 && !v.log.fetched.length
      && !v.filters.length && v.prefs.lastListCheckAt === 123);
    fresh.resolve(net());
    await flush();
    check('a fresh visit still gets its own daily check', reads === 5 && v.log.fetched.length === 2
      && eq(v.filters, ['automatic']) && v.prefs.lastListCheckAt > 123 && !M.busy(v.state()), JSON.stringify({ reads, fetches: v.log.fetched.length, filters: v.filters, prefs: v.prefs }));
    v.stop();
  }

  const live = harness();
  let liveDue = true, resolveManual, replaced = false, replacement, automatic;
  const normalNet = live.d.net;
  live.d.net = () => new Promise(resolve => { resolveManual = resolve; });
  const liveSend = live.d.dispatch;
  const coordinator = createForegroundLists({
    eligible: () => liveDue, active: () => true, busy: () => M.busy(live.state()),
    networkAllowed: async () => true,
    run: part => (automatic = C.runListCheck(live.d, { manual: false, part })),
  });
  live.d.markChecked = at => { liveDue = false; live.log.marked.push(at); };
  live.d.dispatch = event => {
    const result = liveSend(event);
    if (event.type === 'sourcesResult' && !replaced) {
      replaced = true;
      live.d.net = normalNet;
      replacement = C.runListCheck(live.d, { manual: true, part: 'sources' });
    }
    coordinator.changed(event);
    return result;
  };
  const manual = C.runListCheck(live.d, { manual: true, part: 'sources' });
  coordinator.active();
  resolveManual(null);
  await manual; await replacement; await tick(); await automatic;
  check('real list dispatch reentry yields one daily reservation after both manual checks',
    live.log.marked.length === 1 && live.log.ad.length === 1 && live.log.fetched.length === 2 && !M.busy(live.state()));
  for (const first of ['ad', 'sources']) {
    const second = first === 'ad' ? 'sources' : 'ad';
    const run = harness();
    const normal = run.d.net;
    let release;
    run.d.net = () => new Promise(resolve => { release = resolve; });
    const pending = C.runListCheck(run.d, { manual: true, part: first });
    run.d.net = normal;
    const other = C.runListCheck(run.d, { manual: true, part: second });
    check(first + ' first: both buttons show work immediately', M.adBusy(run.state()) && M.sourcesBusy(run.state()));
    check(first + ' first: no duplicate tap', !(await C.runListCheck(run.d, { manual: true, part: first })));
    check(first + ' first: daily check cannot overlap', !(await C.runListCheck(run.d, { manual: false })));
    check(first + ' first: other finishes independently', await other && M.busy(run.state(), first) && !M.busy(run.state(), second));
    release(null);
    check(first + ' first: offline failure affects just its row', await pending && run.state()[first].kind === 'failed'
      && run.state()[second].kind === (second === 'ad' ? 'updated' : 'applied') && !M.busy(run.state()));
    check(first + ' first: retries work and leave daily time alone',
      await C.runListCheck(run.d, { manual: true, part: first }) && run.log.marked.length === 0
      && run.log.ad.length === 1 && run.log.applied.length === 1);
  }
  const daily = harness();
  const dailyRun = C.runListCheck(daily.d, { manual: false });
  check('daily check reserves both rows before the network responds', M.adBusy(daily.state()) && M.sourcesBusy(daily.state()));
  check('manual filters cannot duplicate the daily request', !(await C.runListCheck(daily.d, { manual: true, part: 'ad' })));
  await dailyRun;
  check('one automatic filter update releases both rows', daily.log.ad.length === 1 && !M.busy(daily.state()));

  {
    const pending = harness();
    const gate = Promise.withResolvers();
    pending.d.updateAdList = () => gate.promise;
    const run = C.runListCheck(pending.d, { manual: false });
    await flush();
    check('automatic daily time does not advance while filters are unresolved', pending.log.marked.length === 0);
    gate.resolve({ ok: true, changed: false });
    await run;
    check('automatic daily time advances after both rows complete', eq(pending.log.marked, [5000]));
  }

  const handoff = harness();
  const send = handoff.d.dispatch;
  let followUp;
  handoff.d.dispatch = event => {
    const result = send(event);
    if (event.type === 'sourcesResult' && !followUp) {
      followUp = C.runListCheck(handoff.d, { manual: true, part: 'sources' });
      check('a listener starting a new sources check cannot release the reserved filter row', M.adBusy(handoff.state()));
    }
    return result;
  };
  await C.runListCheck(handoff.d, { manual: false });
  await followUp;
  check('both checks settle after a listener starts another source request', !M.busy(handoff.state())
    && handoff.log.ad.length === 1 && handoff.state().ad.kind === 'updated');
  const offline = harness();
  offline.d.net = async () => { throw new Error('network unavailable'); };
  await C.runListCheck(offline.d, { manual: false });
  check('a rejected network query releases both rows', !M.busy(offline.state()) && offline.log.fetched.length === 0);
  const switched = harness();
  let permit = true, releaseSecond;
  switched.d.automaticAllowed = () => permit;
  switched.d.lastChecked = () => 123;
  switched.d.net = () => new Promise(resolve => { releaseSecond = resolve; });
  const beforeSwitch = C.runListCheck(switched.d, { manual: false });
  permit = false; releaseSecond(net()); await beforeSwitch;
  check('turning auto off during the runner network wait releases reservations without fetching or consuming the daily gate',
    !M.busy(switched.state()) && switched.log.fetched.length === 0 && switched.log.ad.length === 0
    && switched.log.marked.length === 0);
  check('a manual button still works while automatic checks are disabled',
    await C.runListCheck({ ...switched.d, net: async () => net() }, { manual: true, part: 'ad' })
    && switched.log.ad.length === 1 && !M.busy(switched.state()));

  let h = harness();
  check('runs and applies', (await C.runListCheck(h.d, { manual: false })) && h.log.applied[0] === 10 && eq(h.state().sources, { kind: 'applied', changed: 1 }));
  check('fetches the file and its signature with credentials omitted and no custom headers', h.log.fetched.length === 2 && h.log.fetched.every((f) => f.init.credentials === 'omit' && !f.init.headers) && eq(h.log.fetched.map((f) => f.url).sort(), [C.SIGNATURE_URL, C.SOURCES_URL].sort()));
  check('both go to harshdayal.dev/maglev/lists', C.SOURCES_URL === 'https://harshdayal.dev/maglev/lists/sources.json' && C.SIGNATURE_URL === `${C.SOURCES_URL}.sig`);
  check('the 24 h gate moves after both automatic rows complete', eq(h.log.marked, [5000]));
  check('then the ad list runs, conditional', eq(h.log.ad, [true]) && eq(h.state().ad, { kind: 'updated', domains: 9 }));
  h = harness({ serial: 10 });
  await C.runListCheck(h.d, { manual: false });
  check('same serial: unchanged, nothing applied', h.log.applied.length === 0 && h.state().sources.kind === 'unchanged');
  h = harness({ serial: 11 });
  await C.runListCheck(h.d, { manual: false });
  check('lower serial: rejected (serial), nothing applied', h.log.applied.length === 0 && eq(h.state().sources, { kind: 'rejected', why: 'serial' }));
  h = harness({ verify: () => false });
  await C.runListCheck(h.d, { manual: false });
  check('bad signature: rejected, nothing applied, ad list still runs', h.log.applied.length === 0 && eq(h.state().sources, { kind: 'rejected', why: 'signature' }) && h.log.ad.length === 1);
  h = harness({ verify: () => { throw new Error('native'); } });
  await C.runListCheck(h.d, { manual: false });
  check('a verifier that throws counts as a bad signature', eq(h.state().sources, { kind: 'rejected', why: 'signature' }));
  h = harness({ body: '{"schema":2,"serial":99}' });
  await C.runListCheck(h.d, { manual: false });
  check('bad schema: rejected (schema)', h.log.applied.length === 0 && eq(h.state().sources, { kind: 'rejected', why: 'schema' }));
  h = harness({ body: 'x'.repeat(300 * 1024) });
  await C.runListCheck(h.d, { manual: false });
  check('a file over 256 KB is rejected before it is verified', eq(h.state().sources, { kind: 'rejected', why: 'schema' }));
  h = harness({ fetchThrows: true });
  store.setAppliedFile(base({ trackers: T(3) }));
  h.d.apply = store.setAppliedFile;
  await C.runListCheck(h.d, { manual: false });
  check('failed refresh keeps the last applied list separate from the provider', eq(magnet.defaultTrackers(), T(3)) && eq(trackersFor([second]), [second]));
  store.setAppliedFile(null);
  check('network error: failed (network), the ad list still runs', eq(h.state().sources, { kind: 'failed', why: 'network' }) && h.log.ad.length === 1);
  h = harness({ status: 503 });
  await C.runListCheck(h.d, { manual: false });
  check('http error: failed (http)', eq(h.state().sources, { kind: 'failed', why: 'http' }));
  h = harness({ net: net({ metered: true }) });
  await C.runListCheck(h.d, { manual: false });
  check('automatic on a metered link: sources apply, ad list skipped', h.log.applied.length === 1 && h.log.ad.length === 0 && h.state().ad.kind === 'skipped');
  h = harness({ net: net({ metered: true }) });
  await C.runListCheck(h.d, { manual: true });
  check('manual on a metered link: the ad list runs', h.log.ad.length === 1);
  h = harness({ net: net({ metered: true }), rules: { wifiOnly: true, vpnOnly: false } });
  await C.runListCheck(h.d, { manual: true });
  check('manual with Wi-Fi only on mobile data: both blocked, nothing fetched', h.log.fetched.length === 0 && eq(h.state().sources, { kind: 'failed', why: 'blocked' }) && eq(h.state().ad, { kind: 'failed', why: 'blocked' }));
  h = harness({ net: null });
  await C.runListCheck(h.d, { manual: true });
  check('offline: failed (network)', eq(h.state().sources, { kind: 'failed', why: 'network' }));
  h = harness({ ad: { ok: false, code: 'BLOCKED' } });
  await C.runListCheck(h.d, { manual: false });
  check('ad list BLOCKED maps to blocked, sources unaffected', eq(h.state().ad, { kind: 'failed', why: 'blocked' }) && h.state().sources.kind === 'applied');
  check('ad result mapping', eq(C.adResultOf({ ok: true, domains: 3, changed: false }), { kind: 'notModified' }) && eq(C.adResultOf({ ok: true, domains: 3 }), { kind: 'updated', domains: 3 }) && eq(C.adResultOf({ ok: false, code: 'HTTP_STATUS' }), { kind: 'failed', why: 'http' }) && eq(C.adResultOf({ ok: false, code: 'LIST_INVALID' }), { kind: 'failed', why: 'invalid' }) && eq(C.adResultOf({ ok: false, code: 'NETWORK' }), { kind: 'failed', why: 'network' }));
  h = harness({ ad: { ok: false, code: 'NO_WEBVIEW', skipped: true } });
  await C.runListCheck(h.d, { manual: true, part: 'ad' });
  check('Check now with no browser to block for says so', eq(h.state().ad, { kind: 'skipped', reason: 'noBrowser' }));
  // A list that is on but not in use yet: neither "Up to date" nor "no browser".
  h = harness({ ad: { ok: false, code: 'LIST_WAITING', skipped: true } });
  await C.runListCheck(h.d, { manual: true, part: 'ad' });
  check('Check now beside a list that is on and not in use claims nothing', eq(h.state().ad, { kind: 'skipped' }));
  check('native\'s "waiting" result is that case', /case 'waiting':[\s\S]{0,200}return \{ ok: false, code: 'LIST_WAITING', skipped: true \}/.test(fs.readFileSync(path.join(__dirname, '..', 'utils/lists/index.ts'), 'utf8')));
  h = harness();
  const first = C.runListCheck(h.d, { manual: true });
  check('a second check while one runs is refused', (await C.runListCheck(h.d, { manual: true })) === false);
  await first;

  console.log('[a real signature round trip (node:crypto stands in for the Kotlin verifier)]');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const signed = JSON.stringify(base({ serial: 20, sources: { nyaa: { mirrors: ['https://signed.example'] } } }));
  const sigB64 = crypto.sign('sha256', Buffer.from(signed), privateKey).toString('base64');
  const verifyWith = (pub) => async (b, sig) => { try { return crypto.verify('sha256', Buffer.from(b), pub, Buffer.from(sig, 'base64')); } catch { return false; } };
  check('the signature is DER (starts with 0x30)', Buffer.from(sigB64, 'base64')[0] === 0x30);
  h = harness({ body: signed, sig: sigB64 + '\n', verify: verifyWith(publicKey) });
  await C.runListCheck(h.d, { manual: false });
  check('a correctly signed file is applied', h.log.applied[0] === 20 && h.state().sources.kind === 'applied');
  h = harness({ body: signed.replace('signed.example', 'evil.example'), sig: sigB64, verify: verifyWith(publicKey) });
  await C.runListCheck(h.d, { manual: false });
  check('a tampered body is never applied', h.log.applied.length === 0 && eq(h.state().sources, { kind: 'rejected', why: 'signature' }));
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  h = harness({ body: signed, sig: sigB64, verify: verifyWith(other.publicKey) });
  await C.runListCheck(h.d, { manual: false });
  check('a signature from another key is never applied', h.log.applied.length === 0 && eq(h.state().sources, { kind: 'rejected', why: 'signature' }));
  h = harness({ body: signed, sig: 'not base64 !!', verify: verifyWith(publicKey) });
  await C.runListCheck(h.d, { manual: false });
  check('garbage in place of a signature is never applied', h.log.applied.length === 0);
  const embedded = Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'modules/maglev-engine/android/src/main/java/com/maglev/engine/lists/ListKeys.kt'), 'utf8').match(/"([A-Za-z0-9+/=]{100,})"/)[1], 'base64');
  const embeddedKey = crypto.createPublicKey({ key: embedded, format: 'der', type: 'spki' });
  check('the embedded key is a P-256 public key', embeddedKey.asymmetricKeyType === 'ec' && embeddedKey.asymmetricKeyDetails.namedCurve === 'prime256v1');

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll list checks passed.');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
