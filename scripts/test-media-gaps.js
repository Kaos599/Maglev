// Focused regression checks for the affected media error and queue screens.
module.exports = async ({ read, check }) => {
  const empty = read('components/ui/EmptyBlock.tsx');
  const queue = read('app/choose-videos.tsx');
  const sign = read('components/videoSites/SignInBlock.tsx');
  check('media error pairs are opt-in and preserve the supplied order', /pairedActions\?: boolean/.test(empty) && /<ButtonPair keepOrder>/.test(empty) && /pairedActions && primary && secondary/.test(empty));
  const ts = require('typescript');
  const React = require('react');
  const start = empty.indexOf('export function EmptyBlock(');
  const finish = empty.indexOf('\nconst makeStyles', start);
  if (start >= 0 && finish > start) {
    const js = ts.transpileModule(empty.slice(start, finish).replace('export function', 'function') + '\nEmptyBlock;', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
    const Value = class { interpolate() { return 0; } };
    const render = require('node:vm').runInNewContext(js, {
      React, RISE: 6, Animated: { Value, View: 'AnimatedView' }, View: 'View', Text: 'Text', PixelIcon: 'PixelIcon', Button: 'Button', ButtonPair: 'ButtonPair',
      useTheme: () => ({ colors: {} }), useMemo: (fn) => fn(), useReduceMotion: () => true, useEffect() {}, useRef: (value) => ({ current: value }), makeStyles: () => ({}),
    });
    for (const paired of [false, true]) {
      const calls = [];
      const tree = render({ icon: 'warning', title: 'Error', pairedActions: paired, primary: { label: 'First', onPress: () => calls.push('first') }, secondary: { label: 'Browser', accessibilityLabel: "Open in Maglev's browser", onPress: () => calls.push('second') } });
      const buttons = []; const pairs = [];
      const walk = (node) => { if (!React.isValidElement(node)) return; if (node.type === 'Button') buttons.push(node); if (node.type === 'ButtonPair') pairs.push(node); React.Children.forEach(node.props.children, walk); };
      walk(tree); buttons.forEach((button) => button.props.onPress());
      check('error actions retain callbacks, order and spoken Browser name ' + (paired ? 'when paired' : 'by default'), buttons.map((b) => b.props.label).join('|') === 'First|Browser' && buttons[1].props.accessibilityLabel === "Open in Maglev's browser" && calls.join('|') === 'first|second' && (paired ? pairs.length === 1 && pairs[0].props.keepOrder : pairs.length === 0));
    }
  }
  check('queue footer scrolls within the viewport when its actions grow', /<ScrollView[^>]*style=\{\[styles\.bottomScroll, \{ maxHeight:/.test(queue) && /<View style=\{styles\.bottom\}>/.test(queue));
  const scrollStart = queue.indexOf('<ScrollView ref={footerScroll}');
  const scrollEnd = queue.indexOf('</ScrollView>', scrollStart) + '</ScrollView>'.length;
  if (scrollStart >= 0 && scrollEnd > scrollStart) {
    const js = ts.transpileModule('(' + queue.slice(scrollStart, scrollEnd) + ');', { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
    for (const height of [320, 480, 800]) {
      let scrolls = 0;
      const footer = require('node:vm').runInNewContext(js, {
        React, ScrollView: 'ScrollView', View: 'View', Text: 'Text', Button: 'Button', QueueActions: 'QueueActions',
        footerScroll: { current: { scrollToEnd: ({ animated }) => { if (!animated) scrolls++; } } }, footerPositioned: { current: false }, windowHeight: height,
        styles: { bottomScroll: {}, bottom: {}, error: {} }, undoIncomplete: false, reopen: null, canTryWithAccount: () => false, bulkRetryCount: () => 1, queue: { state: 'done' }, noRoom: false,
        retryable: 1, keepsWaiting: () => true, queuePaused: () => false, C: { tryAgainFailed: () => 'Try again' }, unreached: 0, workRowCopy: {}, busy: false, stopping: false,
        retry() {}, remove() {}, done() {},
      });
      footer.props.onContentSizeChange(); footer.props.onContentSizeChange();
      check('queue footer has bounded scrolling and initially shows its safe end at height ' + height, footer.props.style[1].maxHeight === height * 0.55 && scrolls === 1);
    }
  }
  check('a missing-site account error removes only the unusable sign-in action', /function visibleAccountButtons\(/.test(sign));
  const begin = sign.indexOf('function visibleAccountButtons(');
  const end = sign.indexOf('\n}', begin) + 2;
  if (begin >= 0 && end > begin) {
    const js = ts.transpileModule(sign.slice(begin, end) + '\nvisibleAccountButtons;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const select = require('node:vm').runInNewContext(js, { signInCopy: { openInBrowser: 'Browser' } });
    const buttons = [{ id: 'signIn' }, { id: 'tryWithAccount' }, { id: 'openBrowser' }];
    check('missing-site recovery preserves retry and Browser order', Array.from(select('SITE_MAY_NEED_LOGIN', '', buttons, 'https://example.invalid/post'), b => b.id).join('|') === 'tryWithAccount|openBrowser');
    check('a known site and other error states retain their actions', select('SITE_MAY_NEED_LOGIN', 'example.invalid', buttons, 'https://example.invalid/post').length === 3);
    check('a missing site on other account errors offers the existing Browser recovery', Array.from(select('SITE_NEEDS_LOGIN', '', buttons.slice(0, 2), 'https://example.invalid/post'), b => b.id).join('|') === 'openBrowser|tryWithAccount');
    check('a missing site with no page does not offer a nonfunctional action', Array.from(select('SITE_NEEDS_LOGIN', '', buttons.slice(0, 2), null), b => b.id).join('|') === 'tryWithAccount');
  }
  const nativeFlow = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
  check('native account actions treat a blank site as missing', /val site = errSite\?\.trim\(\)\?\.takeIf \{ it\.isNotEmpty\(\) \}/.test(nativeFlow));
  check('missing-site recovery presents retry and Browser as a pair', /missingSitePair/.test(sign) && /<ButtonPair keepOrder>/.test(sign));
};
