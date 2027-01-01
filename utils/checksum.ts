/** Accept a single publisher checksum, including GNU sha256sum and BSD tagged output. */
export function compareChecksum(input: string, actual: string) {
  if (input.length > 4096) return 'invalid';
  const line = input.trim();
  if (!line) return 'empty';
  const expected = /^([a-f0-9]{64})(?: [ *].+)?$/i.exec(line)?.[1]
    ?? /^SHA-?256 *\(.+\) *= *([a-f0-9]{64})$/i.exec(line)?.[1];
  if (!expected) return 'invalid';
  return expected.toLowerCase() === actual ? 'match' : 'mismatch';
}

/** Build the external report from a native digest only. */
export function virusTotalReport(hash: string) {
  return /^[a-f0-9]{64}$/.test(hash) ? `https://www.virustotal.com/gui/file/${hash}` : null;
}
