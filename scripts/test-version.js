// Tests for scripts/bump-version.js (versions are <major>.<minor>, or <major>.<minor>.<patch> for a fix release).
const assert = require('assert');
const { parseVersion, bump, versionCode, releaseTag, checkTag, readmeTag, rewriteReadme } = require('./bump-version');

assert.deepStrictEqual(parseVersion('0.1'), { major: 0, minor: 1, patch: 0 });
assert.deepStrictEqual(parseVersion('2.15'), { major: 2, minor: 15, patch: 0 });
assert.deepStrictEqual(parseVersion('1.0.1'), { major: 1, minor: 0, patch: 1 });
assert.throws(() => parseVersion('0.1.0'), /not 0\.1\.0/);
assert.throws(() => parseVersion('1.0.100'), /patch/);
assert.throws(() => parseVersion('1.0.1.2'), /<major>\.<minor>/);
assert.throws(() => parseVersion('v0.1'), /<major>\.<minor>/);
assert.throws(() => parseVersion('1.100'), /minor/);

assert.strictEqual(bump('0.1', 'minor'), '0.2');
assert.strictEqual(bump('0.9', 'minor'), '0.10');
assert.strictEqual(bump('0.12', 'major'), '1.0');
assert.strictEqual(bump('1.0', 'patch'), '1.0.1');
assert.strictEqual(bump('1.0.1', 'patch'), '1.0.2');
assert.strictEqual(bump('1.0.1', 'minor'), '1.1');
assert.strictEqual(bump('1.0.1', 'major'), '2.0');
assert.throws(() => bump('1.0.99', 'patch'), /above 99/);
assert.throws(() => bump('0.1', 'huge'), /patch, minor or major/);

// Android versionCode must always grow: major*10000 + minor*100 + patch (ABI splits then multiply by 10).
assert.strictEqual(versionCode('0.1'), 100);
assert.strictEqual(versionCode('0.12'), 1200);
assert.strictEqual(versionCode('1.0'), 10000);
assert.strictEqual(versionCode(bump('1.0', 'minor')), 10100);
assert.strictEqual(versionCode(bump('1.0', 'major')), 20000);
assert.strictEqual(versionCode('1.0.1'), 10001);
assert.strictEqual(versionCode('1.0.2'), 10002);
assert(versionCode('1.0.99') < versionCode('1.1'));
assert(versionCode(bump('0.99', 'major')) > versionCode('0.99'));
assert.throws(() => bump('0.99', 'minor'), /above 99/);

assert.strictEqual(releaseTag('0.1'), 'v0.1');
assert.strictEqual(releaseTag('0.1', true), 'v0.1-beta');
assert.strictEqual(releaseTag('1.0', false), 'v1.0');
assert.strictEqual(checkTag('v0.1-beta', '0.1'), false);
assert.strictEqual(checkTag('v0.1', '0.1'), true);
assert.strictEqual(checkTag('v0.2-beta', '0.1'), false);
assert.strictEqual(checkTag('v0.1.0-beta', '0.1'), false);
assert.strictEqual(releaseTag('1.0.1'), 'v1.0.1');
assert.strictEqual(checkTag('v1.0.1', '1.0.1'), true);
assert.strictEqual(checkTag('v1.0', '1.0.1'), false);
assert.strictEqual(checkTag('v1.0.1', '1.0'), false);

// README download links follow the version.
const B = 'https://github.com/Kaos599/Maglev/releases/download';
const table = (t) =>
  ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'universal']
    .map((a) => `| \`Maglev-${t}-${a}.apk\` | x | [Download](${B}/${t}/Maglev-${t}-${a}.apk) |`)
    .join('\n') + `\nEach release has a [\`SHA256SUMS\`](${B}/${t}/SHA256SUMS) file:\n`;
const doc = (t) => `# Maglev\n${table(t)}\nSee https://github.com/Kaos599/Maglev/releases/tag/v0.1 for more.\n`;
assert.strictEqual(readmeTag(doc('v1.1.3')), 'v1.1.3');
assert.strictEqual(rewriteReadme(doc('v1.1.3'), 'v1.2'), doc('v1.2'));
assert.strictEqual(rewriteReadme(doc('v1.1.3'), 'v1.1.4'), doc('v1.1.4'));
assert.strictEqual(rewriteReadme(doc('v1.2'), 'v1.2.1'), doc('v1.2.1'));
assert.strictEqual(rewriteReadme(doc('v1.1.3'), 'v2.0'), doc('v2.0'));
assert.throws(() => readmeTag('# no links'), /no release download links/);
assert.throws(() => readmeTag(doc('v1.1.3').replace(/SHA256SUMS\)/, 'SHA256SUMS.txt)')), /missing: SHA256SUMS/);
assert.throws(() => readmeTag(doc('v1.1.3').replace('v1.1.3/SHA256SUMS', 'v1.1.2/SHA256SUMS')), /mix versions/);
assert.throws(() => readmeTag(doc('v1.1.3').replace(/^.*x86_64.*\n/m, '')), /missing: x86_64/);
assert.throws(() => rewriteReadme('# nothing', 'v1.2'), /no release download links/);

