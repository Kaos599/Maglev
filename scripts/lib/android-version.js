// The app version lives in android/app/build.gradle, the Gradle build's own manifest:
//   versionName "1.7"     the <major>.<minor>[.<patch>] version people see
//   versionCode 10700    major*10000 + minor*100 + patch (ABI splits then use code*10 + abi digit)
// package.json mirrors the name as semver because npm requires three parts.
const fs = require('fs');
const path = require('path');

const GRADLE_FILE = 'android/app/build.gradle';

const CODE_RE = /^(\s*)versionCode\s+(\d+)\s*$/m;
const NAME_RE = /^(\s*)versionName\s+"([^"]+)"\s*$/m;

function one(text, re, what) {
  const all = [...text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))];
  if (all.length !== 1) throw new Error(`${GRADLE_FILE} must have exactly one ${what} line, found ${all.length}`);
  return all[0];
}

/** { version, versionCode } from the text of android/app/build.gradle. */
function parseGradle(text) {
  const name = one(text, NAME_RE, 'versionName');
  const code = one(text, CODE_RE, 'versionCode');
  return { version: name[2], versionCode: Number(code[2]) };
}

/** The same text with the versionName and versionCode lines replaced. */
function rewriteGradle(text, version, versionCode) {
  parseGradle(text); // fails on a file with no single version line, before anything is changed
  return text.replace(NAME_RE, (_, indent) => `${indent}versionName "${version}"`).replace(CODE_RE, (_, indent) => `${indent}versionCode ${versionCode}`);
}

function gradlePath(root) {
  return path.join(root, GRADLE_FILE);
}

function readVersion(root) {
  return parseGradle(fs.readFileSync(gradlePath(root), 'utf8'));
}

function writeVersion(root, version, versionCode) {
  const file = gradlePath(root);
  fs.writeFileSync(file, rewriteGradle(fs.readFileSync(file, 'utf8'), version, versionCode));
}

module.exports = { GRADLE_FILE, parseGradle, rewriteGradle, readVersion, writeVersion };
