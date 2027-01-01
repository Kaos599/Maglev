import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE = 25 * 1024 * 1024;
const MAX_FILES = 20_000;
const assetCache = '  Cache-Control: public, max-age=3600\n';
const cacheHeaders = [
  '/maglev/assets/*\n' + assetCache + '  Access-Control-Allow-Origin: *\n',
  ...['/maglev/favicon.ico', '/maglev/favicon.svg', '/maglev/apple-touch-icon.png'].map(path => path + '\n' + assetCache),
].join('\n');
const previewHeaders = '/maglev\n  X-Robots-Tag: noindex\n\n/maglev/*\n  X-Robots-Tag: noindex\n';
const within = (parent, child) => { const rel = relative(parent, child); return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !rel.startsWith(sep)); };

/** Stage a verified Pages tree into a new, separate asset directory. */
export function stage(source, destination, publicKey, target = 'preview') {
  if (target !== 'preview') throw new Error('invalid deployment target, preview only');
  const sourcePath = resolve(source);
  if (lstatSync(sourcePath).isSymbolicLink()) throw new Error('unsafe source symlink');
  const src = realpathSync(sourcePath);
  const dest = join(realpathSync(dirname(resolve(destination))), resolve(destination).split(sep).pop());
  if (within(src, dest) || within(dest, src)) throw new Error('source and destination overlap');
  try { lstatSync(dest); throw new Error('destination already exists'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const files = [];
  function walk(dir, rel = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = entry.name;
      if (/[\x00-\x1f\x7f\\]/.test(name) || name === '.' || name === '..') throw new Error(`unsafe path: ${name}`);
      const path = rel ? `${rel}/${name}` : name;
      if (path === 'fdroid') continue;
      const full = join(dir, name);
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) throw new Error(`unsafe symlink: ${path}`);
      if (stat.isDirectory()) walk(full, path);
      else if (stat.isFile()) {
        if (path === '_headers' || path === '_redirects') throw new Error(`existing ${path} requires manual review`);
        if (stat.size > MAX_FILE) throw new Error(`file too large: ${path}`);
        files.push({ path, size: stat.size });
        if (files.length + 1 > MAX_FILES) throw new Error('too many files for the free plan');
      } else throw new Error(`unsafe file type: ${path}`);
    }
  }
  walk(src);
  const names = new Set(files.map(f => f.path));
  for (const path of ['index.html', '404.html', 'docs/index.html', 'docs/404.html', 'lists/sources.json', 'lists/sources.json.sig']) {
    if (!names.has(path)) throw new Error(`missing required file: ${path}`);
  }
  const body = readFileSync(join(src, 'lists/sources.json'));
  const signatureBytes = readFileSync(join(src, 'lists/sources.json.sig'));
  const signature = signatureBytes.toString('utf8').trim();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(signature) || !signature || !verify('sha256', body, publicKey, Buffer.from(signature, 'base64'))) throw new Error('source list signature invalid');
  const serial = JSON.parse(body.toString('utf8')).serial;
  if (!Number.isSafeInteger(serial) || serial < 0) throw new Error('invalid list serial');
  mkdirSync(dest);
  const hashes = {};
  for (const file of files) {
    const target = join(dest, file.path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(src, file.path), target, constants.COPYFILE_EXCL);
    const data = readFileSync(target);
    if (data.length !== file.size || !data.equals(readFileSync(join(src, file.path)))) throw new Error(`source changed while copying: ${file.path}`);
    hashes[file.path] = createHash('sha256').update(data).digest('hex');
  }
  if (!readFileSync(join(dest, 'lists/sources.json')).equals(body) || !readFileSync(join(dest, 'lists/sources.json.sig')).equals(signatureBytes)) throw new Error('signed list changed while staging');
  const headers = previewHeaders + '\n' + cacheHeaders;
  writeFileSync(join(dest, '_headers'), headers, { flag: 'wx' });
  hashes._headers = createHash('sha256').update(headers).digest('hex');
  return { serial, fileCount: files.length + 1, hashes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4) throw new Error('usage: node cloudflare/stage.mjs <verified-pages-directory> preview');
    const here = dirname(fileURLToPath(import.meta.url));
    const keyFile = join(here, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/lists/ListKeys.kt');
    const match = readFileSync(keyFile, 'utf8').match(/PUBLIC_KEY_SPKI_B64\s*=\s*"([A-Za-z0-9+/=]+)"/);
    if (!match) throw new Error('cannot read the app public key');
    const key = createPublicKey({ key: Buffer.from(match[1], 'base64'), format: 'der', type: 'spki' });
    console.log(JSON.stringify(stage(process.argv[2], join(here, '_cf-site'), key, process.argv[3]), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
