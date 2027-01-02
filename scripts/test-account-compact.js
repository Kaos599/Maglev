// Focused coverage for the May need your account presentation. Called by test-quick-share.
module.exports = async ({ read, check, android }) => {
  const source = read('components/videoSites/SignInBlock.tsx');
  const begin = source.indexOf('function compactAccountButtons(');
  const end = source.indexOf('\n/**\n * The next-time question', begin);
  check('account block has a compact presentation helper', begin >= 0 && end > begin);
  check('retry is a separate guarded accessible text action', /function RetryAccountAction\(/.test(source) && /accessibilityRole="button"/.test(source) && /tooSoon\(/.test(source));
  if (begin >= 0 && end > begin) {
    const ts = require('typescript');
    const React = require('react');
    const js = ts.transpileModule(source.slice(begin, end) + '\n({ compactAccountButtons, CompactAccountActions, RetryAccountAction });', {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText;
    const copy = { signIn: 'Sign in', signInTo: (site) => `Sign in to ${site}`, anotherAccount: 'Sign in with another account', openInBrowser: 'Browser', tryWithAccount: 'Try again with my account' };
    let now = 1000;
    let reader = false;
    const { compactAccountButtons, CompactAccountActions, RetryAccountAction } = require('node:vm').runInNewContext(js, {
      React, Button: 'Button', ButtonPair: 'ButtonPair', PressableScale: 'PressableScale', Text: 'Text', signInCopy: copy,
      BROWSER_ACTION_ACCESSIBILITY_LABEL: "Open in Maglev's browser",
      useTheme: () => ({ colors: {} }), useMemo: (fn) => fn(), makeStyles: () => ({ retryAction: { minHeight: 44 }, retryText: {} }),
      useRef: (value) => ({ current: value }), useLayoutEffect: (fn) => fn(), useScreenReader: () => reader,
      performance: { now: () => now }, tooSoon: (shown, down) => down - shown < 500,
      fromTouch: (event) => !!event?.nativeEvent && 'touches' in event.nativeEvent,
    });
    const buttons = [{ id: 'signIn' }, { id: 'tryWithAccount' }, { id: 'openBrowser' }];
    const chosen = compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', 'example.invalid', buttons);
    check('compact layout is limited to a usable may-need-account action set', !!chosen &&
      !compactAccountButtons('SITE_NEEDS_LOGIN', 'https://example.invalid/post', 'example.invalid', buttons) &&
      !compactAccountButtons('SITE_MAY_NEED_LOGIN', '', 'example.invalid', buttons) &&
      !compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', '', buttons) &&
      !compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', 'example.invalid', buttons.filter((b) => b.id !== 'signIn')));
    const { signInBlock } = await import('../utils/signIn.ts');
    for (const [name, status, wantsCompact] of [
      ['new account', { known: false, browser: { available: true }, file: { covers: false } }, true],
      ['known account', { known: true, browser: { available: true }, file: { covers: true } }, true],
      ['browser cannot share sign-in', { known: false, browser: { available: false }, file: { covers: false } }, true],
      ['cookies file available without browser', { known: false, browser: { available: false }, file: { covers: true } }, true],
      ['unreadable cookies file without browser', { known: false, browser: { available: false }, file: { covers: true, unreadable: true } }, true],
    ]) {
      const block = signInBlock({ code: 'SITE_MAY_NEED_LOGIN', details: { site: 'example.invalid' }, post: true, status });
      check('compact account respects the real status model: ' + name, !!compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', 'example.invalid', block.buttons) === wantsCompact);
      const fallback = compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', 'example.invalid', block.buttons);
      if (status.file.unreadable) check('an unreadable account file never offers retry', !block.buttons.some((button) => button.id === 'tryWithAccount'));
      if (!status.browser.available && fallback) {
        const calls = [];
        const tree = CompactAccountActions({ buttons: fallback, site: 'example.invalid', press: (id) => calls.push(id) });
        const nodes = [];
        const visit = (node) => { if (!React.isValidElement(node)) return; if (node.type === RetryAccountAction) return visit(RetryAccountAction(node.props)); nodes.push(node); React.Children.forEach(node.props.children, visit); };
        visit(tree);
        nodes.filter((node) => node.type === 'Button' || node.type === 'PressableScale').forEach((node) => node.props.onPress());
        const expected = ['otherWays', 'openBrowser', ...(fallback.retry ? ['tryWithAccount'] : [])];
        const caption = fallback.signIn.caption;
        check('account fallback retains actions and explanation: ' + name, calls.join('|') === expected.join('|') && (!caption || nodes.some((node) => node.type === 'Text' && node.props.children === caption)));
      }
    }
    const known = compactAccountButtons('SITE_MAY_NEED_LOGIN', 'https://example.invalid/post', 'example.invalid', [{ id: 'tryWithAccount' }, { id: 'anotherAccount' }, { id: 'openBrowser' }]);
    check('an already signed-in user retains the existing another-account action', known?.signIn.id === 'anotherAccount');
    if (known) {
      const knownTree = CompactAccountActions({ buttons: known, site: 'example.invalid', press() {} });
      const primary = React.Children.toArray(React.Children.toArray(knownTree.props.children)[0].props.children)[0];
      check('the sign-in action names another account to a screen reader', primary.props.accessibilityLabel === 'Sign in with another account');
    }
    if (chosen) {
      const calls = [];
      const tree = CompactAccountActions({ buttons: chosen, site: 'example.invalid', press: (id) => calls.push(id) });
      const items = [];
      const visit = (node) => { if (!React.isValidElement(node)) return; if (node.type === RetryAccountAction) return visit(RetryAccountAction(node.props)); if (node.type === 'Button' || node.type === 'PressableScale') items.push(node); React.Children.forEach(node.props.children, visit); };
      visit(tree);
      items.forEach((item) => item.props.onPress());
      check('compact account buttons keep their actions and accessible labels', items.map((b) => b.props.label ?? b.props.accessibilityLabel).join('|') === 'Sign in|Browser|Try again with my account' &&
        calls.join('|') === 'signIn|openBrowser|tryWithAccount' && items.slice(0, 2).every((b) => b.props.guardKey) && items[2].props.accessibilityRole === 'button' &&
        items[0].props.accessibilityLabel === 'Sign in to example.invalid' && items[1].props.accessibilityLabel === "Open in Maglev's browser" && items[1].props.icon === 'browser');
      const pairJs = ts.transpileModule(read('components/ui/ButtonPair.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
      for (const [name, scale, wrapped] of [['normal width', 1, false], ['large text', 2, true]]) {
        const module = { exports: {} };
        const mocks = {
          react: { ...React, useState: (initial) => [initial === null ? (wrapped ? scale : null) : initial, () => {}], useRef: (initial) => ({ current: initial }) },
          'react-native': { View: 'View', StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ fontScale: scale, width: 320 }) },
          '../../constants/theme': { spacing: { sm: 8 } },
        };
        new Function('require', 'module', 'exports', pairJs)((id) => mocks[id], module, module.exports);
        const children = React.Children.toArray(tree.props.children);
        const halves = React.Children.toArray(module.exports.ButtonPair(children[0].props).props.children);
        const labels = halves.map((half) => half.props.children.props.label);
        const bases = halves.map((half) => Object.assign({}, ...half.props.style).flexBasis);
        check('compact account keeps visual and reading order at ' + name, labels.join('|') === 'Browser|Sign in' && children[1].type === RetryAccountAction && bases.every((basis) => basis === (wrapped ? '100%' : 132)));
      }
      let retryCount = 0;
      const retryAction = RetryAccountAction({ onPress: () => retryCount++ });
      retryAction.props.onPressIn();
      retryAction.props.onPress({ nativeEvent: { touches: [] } });
      const earlyBlocked = retryCount === 0;
      retryAction.props.onPress();
      const keyboardWorks = retryCount === 1;
      now += 600;
      retryAction.props.onPressIn();
      retryAction.props.onPress({ nativeEvent: { touches: [] } });
      check('retry text action guards an early touch without blocking a keyboard click', earlyBlocked && keyboardWorks && retryCount === 2 && retryAction.props.style.minHeight >= 44);
      reader = true;
      const readerAction = RetryAccountAction({ onPress: () => retryCount++ });
      readerAction.props.onPress();
      check('retry text action remains available to a screen reader', readerAction.props.onPressIn === undefined && retryCount === 3);
      reader = false;
      const pressStart = source.indexOf('  const press = (id: SignInButtonId) => {');
      const pressEnd = source.indexOf('\n  const tint =', pressStart);
      const pressJs = ts.transpileModule(source.slice(pressStart, pressEnd) + '\npress;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
      for (const [privateFirst, privateLink] of [[false, false], [true, false], [false, true]]) {
        const actual = [], opened = { private: privateLink };
        const press = require('node:vm').runInNewContext(pressJs, {
          getBrowserPrefs: () => ({ privateBrowsing: opened.private }),
          haptic() {}, model: { askPrivateFirst: privateFirst }, site: 'example.invalid', router: {}, pageUrl: 'https://example.invalid/post', rereadsOnReturn: true, privateLink: opened.private,
          setPrivateAsk: () => actual.push('private'), openSignInTab: (_router, _site, ...pages) => { actual.push('signIn'); opened.pages = pages; }, openBrowser: () => actual.push('browser'),
          onTryWithAccount: () => actual.push('tryWithAccount'), onRetry() {}, onClose() {}, OTHER_WAYS_ROUTE: '', PRIVACY_ROUTE: '',
        });
        const actualTree = CompactAccountActions({ buttons: chosen, site: 'example.invalid', press });
        const actualItems = []; const walk = (node) => { if (!React.isValidElement(node)) return; if (node.type === RetryAccountAction) return walk(RetryAccountAction(node.props)); if (node.type === 'Button' || node.type === 'PressableScale') actualItems.push(node); React.Children.forEach(node.props.children, walk); }; walk(actualTree);
        actualItems.forEach((b) => b.props.onPress());
        check('compact actions keep existing destinations' + (privateFirst ? ' and the private prompt' : ''), actual.join('|') === (privateFirst ? 'private|browser|tryWithAccount' : 'signIn|browser|tryWithAccount'), actual);
        if (privateLink) {
          opened.private = false;
          press('openBrowser');
          check('a private link cannot open after leaving private browsing', actual.filter(id => id === 'browser').length === 1);
        }
        if (!privateFirst) check('the sign-in tab gets the link' + (privateLink ? ' never from private browsing, since that tab is not private' : ', also to read again on return'),
          opened.pages.join('|') === (privateLink ? '|' : 'https://example.invalid/post|https://example.invalid/post'), opened.pages);
      }
    }
  }
  check('a private link looks up no account status, and opens its page only while tabs are private', /useSignInStatus\(privateLink \? null : details\?\.site\)/.test(source) &&
    /b\.id !== 'openBrowser' \|\| !privateLink \|\| privateBrowsing/.test(source));
  check('every screen tells the account block that the link is private', ['add-download', 'download-options', 'choose-videos'].every((name) => /<SignInErrorBlock[\s\S]{0,120}privateLink=\{private(?:Page|Open)\}/.test(read(`app/${name}.tsx`))));
  const { signInCopy } = await import('../constants/copy.ts');
  check('the account screen shows and reads the approved short message', signInCopy.mayNeedAccountBody === 'This post may need a sign-in, or it may have been removed.' &&
    /code === 'SITE_MAY_NEED_LOGIN' \? signInCopy\.mayNeedAccountBody : model\.body/.test(source) && /accessibilityLabel=\{displayA11y\}/.test(source));
  const card = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareCard.kt');
  const flow = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt');
  const text = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareText.kt');
  check('native account fallback pairs the browser with its available main action', /if \(v\.showAccountClose\) \{[\s\S]{0,120}accountErrorButtons\(v\)/.test(card));
  check('all may-need-account fallbacks use one header close', /showAccountClose = code == VideoSites\.MAY_NEED_LOGIN/.test(flow) &&
    /setCompactHeader\(v\.showAccountClose\)/.test(card) && /!closeInHeader && main\.action != CardAction\.CLOSE/.test(card));
  check('compact native card has a labelled guarded close and preserves the three actions', /compactAccount/.test(card) && /contentDescription = QuickShareText\.CLOSE/.test(card) &&
    /changedAt\(-1, CardAction\.CLOSE\)/.test(card) && /CardAction\.OPEN_BROWSER/.test(card) && /CardAction\.SIGN_IN/.test(card) && /CardAction\.TRY_ACCOUNT/.test(card));
  check('only the eligible may-need-account card uses the approved copy', /compactAccountActions\(/.test(flow) &&
    flow.includes('val compactBody = QuickShareText.MAY_NEED_ACCOUNT_BODY') &&
    text.includes('val MAY_NEED_ACCOUNT_BODY get() = text(R.string.maglev_quick_may_need_account_body)') &&
    android.maglev_quick_may_need_account_body === signInCopy.mayNeedAccountBody);
  check('native account fallbacks keep specific private warnings and use approved account copy otherwise',
    /code == VideoSites\.MAY_NEED_LOGIN && block\?\.privateBrowsing != true/.test(flow) &&
    /privateBrowsing = true/.test(flow) && /if \(mayNeedBody\) Notice/.test(flow));
};
