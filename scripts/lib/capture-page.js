const fs = require('node:fs');
const path = require('node:path');

/** Expand the same Kotlin templates used by PageScan for a main-frame document. */
function pageScript() {
  const file = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageScan.kt';
  const kotlin = fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
  const expand = s => s.replaceAll("$" + "{'$'}", '$');
  const title = expand(/const val PLAYER_TITLE_JS = """([\s\S]*?)"""/.exec(kotlin)[1]);
  const main = /private fun mainScript\(nonce: String\): String = """([\s\S]*?)"""/.exec(kotlin)[1];
  const [, max, extra, after] = /sources\(max = (\d+), scanExtra = "(.*)", after = "(.*)"\)}/.exec(main);
  const shared = /internal fun sources\(max: Int[\s\S]*?return """([\s\S]*?)"""/.exec(kotlin)[1];
  const post = /post: String = "(function post.*)"/.exec(kotlin)[1];
  const body = expand(shared).replaceAll('$max', max).replaceAll('$frame', 'false')
    .replace('$post', () => post).replace('$PLAYER_TITLE_JS', () => title)
    .replace('$scanExtra', () => extra).replace('$after', () => after.replaceAll('\\n', '\n'));
  return main.replace('$nonce', 'fixture').replace(/^\$\{sources\(.*\)\}$/m, () => body);
}

/** Run the main-frame scanner once. Record which anchors it read and which links crossed the bridge. */
function scanAnchors(links, base) {
  const source = pageScript();
  const max = Number(/\bMAX = (\d+)/.exec(source)[1]);
  const visited = new Set();
  const reports = [];
  const anchors = links.map((href, index) => ({
    getAttribute(key) {
      if (key !== 'href') return null;
      visited.add(index);
      return href;
    },
  }));
  const document = {
    URL: base, baseURI: base, documentElement: {}, images: [], addEventListener() {},
    querySelectorAll: selector => selector === 'a[href]' ? anchors : [],
    getElementsByTagName: () => anchors,
  };
  const window = {
    addEventListener() {},
    MaglevScan: {
      report(message) {
        for (const item of JSON.parse(message).items) {
          if (item.t === 'link') reports.push(item.u);
        }
      },
    },
  };
  // Record raw values before URL normalization merges distinct aliases. Set.add always returns the set.
  const accepted = new Set();
  const observed = source.replace("if (url) push(list, url, 'link'", "if (url && accepted.add(href)) push(list, url, 'link'");
  if (observed === source) throw new Error('Missing scanner link filter');
  const run = new Function('window', 'document', 'MutationObserver', 'setTimeout', 'navigator', 'accepted', observed);
  run(window, document, class { observe() {} }, () => 1, {}, accepted);
  return { max, visited, accepted, reports };
}

module.exports = { pageScript, scanAnchors };