// The 1.4 release: 10400 for the release, one below (10399) for dev and pull request builds, which is still above 1.3.x.
assert.strictEqual(versionCode('1.4'), 10400);
assert.strictEqual(versionCode('1.4') - 1, versionCode('1.3.99'), 'a dev build of x.y is the previous minor at patch 99');
assert(versionCode('1.4') - 1 > versionCode('1.3.4'), 'a 1.4 dev build is newer than every real 1.3.x');

// The committed version block in android/app/build.gradle: the APKs carry these numbers, not app.json.
const fs = require('fs');
const path = require('path');
const gradleVersion = require('./lib/android-version');
const gradleText = fs.readFileSync(path.join(__dirname, '..', gradleVersion.GRADLE_FILE), 'utf8');
const committed = gradleVersion.parseGradle(gradleText);
assert.match(committed.version, /^\d+\.\d+(\.\d+)?$/, `versionName "${committed.version}" must be <major>.<minor>[.<patch>]`);
assert.strictEqual(committed.versionCode, versionCode(committed.version), 'the committed versionCode is the one versionName computes');

// ABI splits: versionCode = base * 10 + digit, one digit per ABI, 0 for the universal APK and the bundle.
const abiLine = /^def abiCodes = \[(.*)\]$/m.exec(gradleText);
assert(abiLine, 'android/app/build.gradle must define abiCodes');
const abiDigits = Object.fromEntries([...abiLine[1].matchAll(/"([^"]+)":\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
assert.deepStrictEqual(abiDigits, { 'armeabi-v7a': 1, 'x86_64': 3, 'arm64-v8a': 4 }, 'ABI digits: armeabi-v7a 1, x86_64 3, arm64-v8a 4');
assert(
  /output\.versionCode\.set\(base \* 10 \+ abiCodes\.get\(abiFilter\?\.identifier, 0\)\)/.test(gradleText),
  'every APK code is base * 10 + its ABI digit, and 0 without an ABI filter',
);
const base = committed.versionCode;
const codes = { universal: base * 10, ...Object.fromEntries(Object.entries(abiDigits).map(([abi, digit]) => [abi, base * 10 + digit])) };
for (const [abi, code] of Object.entries(codes)) assert.strictEqual(Math.floor(code / 10), base, `${abi}: ${code} carries base ${base}`);
assert.strictEqual(codes.universal, base * 10, 'the universal APK and the bundle are the bare base');
assert.strictEqual(new Set(Object.values(codes)).size, Object.keys(codes).length, 'the ABI digits are unique, so no two APKs share a versionCode');

// A build that is not a release (MAGLEV_BUILD_LABEL, "dev.123" or "pr.45") takes one base below the release's.
assert(
  /def base = output\.versionCode\.getOrElse\(1\) - \(maglevBuildLabel \? 1 : 0\)/.test(gradleText),
  'a labelled build subtracts one base',
);
assert.strictEqual((base - 1) * 10 + 4, codes['arm64-v8a'] - 10, 'a labelled arm64 build is ten below the release APK');

// The base may still be the last shipped one right after a release, so this warns instead of failing.
// It compares with a local manifest when one is readable (a release workflow checkout, or MAGLEV_UPDATE_MANIFEST).
let newest = null;
for (const rel of [process.env.MAGLEV_UPDATE_MANIFEST, 'maglev-update.json', 'update/maglev-update.json'].filter(Boolean)) {
  const file = path.join(__dirname, '..', rel);
  if (!fs.existsSync(file)) continue;
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number.isInteger(m.versionCode) && (!newest || m.versionCode > newest.versionCode)) newest = m;
  } catch {
    console.warn(`warning: ${rel} is not readable JSON; skipped`);
  }
}
if (newest && base === newest.versionCode) {
  console.warn(`warning: base ${base} is already in the update manifest of ${newest.tag || 'a release'}; bump the version before releasing`);
} else if (newest && base < newest.versionCode) {
  console.warn(`warning: base ${base} is behind the newest update manifest (${newest.tag || 'a release'}, ${newest.versionCode})`);
}
// The version lives in android/app/build.gradle; the release scripts read and rewrite those two lines.
const fixture = `android {\n    defaultConfig {\n        versionCode 10700\n        versionName "1.7"\n    }\n}\n`;
assert.deepStrictEqual(gradleVersion.parseGradle(fixture), { version: '1.7', versionCode: 10700 });
const bumped = gradleVersion.rewriteGradle(fixture, '1.7.1', versionCode('1.7.1'));
assert.deepStrictEqual(gradleVersion.parseGradle(bumped), { version: '1.7.1', versionCode: 10701 });
assert.strictEqual(gradleVersion.rewriteGradle(bumped, '1.7.1', 10701), bumped, 'rewriting the same version changes nothing');
assert.throws(() => gradleVersion.parseGradle('android { }'), /versionName/);

console.log('test-version: all assertions passed');
