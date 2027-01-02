#!/usr/bin/env node
/**
 * Service keeps running for link downloads (static contract).
 *
 * Bug: the download notification vanished when only link (HTTP) downloads were active after a restart or
 * an app open. headlessStart counted torrents only, summarize ignored the "offline" pause tag, and
 * downloads restored as needs_link were dropped without a word.
 *
 * Checks the Kotlin sources and Android notice copy.
 */
const fs = require('fs');
const path = require('path');
const { readAndroidPlurals } = require('./lib/android-strings');

const root = path.join(__dirname, '..');
const kt = path.join(root, 'modules/maglev-engine/android/src/main/java/com/maglev/engine');
const read = (p) => fs.readFileSync(p, 'utf8');
const host = read(path.join(kt, 'EngineHost.kt'));
const notif = read(path.join(kt, 'service/Notifications.kt'));
const entry = read(path.join(kt, 'RestartEntry.kt'));
const policy = read(path.join(kt, 'RestartPolicy.kt'));

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

function body(src, re) {
  const m = re.exec(src);
  if (!m) return '';
  let i = src.indexOf('{', m.index + m[0].length - 1);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return '';
}

const headless = body(host, /fun headlessStartLocked\([^)]*\)\s*\{/);
const poll = body(host, /private fun pollLocked\(\)\s*\{/);
const summarize = body(host, /private fun summarize\([^)]*\)[^{]*\{/);

check('headlessStart is found', headless.length > 0);
check('headlessStart reads the downloads list', /\["downloads"\]/.test(headless));
check(
  'headlessStart counts downloads (shared helper or downloadsAsTransfers)',
  /allTransfers\(|downloadsAsTransfers\(/.test(headless),
);
check('pollLocked uses the same shared helper', /allTransfers\(/.test(poll) && /allTransfers\(/.test(headless));
check('summarize handles the offline pause tag', /(?:"offline"|TAG_OFFLINE)\s*->/.test(summarize));
check('offline counts as a rule pause', /(?:"offline"|TAG_OFFLINE)\s*->\s*\{[^}]*byRules\+\+/.test(summarize));

check('a needs-link notification exists', /fun notifyNeedsLink\(/.test(notif));
check('EngineHost posts it for needs_link downloads', /"needs_link"/.test(host) && /notifyNeedsLink\(/.test(host));
check('headlessStart posts it too', /needsLink|NeedsLink/.test(headless));

// A process Android starts for a direct-boot component runs before the phone is unlocked, with only the providers that
// are direct-boot aware. androidx.startup's is not, so WorkManager stays uninitialised in it, and Android's catch-up at
// the unlock skips a process that started once the storage key was open (every phone with no lock screen). Opening
// Maglev reuses that process, and no feed, filter list or retry is scheduled in it.
const manifest = read(path.join(root, 'modules/maglev-engine/android/src/main/AndroidManifest.xml')).replace(/<!--[\s\S]*?-->/g, '');
const boot = (manifest.match(/<receiver\b[^>]*"\.BootReceiver"[\s\S]*?<\/receiver>/) || [''])[0];
check('the boot receiver starts after a reboot and an app update',
  /"android\.intent\.action\.BOOT_COMPLETED"/.test(boot) && /"android\.intent\.action\.MY_PACKAGE_REPLACED"/.test(boot));
check('nothing starts Maglev before the phone is unlocked', !/directBootAware\s*=\s*"true"|LOCKED_BOOT_COMPLETED/.test(manifest));
const startupProviders = [...manifest.matchAll(/<provider\b[^>]*android:name="androidx\.startup\.InitializationProvider"[^>]*>/g)];
check('WorkManager keeps its own start-up initialiser', !/WorkManagerInitializer/.test(manifest) &&
  startupProviders.every(([provider]) => !/tools:node=/.test(provider) || /tools:node="merge"/.test(provider)));

check('app open checks historical exit reasons', /getHistoricalProcessExitReasons/.test(entry));
check('that check is guarded by an SDK version', /SDK_INT\s*(?:>=|<)\s*(?:Build\.VERSION_CODES\.R|30)/.test(entry));
check('it looks for REASON_USER_REQUESTED', /REASON_USER_REQUESTED/.test(entry));

check('RestartPolicy doc covers link downloads', /link download/i.test(policy));

// The debrid wait worker may be the only thing holding a job's downloads when Android refuses the download service a
// start from the background. Its periodic work must not be cancelled (which stops the running worker too) until the
// service runs in the foreground or the files stop.
const wait = read(path.join(kt, 'debrid/DebridWaitWorker.kt'));
const waitState = body(wait, /fun state\([^)]*\)[^{]*\{/);
check('debrid wait state is found', waitState.length > 0);
check('debrid wait state takes whether the service holds the downloads', /fun state\([^)]*serviceHolds: Boolean\)/.test(wait));
check('a downloading job with running files still needs the worker while the service does not hold them',
  /if \(serviceHolds\) emptySet\(\)/.test(waitState) && /id in unheld/.test(waitState));
check('running files include queued and verifying ones', /RUNNING_DOWNLOAD = setOf\("downloading", "resolving", "verifying", "queued"\)/.test(wait));
check('the poll passes whether the service runs in the foreground',
  /serviceHolds = MaglevTorrentService\.instance\?\.isForeground == true[\s\S]{0,200}DebridWait\.state\(debridJobs, downloads, serviceHolds\)/.test(poll));

async function checkNoticeCopy() {
  const plurals = await readAndroidPlurals();
  const needsLink = body(notif, /fun notifyNeedsLink\(/);
  const title = plurals.maglev_notice_need_new_link;
  check('it says "need(s) a new link"', /quantity\(R\.plurals\.maglev_notice_need_new_link, count, count\)/.test(needsLink) &&
    title?.one === '%1$d download needs a new link' && title?.other === '%1$d downloads need a new link');
  process.exitCode = failed ? 1 : 0;
}

checkNoticeCopy().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
