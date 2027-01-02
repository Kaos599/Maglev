const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** Sorted distinct argument names, or null when the text contains malformed braces. */
function placeholderNames(text) {
  if (typeof text !== 'string' || /[{}]/.test(text.replace(PLACEHOLDER, ''))) return null;
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]))].sort();
}

/**
 * Only positional specifiers used by the Android text helpers are accepted.
 * Bound numeric fields so a typo cannot request an enormous padding width.
 */
function androidTokens(display) {
  const positional = /%%|%[1-9]\d?\$(?:s|(?:0?[1-9]\d?)?d|(?:\.\d{1,2})?f)/g;
  if (display.replace(positional, '').includes('%')) return null;
  return (display.match(positional) ?? []).sort();
}

/** Android's escapes decoded. Our own, because the one in expo/config-plugins differs between its patch versions. */
function unescapeAndroid(text) {
  return text.replace(/\\(?:u([0-9a-fA-F]{4})|([\s\S]))/g, (_, code, char) =>
    code ? String.fromCharCode(parseInt(code, 16)) : { n: '\n', t: '\t' }[char] ?? char);
}

module.exports = { placeholderNames, androidTokens, unescapeAndroid };
