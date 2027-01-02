#!/usr/bin/env node
/**
 * Rule pauses: "Resume anyway" per item, and seeding on mobile data (static checks).
 */
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const kt = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
const src = 'modules/maglev-engine/src/';
const rs = 'native/maglev-core/src/';

const host = read(kt + 'EngineHost.kt');
const mod = read(kt + 'MaglevEngineModule.kt');
const nativeCore = read(kt + 'NativeCore.kt');
const notif = read(kt + 'service/Notifications.kt') + read(kt + 'service/DownloadNoticeText.kt');
const types = read(src + 'MaglevEngine.types.ts');
const bridge = read(src + 'MaglevNativeBridge.ts');
const mock = read(src + 'MaglevMockEngine.ts');
const mockDl = read(src + 'MaglevMockDownloads.ts');
const settingsTypes = read(src + 'MaglevSettings.types.ts');
const toNative = read(src + 'toNativeConfig.ts');
const sched = read(rs + 'scheduler.rs');
const engine = readRustModule(rs + 'engine.rs');
const meta = read(rs + 'meta.rs');
const jni = read(rs + 'jni.rs');
const dl = readRustModule(rs + 'http_dl/driver.rs');

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}


check('the policy checks read one resolved implementation of each handler',
  [host, mod, engine, dl].every(source => !/^(?:<{7} |={7}$|>{7} )/m.test(source)));

for (const fn of ['resumeAnyway', 'resumeDownloadAnyway']) {
  check(`module exposes ${fn}`, new RegExp(`AsyncFunction\\("${fn}"\\)`).test(mod));
  const result = fn === 'resumeDownloadAnyway' ? 'DownloadResumeResult' : '(?:EngineResult|ResumeResult)';
  check(`TS interface declares ${fn}`, new RegExp(`${fn}\\(id: string\\): Promise<${result}>`).test(types));
  check(`bridge implements ${fn}`, new RegExp(`public ${fn}\\(`).test(bridge));
  check(`mock engine implements ${fn}`, new RegExp(`public async ${fn}\\(`).test(mock));
}
const downloadResume = /export type DownloadResumeResult = EngineResult<\{([^}]*)\}>;/.exec(types)?.[1] ?? '';
check('the download resume result reports storage holds and admits only a positive start receipt',
  /\bheld\?: boolean;/.test(downloadResume) &&
  /\bforOthers\?: boolean;/.test(downloadResume) &&
  /\bstarted\?: true\s*;?\s*$/.test(downloadResume));
check('NativeCore declares both JNI calls', /nativeResumeAnyway/.test(nativeCore) && /nativeResumeDownloadAnyway/.test(nativeCore));
check('Rust exports both JNI calls', /NativeCore_nativeResumeAnyway/.test(jni) && /NativeCore_nativeResumeDownloadAnyway/.test(jni));
check('snapshots carry allowedAnyway (torrent and download)', (types.match(/allowedAnyway\?: boolean/g) || []).length >= 3);

check('settings default seedOnMobileData is false', /seedOnMobileData:\s*false/.test(settingsTypes));
check('toGovernance sends seedOnMobileData', /seedOnMobileData:\s*network\.seedOnMobileData/.test(toNative));
check('GovernanceConfig has seedOnMobileData', /seedOnMobileData: boolean/.test(types));
check('Kotlin Governance reads seedOnMobileData from the module call', /seedOnMobileData = rules\["seedOnMobileData"\]/.test(mod));
check('Kotlin persists seedOnMobileData', /putBoolean\("seedOnMobileData"/.test(host) && /getBoolean\("seedOnMobileData"/.test(host));

const networkRules = read(kt + 'network/NetworkRules.kt');
const governancePass = host.split('private fun evaluateGovernance(')[1]?.split('\n    }')[0]
  .replace(/^[ \t]*\/\/[^\n]*\n/gm, '') ?? '';
check('governance sends seed_metered', networkRules.includes('send("seed_metered", allow)') &&
  /rules\.applyTo\([\s\S]*?send = ::sendRule,\s*\)/.test(governancePass) &&
  /fun sendRule\(tag: String, allowed: Boolean\): Boolean \{\s*if \(!allowed\) return send\(tag, false, force\)\s*if \(staleRelease \|\| !governanceInputsCurrent\(inputs\)\)[\s\S]*?if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false\s*val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)/.test(governancePass) &&
  /canSend\.admitIfReady\(afterNotification = \{\s*scope\.launch \{ evaluateGovernance\(force = false, retry = true\) \}\s*\}\) \{ NativeCore\.nativeSetTransfersAllowed\(true, reason\) \}/.test(host) &&
  /News\.restricting \{ call \{ NativeCore\.nativeSetTransfersAllowed\(false, reason\) \} \}/.test(host));
check('seed_metered reuses the Wi-Fi only link check (unmeteredLink)',
  networkRules.includes('val metered = known && !n.unmeteredLink') &&
  networkRules.includes('val seedMeteredBlocked = !seedOnMobileData && metered') &&
  networkRules.includes('val wifiBlocked = wifiOnly && metered'));
check('summarize treats seed_metered as rule-paused', /"seed_metered" -> \{ byRules\+\+/.test(host));
check('rule reason can be seed_metered', /"seed_metered"/.test((/val reason = when \{[\s\S]*?\n        \}/.exec(host) || [''])[0]));


check('planner skips exempt items for the exemptable tags', /pub const EXEMPTABLE_TAGS/.test(sched) && /exempt/.test(sched));
check('exemptable set is exactly the five rule tags', /EXEMPTABLE_TAGS: \[&str; 5\] = \["wifi_only", "battery", "charging_only", "schedule", "seed_metered"\]/.test(sched));
check('seed_metered applies to finished torrents only (planner)', /seed_metered/.test(sched) && /finished/.test(sched));
check('meta persists allowed_anyway', /pub allowed_anyway: bool/.test(meta));
check('engine has resume_anyway and clears on user pause', /pub fn resume_anyway/.test(engine) && /allowed_anyway = false/.test(engine));
check('downloads persist allowed_anyway and skip exempt tags', /pub allowed_anyway: bool/.test(dl) && /EXEMPTABLE_TAGS|fn effective_blocked/.test(dl));
check('Kotlin resumeAnyway wakes the service', /fun resumeAnyway[\s\S]{0,600}(setWanted|requestResumeIfAllowed)/.test(host));

require('./lib/android-strings').readAndroidStrings().then((strings) => {
  check('notification copy: seeding waits for Wi-Fi',
    notif.includes('s.ruleReason == "seed_metered" -> text(R.string.maglev_notice_state_seeding_wifi)') &&
    strings.maglev_notice_state_seeding_wifi === 'Paused: seeding waits for Wi-Fi');
  if (failed) {
    console.log(`\n${failed} check(s) failed`);
    process.exitCode = 1;
  } else console.log('\nAll rule-override checks passed');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
