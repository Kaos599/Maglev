// Start the longest checks first so the share hand-off timers overlap other work.
// Every runner must use the same ordering, independent of its local cache or CPU.
const slow = [
  'test-share-while-adding',
  'tsc',
  'test-browser-found-files',
  'test-page-open',
  'test-engine-context',
  'test-browser-tray-video-first',
];

module.exports = function checkShard(checks, spec) {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(spec);
  const index = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (!match || index > total || total > checks.length) {
    throw new Error('--shard expects index/total with 1 <= index <= total <= number of checks');
  }
  const rank = (c) => slow.includes(c.name) ? slow.indexOf(c.name) : slow.length;
  return [...checks]
    .sort((a, b) => rank(a) - rank(b))
    .filter((_, i) => i % total === index - 1);
};
