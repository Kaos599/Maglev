// Renders the real failed-read component and checks its actions and scroll container.
module.exports = async ({ read, check }) => {
  const ts = require('typescript');
  const React = require('react');
  const src = read('components/videoSites/VideoReadFailed.tsx');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  const calls = [];
  let answer = 'opened';
  let obstacle;
  const copy = { openElsewhere: 'Open in another app', noOtherApp: 'No other app', openElsewhereFailed: 'Could not open apps', tryAgain: 'Try again' };
  const stubs = {
    react: { ...React, useMemo: (fn) => fn(), useRef: (v) => ({ current: v }) },
    'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: (s) => s }, useWindowDimensions: () => ({ width: 320, height: 480, fontScale: 2 }) },
    'maglev-engine': { openLinkElsewhere: (url) => { calls.push(`link:${url}`); return answer; } },
    '../../context/ThemeContext': { useTheme: () => ({ colors: { border: 'border', bg: 'bg' } }) },
    '../../context/EngineContext': { useEngineActions: () => ({ showNotice: (v) => calls.push(`notice:${v.message}`) }) },
    '../../constants/theme': { spacing: { lg: 16, sm: 8 } },
    '../../constants/copy': { signInCopy: { openInBrowser: 'Browser' } },
    '../../constants/haptics': { haptic: (name) => calls.push(`haptic:${name}`) },
    '../../utils/downloadOptions': { OPTIONS_COPY: copy },
    '../../utils/signIn': { BROWSER_ACTION_ACCESSIBILITY_LABEL: "Open in Maglev's browser" },
    '../ui': { Button: 'Button', ButtonPair: 'ButtonPair', EmptyBlock: 'EmptyBlock' },
    '../ui/noticeObstacles': { useNoticeObstacle: (_ref, fn) => { obstacle = fn; }, noticeObstaclesChanged: () => calls.push('moved') },
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', js)((id) => stubs[id], module, module.exports);
  const tree = module.exports.VideoReadFailed({ title: 'Failed', body: 'Reason', url: 'https://example.invalid/post', onTryAgain: () => calls.push('retry'), onBrowser: () => calls.push('browser') });
  const all = [];
  const visit = (node, ancestors = []) => { if (!React.isValidElement(node)) return; all.push({ node, ancestors }); React.Children.forEach(node.props.children, (child) => visit(child, [...ancestors, node.type])); };
  visit(tree);
  const pair = all.find(({ node }) => node.type === 'ButtonPair');
  const buttons = all.filter(({ node }) => node.type === 'Button');
  const scrolling = all.find(({ node }) => node.type === 'ScrollView');
  check('failed-read actions use a pair and remain inside the scroll view', !!pair && pair.node.props.keepOrder && buttons.length === 3 &&
    buttons.every(({ ancestors }) => ancestors.includes('ScrollView')) && scrolling?.node.props.contentContainerStyle.flexGrow === 1);
  if (buttons.length === 3) {
    const byLabel = Object.fromEntries(buttons.map(({ node }) => [node.props.label, node]));
    check('failed-read Browser has a descriptive spoken name', byLabel.Browser.props.accessibilityLabel === "Open in Maglev's browser");
    byLabel['Open in another app'].props.onPress();
    answer = 'noApp'; byLabel['Open in another app'].props.onPress();
    answer = 'failed'; byLabel['Open in another app'].props.onPress();
    byLabel.Browser.props.onPress(); byLabel['Try again'].props.onPress();
    check('failed-read actions retain destinations and recoverable error notices', calls.join('|') ===
      'link:https://example.invalid/post|haptic:tap|link:https://example.invalid/post|haptic:fail|notice:No other app|link:https://example.invalid/post|haptic:fail|notice:Could not open apps|browser|retry', calls.join('|'));
  }
  if (pair) {
    const pairJs = ts.transpileModule(read('components/ui/ButtonPair.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
    for (const [name, scale, wrapped] of [['320 dp', 1, false], ['320 dp with 200% text', 2, true]]) {
      const pairModule = { exports: {} };
      const mocks = { react: { ...React, useState: (initial) => [initial === null ? (wrapped ? scale : null) : initial, () => {}], useRef: (v) => ({ current: v }) },
        'react-native': { View: 'View', StyleSheet: { create: (s) => s }, useWindowDimensions: () => ({ fontScale: scale, width: 320 }) }, '../../constants/theme': { spacing: { sm: 8 } } };
      new Function('require', 'module', 'exports', pairJs)((id) => mocks[id], pairModule, pairModule.exports);
      const halves = React.Children.toArray(pairModule.exports.ButtonPair(pair.node.props).props.children);
      const labels = halves.map((half) => half.props.children.props.label);
      const bases = halves.map((half) => Object.assign({}, ...half.props.style).flexBasis);
      check('failed-read pair preserves order at ' + name, labels.join('|') === 'Browser|Try again' && bases.every((b) => b === (wrapped ? '100%' : 132)));
    }
  }
  check('offscreen failed-read actions do not obstruct notices', !!obstacle && obstacle(500, 60) === null && obstacle(450, 60)?.bottom === 480 && !!scrolling?.node.props.onScroll);
};
