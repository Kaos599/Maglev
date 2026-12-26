#!/usr/bin/env node
// Legacy star preferences, voluntary support and opt-in reminders.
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
  check('private playlists never contribute a flag', read('app/choose-videos.tsx').includes("if (!privateOpen) void maglevEngine.noteNewsUse('video')"));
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
  check('one switch with a searchable anchor', screen.includes('accessibilityRole="switch"') && screen.includes("rowKey('Reminders')"));
  check('blocked channel has a separate action', screen.includes("openNotificationSettings('news')") && screen.includes('Open reminder settings'));
  check('setup makes opt-in separate from permission', read('app/onboarding.tsx').includes("step === 'news'") && read('app/onboarding.tsx').includes('setNewsEnabled(enabled)') && read('app/onboarding.tsx').includes('saveReminders(remind)') && read('app/onboarding.tsx').includes('[remind, setRemind] = useState(false)'));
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
  // Render the actual Android setup actions with an interrupted native opt-in.
  const ts = require('typescript');
  const js = ts.transpileModule(read('app/onboarding.tsx') + '\nexport { STEPS };', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  let toggle;
  async function press(label, write, setTimeout = () => 0, switchOn = false) {
    const buttons = new Map();
    let finished = false;
    const state = [];
    let at = 0;
    const react = {
      createElement: (_, props) => {
        if (props?.label) buttons.set(props.label, props.onPress);
        if (props?.onValueChange) toggle = props;
      },
      useCallback: fn => fn, useEffect() {}, useMemo: () => ({}), useRef: current => ({ current }),
      useState: initial => {
        const i = at++;
        if (!(i in state)) state[i] = initial === 0 && label !== 'Skip setup' ? exports.STEPS.indexOf('news') : initial;
        return [state[i], next => { state[i] = next; }];
      },
    };
    const deps = {
      react: { ...react, default: react }, 'react-native': { Platform: { OS: 'android', Version: 36 } },
      'maglev-engine': { maglevEngine: { setNewsEnabled: write } },
      '../context/SettingsContext': { useSettings: () => ({ settings: {}, updateSettings: () => { finished = true; } }) },
      '../context/EngineContext': { useEngineState: () => ({}), useEngineActions: () => ({}) },
      '../context/ThemeContext': { useTheme: () => ({}) }, '../constants/copy': copy,
      '../constants/haptics': { haptic() {} }, 'expo-constants': { default: {} },
    };
    const exports = {};
    require('vm').runInNewContext(js, { exports, setTimeout, clearTimeout() {}, require: key => deps[key] ?? {} });
    const render = () => { at = 0; exports.default(); };
    render();
    if (switchOn) { toggle.onValueChange(true); render(); }
    await buttons.get(label)();
    return finished;
  }
  // The switch on the reminders step starts off, and Continue is the only button there.
  for (const label of ['Continue', 'Skip setup']) {
    let enabled = true;
    const finished = await press(label, async value => {
      enabled = value;
      return { enabled, locked: false };
    });
    check(label + ' reverses interrupted consent', finished && enabled === false);
    check(label + ' finishes setup when the choice did not stick', await press(label, async () => ({ enabled: true, locked: false })));
    check(label + ' finishes setup after a failed save', await press(label, async () => { throw Error(); }));
    check(label + ' finishes setup when the save never answers', await Promise.race([
      press(label, () => new Promise(() => {}), run => { setImmediate(run); return 0; }),
      new Promise(done => setTimeout(done, 200, false)),
    ]));
    check(label + ' accepts permanently locked off', await press(label, async () => ({ enabled: false, locked: true })));
  }
  const optIn = (write, timer) => press('Continue', write, timer, true);
  const sent = [];
  await press('Continue', async enabled => { sent.push(enabled); return { enabled, locked: false }; });
  check('the reminders switch starts off, so Continue alone never turns reminders on', toggle.value === false && sent.join() === 'false');
  check('opt-in saves true before finishing', await optIn(async enabled => ({ enabled, locked: false })));
  check('locked opt-in cannot finish as enabled', !(await optIn(async () => ({ enabled: false, locked: true }))));
  check('a failed opt-in stays on the step and can be tried again', !(await optIn(async () => { throw Error(); })));
  check('an opt-in that never answers gives the buttons back', !(await Promise.race([
    optIn(() => new Promise(() => {}), run => { setImmediate(run); return 0; }),
    new Promise(done => setTimeout(done, 200, true)),
  ])));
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

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
