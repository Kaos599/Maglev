#!/usr/bin/env node
// Legacy star preferences, voluntary support and reminders.
// Needs Node 22.18+ (runs the TypeScript source directly).
process.removeAllListeners('warning');

const Module = require('module');
const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

(async () => {
  Module.registerHooks({
    resolve(spec, ctx, next) {
      if (spec === 'expo-sqlite/kv-store') return { url: `stub:${spec}`, shortCircuit: true, format: 'commonjs' };
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.startsWith('stub:')) {
        return { format: 'commonjs', shortCircuit: true, source: 'module.exports = { default: { getItemSync: () => null, setItemSync() {} } };' };
      }
      return next(url, ctx);
    },
  });
  const s = await import('../utils/star.ts');
  const prefs = await import('../utils/prefs/star.ts');
  const { commonCopy } = await import('../constants/commonCopy.ts');
  const { settingsACopy } = await import('../constants/settingsACopy.ts');
  const notifications = settingsACopy.notifications;

  const old = { ...s.defaultStarState(), firstSeenAt: 1234, completedCount: 3, lastDismissedAt: 4567, dismissCount: 1 };
  check('voluntary star preserves the legacy answers', JSON.stringify(s.afterStarred(old)) === JSON.stringify({...old, starred: true}) && !old.starred);
  check('legacy preferences round trip', JSON.stringify(prefs.normalizeStarState(old)) === JSON.stringify(old));

  console.log('[prefs]');
  check('junk reads as defaults', JSON.stringify(prefs.normalizeStarState('x')) === JSON.stringify(s.defaultStarState()));
  check('negative and odd values are dropped', prefs.normalizeStarState({ completedCount: -2, firstSeenAt: 'a', starred: 1 }).completedCount === 0);
  prefs.updateStarState(s.afterStarred);
  check('updateStarState saves the voluntary star', prefs.getStarState().starred);

  console.log('[wiring]');
  const about = read('app/settings/about.tsx');
  const ticket = read('components/settings/StarTicket.tsx');
  check('About keeps its star ticket, and starring from it records the choice', /<AboutCarousel /.test(about) && /<StarTicket\b/.test(read('components/settings/AboutCarousel.tsx')) && /afterStarred/.test(ticket) && /openURL\(REPO_URL\)/.test(ticket));
  check('the obsolete scheduler is retired', !/shouldAskForStar|STAR_DELAY_MS/.test(read('utils/star.ts')));
  const layout = read('app/_layout.tsx');
  check('no automatic star card or completion listener', !/StarPrompt/.test(layout) && /<NewsSync \/>/.test(layout));
  check('voluntary star suppresses support', ticket.includes("noteNewsUse('support')"));
  check('community and sponsor taps suppress their requests', about.includes("noteNewsUse('community')") && read('components/settings/SupportSheet.tsx').includes("noteNewsUse('support')"));
  check('reading the installed notes suppresses that version', read('app/settings/whats-new.tsx').includes("noteNewsUse('notes')"));
  check('only a successful Watch counts', /if \(r.ok\) \{[^}]*noteNewsUse\('watches'\)/.test(read('utils/watch/store.ts')));
  check('only ordinary web pages count', /!getBrowserPrefs\(\).privateBrowsing[^\n]*noteNewsUse\('browser'\)/.test(read('app/browser.tsx')));
  for (const page of ['add-download', 'download-options', 'choose-videos']) {
    check(page + ' records video submission', read('app/' + page + '.tsx').includes("noteNewsUse('video')"));
  }
  const picker = read('app/choose-videos.tsx');
  const markVideo = picker.indexOf("if (!privateOpen && privateUrl.current !== url) void maglevEngine.noteNewsUse('video')");
  check('private playlists never contribute a flag', picker.includes('privateUrl.current = url') &&
    markVideo > picker.indexOf('privateUrl.current = url') && picker.indexOf("noteNewsUse('video')") > markVideo);
  for (const screen of ['add-download', 'download-options']) {
    const links = read('app/' + screen + '.tsx').split('\n').filter(line => line.includes("pathname: '/choose-videos'"));
    const src = read('app/' + screen + '.tsx');
    const privateSource = screen === 'add-download'
      ? src.includes('const privatePage = privateOpen || detectedPrivate;') &&
        src.includes('const heldPrivate = privateOpen ||') &&
        src.includes('const privateLink = heldPrivate || held === true;') &&
        src.includes('setDetectedPrivate(privateLink);')
      : src.includes("privateOpen={params.private === '1'}");
    check(screen + ' propagates private mode to playlists', privateSource && links.length && links.every(line => {
      const flag = screen === 'download-options' ? 'privateOpen' : line.includes('url: input,') ? 'privateLink' : 'privatePage';
      return line.includes("...(" + flag + " ? { private: '1' } : {})");
    }));
  }
  const screen = read('app/settings/notifications.tsx');
  check('reminders use a searchable row with a single full-size switch', /<ListRow\s+title=\{settingsACopy\.notifications\.reminders\}/.test(screen) && notifications.reminders === 'Reminders' && /accessibilityRole="switch"/.test(screen) && /importantForAccessibility="no-hide-descendants"/.test(screen) && /pointerEvents="none"/.test(screen));
  check('blocked channel has a separate action', /<Button label=\{settingsACopy\.notifications\.openReminderSettings\}[^>]*=>\s*\{\s*void maglevEngine\.openNotificationSettings\('news'\)/.test(screen) && notifications.openReminderSettings === 'Open reminder settings');
  check('setup keeps the reminder switch separate from permission', read('app/onboarding.tsx').includes("step === 'news'") && read('app/onboarding.tsx').includes('setNewsEnabled(enabled)') && read('app/onboarding.tsx').includes('saveReminders(remind)') && read('app/onboarding.tsx').includes('[remind, setRemind] = useState(true)') && read('app/onboarding.tsx').includes('maglevEngine.newsState()'));
  for (const file of ['MaglevEngine.types', 'MaglevNativeBridge', 'MaglevMockEngine']) {
    const api = read('modules/maglev-engine/src/' + file + '.ts');
    check(file + ' supports reminder contract', ['newsState', 'setNewsEnabled', 'newsReady', 'noteNewsUse'].every(method => api.includes(method + '(')));
  }
  // The star ticket and the shared copy never ask for money. About has its own Support sheet, on purpose.
  check('no payment links in the app copy', !/buymeacoffee|ko-fi|paypal|patreon|sponsor/i.test(read('constants/copy.ts') + ticket));
  // The money links live in aboutCopy (and the About screen and support sheet that import it), never in the star ticket or shared copy.
  const moneyLink = /github\.com\/sponsors|upi:\/\/|superyes/i;
  check('the support links appear only in aboutCopy and what imports it', moneyLink.test(read('constants/aboutCopy.ts')) && !moneyLink.test(read('constants/copy.ts') + ticket));
  check('sheets report to the overlay tracker', /useOverlayTracking/.test(read('components/ui/Sheet.tsx')) && /<Sheet\b/.test(read('components/browser/FloatingSheet.tsx')));

  console.log('[copy]');
  const copy = await import('../constants/copy.ts');
  const c = copy.remindersCopy;
  check('setup copy', c?.title === 'Want occasional reminders?' && c.choose === 'Occasional reminders');
  // Render setup with the actual saved reminder state, including an interrupted setup.
  const ts = require('typescript');
  const js = ts.transpileModule(read('app/onboarding.tsx') + '\nexport { STEPS };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  async function setup(initial, label = commonCopy.onboarding.finishSetup, choose) {
    const buttons = new Map(), state = [], writes = [], effects = [];
    let toggle, at = 0, finished = false, first = true;
    const react = {
      createElement: (_, props) => {
        if (props?.label) buttons.set(props.label, props);
        if (props?.onValueChange) toggle = props;
      },
      useCallback: fn => fn, useEffect: fn => { if (first) effects.push(fn); }, useMemo: () => ({}), useRef: current => ({ current }),
      useState: initial => {
        const i = at++;
        if (!(i in state)) state[i] = initial === 0 && label !== commonCopy.onboarding.skipSetup ? exports.STEPS.indexOf('news') : initial;
        return [state[i], next => { state[i] = next; }];
      },
    };
    const deps = {
      react: { ...react, default: react }, 'react-native': { Platform: { OS: 'android', Version: 36 } },
      'maglev-engine': { maglevEngine: {
        newsState: async () => { if (initial.error) throw Error("unavailable"); return initial; },
        setNewsEnabled: async enabled => { writes.push(enabled); if (initial.writeError) throw Error("save failed"); return { enabled: enabled && !initial.locked, locked: initial.locked }; },
      } },
      '../context/SettingsContext': { useSettings: () => ({ settings: {}, updateSettings: () => { finished = true; } }) },
      '../context/EngineContext': { useEngineState: () => ({}), useEngineActions: () => ({}) },
      '../context/ThemeContext': { useTheme: () => ({}) }, '../constants/copy': copy,
      '../constants/commonCopy.ts': { commonCopy },
      '../constants/haptics': { haptic() {} }, 'expo-constants': { default: {} },
    };
    const exports = {};
    require('vm').runInNewContext(js, { exports, setTimeout, clearTimeout, require: key => deps[key] ?? {} });
    const render = () => { at = 0; exports.default(); };
    render();
    const loadingDisabled = buttons.get(label).disabled;
    effects.filter(fn => String(fn).includes('newsState')).forEach(fn => fn()); first = false;
    await new Promise(done => setImmediate(done));
    render();
    const checked = toggle?.value, disabled = toggle?.disabled;
    if (choose !== undefined) { toggle.onValueChange(choose); render(); }
    await buttons.get(label).onPress();
    render();
    return { checked, disabled, loadingDisabled, finished, writes, buttons };
  }
  const fresh = await setup({enabled:true, locked:false});
  check('new setup loads and saves the default on', fresh.loadingDisabled && fresh.checked && fresh.finished && fresh.writes.join() === 'true');
  const off = await setup({enabled:false, locked:false});
  check('interrupted setup preserves an explicit opt-out', !off.checked && off.finished && off.writes.join() === 'false');
  const lock = await setup({enabled:false, locked:true});
  check('permanent lock stays off and disabled', !lock.checked && lock.disabled && lock.finished && lock.writes.length === 0);
  const changed = await setup({enabled:true, locked:false}, commonCopy.onboarding.finishSetup, false);
  check('onboarding can opt out', changed.finished && changed.writes.join() === 'false');
  const failedOptOut = await setup({ enabled: true, writeError: true }, commonCopy.onboarding.finishSetup, false);
  check('a failed opt-out offers retry and an explicit way out', !failedOptOut.finished &&
    failedOptOut.buttons.has('Retry') && failedOptOut.buttons.has('Continue without saving'));
  const unavailable = await setup({error:true});
  check('an unavailable store lets setup finish without changing the choice', unavailable.finished && unavailable.disabled && unavailable.writes.length === 0);
  const skipped = await setup({enabled:false, locked:false}, commonCopy.onboarding.skipSetup);
  check('skipping setup does not overwrite a saved choice', skipped.finished && skipped.writes.length === 0);
  const { newsHistory, reminderRow } = await import('../utils/news.ts');
  const sample = (star, watches = null, browser = false, video = false) =>
    newsHistory(star, watches, browser, video);
  for (const star of [{starred:true}, {never:true}, {dismissCount:1}, {lastDismissedAt:0}]) {
    const h = sample(JSON.stringify(star));
    check('legacy answer only suppresses support ' + JSON.stringify(star), h.knownHistory && JSON.stringify(h.used) === '["support"]');
  }
  check('empty records establish unused history', sample(null).knownHistory && sample(null).used.length === 0);
  check('prior completions do not suppress', !sample('{"completedCount":3}').used.length);
  check('private values never leave the phone store', JSON.stringify(sample(null, '[{"query":"secret"}]', true, true).used.sort()) === '["browser","video","watches"]');
  for (const h of [sample('{'), sample('null'), sample('{"never":"true"}'), sample('{"dismissCount":"0"}'), sample(null,'{}'), sample(null,null,null), sample(null,null,false,null)]) {
    check('unreadable history fails closed', !h.knownHistory);
  }
  const state = {enabled:true, locked:false, channelBlocked:true};
  check('blocked preserves consent', reminderRow(state).checked && !reminderRow(state).disabled);
  const locked = reminderRow({...state,locked:true});
  check('permanent lock wins', !locked.checked && locked.disabled && locked.body.includes('twice'));
  check('missing state is unavailable', reminderRow(null).disabled && !reminderRow(null).checked);
  check('ordinary off is reversible', !reminderRow({...state,enabled:false}).disabled);
  check('on and off use the same short settings description', reminderRow({...state, channelBlocked:false}).body === reminderRow({...state, enabled:false, channelBlocked:false}).body && reminderRow({...state, channelBlocked:false}).body === c.settingsBody && c.settingsBody.length < 90);
  check('the onboarding reminder description is unchanged', c.body === 'Tips, updates and ways to support Maglev. At most once every 14 days. Download alerts stay the same.' && c.stop === 'Choose “Not now” twice in a row to stop reminders for good.');

  // Render the real settings component with the native calls controlled by this test.
  const React = require('react');
  const start = screen.indexOf('function Reminders()');
  const finish = screen.indexOf('\nexport default function NotificationSettings()', start);
  const component = ts.transpileModule(screen.slice(start, finish) + '\nReminders;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  function reminderScreen(initial) {
    const values = []; let index = 0; let focus; let listener;
    let current = initial; let readFails = false; let writeFails = false; let refuseWrite = false; let settingsFail = false; let opened = []; let writes = [];
    const useFocusRing = ({ disabled, offset }) => {
      const slot = index++;
      return {
        focusStyle: values[slot] && !disabled ? { outlineOffset: offset } : undefined,
        onFocus: () => { values[slot] = !disabled; },
        onBlur: () => { values[slot] = false; },
      };
    };
    const renderComponent = require('vm').runInNewContext(component, {
      React, Pressable: 'Pressable', Card: 'Card', ListRow: 'ListRow', Toggle: 'Toggle', Button: 'Button', View: 'View', Text: 'Text',
      useTheme: () => ({ colors: { danger: 'danger' } }), spacing: { lg: 16, md: 12 }, type: { body: {} }, remindersCopy: c, reminderRow, settingsACopy,
      useState: (value) => { const i = index++; if (!(i in values)) values[i] = value; return [values[i], (next) => { values[i] = next; }]; },
      useRef: (value) => { const i = index++; if (!(i in values)) values[i] = { current: value }; return values[i]; },
      useFocusRing, useCallback: (fn) => fn, useFocusEffect: (fn) => { focus = fn; },
      AppState: { addEventListener: (_, fn) => { listener = fn; return { remove() {} }; } }, Platform: { Version: 36 },
      maglevEngine: {
        newsState: async () => { if (readFails) throw Error('read'); return current; },
        setNewsEnabled: async (enabled) => { writes.push(enabled); if (writeFails) throw Error('write'); if (!refuseWrite) current = { ...current, enabled }; return current; },
        openNotificationSettings: async (channel) => { opened.push(channel); if (settingsFail) throw Error('settings'); },
      },
    });
    const render = () => { index = 0; return renderComponent(); };
    const collect = (tree, kind) => { const out = []; const visit = (node) => { if (!React.isValidElement(node)) return; if (node.type === kind) out.push(node); if (node.type === 'ListRow' && node.props.accessory) visit(node.props.accessory); React.Children.forEach(node.props.children, visit); }; visit(tree); return out; };
    const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
    return { render, collect, flush, focus: () => focus(), resume: () => listener('active'), setReadFails: (v) => { readFails = v; }, setWriteFails: (v) => { writeFails = v; }, setRefuseWrite: (v) => { refuseWrite = v; }, setSettingsFail: (v) => { settingsFail = v; }, opened: () => opened, writes: () => writes };
  }
  const live = reminderScreen({ enabled: false, locked: false, channelBlocked: false });
  live.render(); live.focus(); await live.flush();
  let view = live.render();
  let rowView = live.collect(view, 'ListRow')[0]; let switches = live.collect(view, 'Toggle');
  check('settings row shows the standard title, description and one accessible off switch', rowView.props.title === 'Reminders' && rowView.props.subtitle === c.settingsBody && switches.length === 1 && !switches[0].props.value && switches[0].props.accessibilityLabel.includes(c.settingsBody));
  const toggleSource = read('components/ui/Toggle.tsx');
  const toggleComponent = ts.transpileModule(toggleSource.slice(toggleSource.indexOf('const W ='), toggleSource.indexOf('const makeStyles =')).replace('export function', 'function') + '\nToggle;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const drawToggle = require('vm').runInNewContext(toggleComponent, {
    React, Pressable: 'Pressable', View: 'View',
    Animated: { View: 'Knob', Value: class { interpolate() {} } },
    useTheme: () => ({ colors: {} }), useMemo: () => ({}), useReduceMotion: () => false,
    useRef: (value) => ({ current: value }), useFocusRing: () => ({}),
    useDebugSwitch: () => {}, useEffect: () => {},
  });
  const visual = drawToggle(switches[0].props);
  check('the Reminder accessory has no competing switch role or press handler', visual.type === 'View' && !visual.props.accessibilityRole && !visual.props.onPress);
  const ordinary = drawToggle({ ...switches[0].props, decorative: false });
  check('standalone toggles still expose their own switch and handler', ordinary.type === 'Pressable' && ordinary.props.accessibilityRole === 'switch' && typeof ordinary.props.onPress === 'function');
  const target = live.collect(view, 'Pressable')[0];
  check('the whole row toggles and announces the current state', target?.props.accessibilityRole === 'switch' && [target.props.style].flat()[0].minHeight >= 48 && target.props.accessibilityState.checked === false && target.props.accessibilityLabel.includes(c.settingsBody));
  const hasInsetFocus = () => [live.collect(live.render(), 'Pressable')[0].props.style].flat().some((style) => style?.outlineOffset === -2);
  target.props.onFocus?.();
  check('the Reminder row can receive keyboard focus and shows the inset outline', target.props.focusable === true && hasInsetFocus());
  target.props.onBlur?.();
  check('blurring the Reminder row removes the outline', typeof target.props.onBlur === 'function' && !hasInsetFocus());
  live.collect(live.render(), 'Pressable')[0].props.onFocus();
  const pending = live.collect(live.render(), 'Pressable')[0].props.onPress();
  const saving = live.collect(live.render(), 'Pressable')[0];
  check('saving keeps the Reminder switch focusable and its focus outline visible',
    saving.props.focusable === true && !saving.props.disabled && saving.props.accessibilityState.busy && hasInsetFocus());
  await saving.props.onPress();
  check('another activation during the save does not write twice', live.writes().join() === 'true');
  await pending;
  check('completing the save keeps the Reminder focus outline visible', hasInsetFocus());
  view = live.render(); rowView = live.collect(view, 'ListRow')[0]; switches = live.collect(view, 'Toggle');
  check('turning reminders on saves consent and keeps the same description', live.writes().join() === 'true' && switches[0].props.value && rowView.props.subtitle === c.settingsBody);
  await live.collect(view, 'Pressable')[0].props.onPress();
  check('turning reminders off saves the explicit choice', live.writes().join() === 'true,false' && !live.collect(live.render(), 'Toggle')[0].props.value);
  live.setWriteFails(true); await live.collect(live.render(), 'Pressable')[0].props.onPress();
  view = live.render();
  check('a failed change shows an error and retry', live.collect(view, 'Text').some((n) => n.props.children === c.failed) && live.collect(view, 'Button').some((n) => n.props.label === 'Retry'));
  live.setWriteFails(false); await live.collect(view, 'Button').find((n) => n.props.label === 'Retry').props.onPress();
  check('retry restores the saved setting', !live.collect(live.render(), 'Toggle')[0].props.value);
  live.setRefuseWrite(true); await live.collect(live.render(), 'Pressable')[0].props.onPress();
  check('an unchanged native choice is reported instead of pretending opt-in succeeded', live.collect(live.render(), 'Text').some((n) => n.props.children === c.failed) && !live.collect(live.render(), 'Toggle')[0].props.value);
  const lockedView = reminderScreen({ enabled: true, locked: true, channelBlocked: false });
  lockedView.render(); lockedView.focus(); await lockedView.flush(); view = lockedView.render();
  switches = lockedView.collect(view, 'Toggle');
  check('a twice-refused reminder remains off and disabled', switches.length === 1 && !switches[0].props.value && switches[0].props.disabled && lockedView.collect(view, 'ListRow')[0].props.subtitle === c.locked);
  const lockedTarget = lockedView.collect(view, 'Pressable')[0].props;
  check('the locked row exposes its disabled status and reason without keyboard focus',
    lockedTarget.focusable === false && lockedTarget.accessibilityRole === 'switch'
    && lockedTarget.accessibilityState.disabled && !lockedTarget.accessibilityState.checked
    && lockedTarget.accessibilityLabel.includes(c.locked));
  const blockedView = reminderScreen({ enabled: true, locked: false, channelBlocked: true });
  blockedView.render(); blockedView.focus(); await blockedView.flush(); view = blockedView.render();
  check('blocked reminders retain consent and offer Android settings', blockedView.collect(view, 'Toggle')[0].props.value && blockedView.collect(view, 'ListRow')[0].props.subtitle.includes(c.blocked) && blockedView.collect(view, 'Button').some((n) => n.props.label === 'Open reminder settings'));
  blockedView.setSettingsFail(true); blockedView.collect(view, 'Button').find((n) => n.props.label === 'Open reminder settings').props.onPress(); await blockedView.flush();
  check('a failed Android settings action reports an error and keeps consent', blockedView.opened().join() === 'news' && blockedView.collect(blockedView.render(), 'Text').some((n) => n.props.children === 'Couldn’t open Android settings. Try again.') && blockedView.collect(blockedView.render(), 'Toggle')[0].props.value);
  const failedView = reminderScreen({ enabled: false, locked: false, channelBlocked: false });
  failedView.setReadFails(true); failedView.render(); failedView.focus(); await failedView.flush(); view = failedView.render();
  check('unavailable state offers Retry without a misleading toggle', !failedView.collect(view, 'Toggle').length && failedView.collect(view, 'Button').some((n) => n.props.label === 'Retry'));
  failedView.setReadFails(false); await failedView.collect(view, 'Button')[0].props.onPress();
  check('retry after unavailable restores the switch', failedView.collect(failedView.render(), 'Toggle').length === 1);
  const listRow = read('components/ui/ListRow.tsx');
  check('the standard row supplies its search anchor and Toggle supplies one switch role', /<FocusAnchor anchorKey=\{rowKey\(props.title\)\}/.test(listRow) && /accessibilityRole="switch"/.test(toggleSource) && /accessible=\{!accessory\}/.test(listRow));


  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
