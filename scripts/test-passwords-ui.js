#!/usr/bin/env node
// Saved passwords, the screens' side: what each error says and offers, search, the import page's words, and the rules
// that keep a password out of routes, logs and stores. Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { screen, settle } = require('./lib/screen.js');
const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name}\n       ${e.message.split('\n').slice(0, 6).join('\n       ')}`);
  }
}

(async () => {
  const { failure, signInLine } = await import('../utils/passwords/errors.ts');
  const { waitsForSignIn } = await import('../utils/downloadCopy.ts');
  const { accountLine, chargeLine, importCount, leftOutLines, searchRows, splitNames, offerAnswer, importFacts } = await import('../utils/passwords/logic.ts');
  const { hostText } = await import('../utils/passwords/logic.ts');
  const { passwordCopy: copy } = await import('../constants/passwordCopy.ts');
  const ACTION_NOTICE_MS = Number(/ACTION_NOTICE_MS = (\d+)/.exec(read('utils/openFile.ts'))[1]);
  // The words of the engine's own storage error, on every page.
  const storageFailed = "Maglev couldn't save to this folder. Try again. If it's on an SD card, check that the card is in.";
  const { backInFront, onLeave, watchFocus } = await import('../utils/passwords/front.ts').catch(() => ({}));

  // A phone that leaves and comes back, for the answers that arrive meanwhile. lookAway: only the window loses the focus,
  // as in the recent apps of Android 14, where Maglev goes on running in its card.
  const phone = (state) => {
    const heard = new Set();
    const tell = (type, ...said) => [...heard].forEach((ear) => ear.type === type && ear.fn(...said));
    return { currentState: state, addEventListener: (type, fn) => { const ear = { type, fn }; heard.add(ear); return { remove: () => heard.delete(ear) }; }, go(to) { this.currentState = to; tell('change', to); }, lookAway: () => tell('blur'), lookBack: () => tell('focus'), heard };
  };
  const front = {};
  if (backInFront) {
    let clock = 0;
    front.there = await backInFront(phone('active'), () => clock);
    const old = phone('background');
    const soon = backInFront(old, () => clock);
    clock += 300;
    old.go('active');
    front.soon = await soon;
    front.left = old.heard.size;
    const away = phone('background');
    const late = backInFront(away, () => clock);
    clock += 60_000;
    away.go('active');
    front.late = await late;
  }

  // The pages themselves, with the phone, the store and the notices played here.
  const names = new Proxy({}, { get: (_, k) => k });
  const open = (file, api, { name, props, modules, os = 'android', app = phone('active') } = {}) => {
    const notices = [], stays = [], spoken = [], failures = [], gone = [];
    const ears = { network: new Set(), blocks: new Set(), passwords: new Set(), box: new Set() };
    const hear = (what) => (fn) => (ears[what].add(fn), () => ears[what].delete(fn));
    let onFocus, onBlur;
    const row = { id: 'p1', origin: 'https://a.example', host: 'a.example', username: 'anna', realm: null, lost: false, hasPrevious: false, worked: true };
    const list = { data: { entries: [row], never: [] }, error: null, reload() {} };
    const s = screen(file, { name, props, modules: {
      'react-native': { AppState: app, Platform: { OS: os }, BackHandler: { addEventListener: () => ({ remove() {} }) }, StyleSheet: { create: (x) => x }, Text: 'Text', View: 'View', ScrollView: 'ScrollView', useWindowDimensions: () => ({ height: 800 }),
        AccessibilityInfo: { announceForAccessibility: (t) => spoken.push([app.currentState, t]) } },
      'expo-router': { Stack: { Screen: 'Screen' }, useLocalSearchParams: () => ({ id: 'p1' }), useRouter: () => ({ back: () => gone.push('back'), push() {}, replace() {} }), useFocusEffect: (fn) => { onFocus = fn; } },
      'expo-clipboard': {}, 'maglev-engine': { PasswordBox: 'PasswordBox', onPasswordBoxFocus: hear('box'), finishPhoneSignIn: async () => {}, maglevEngine: { onNetworkChanged: hear('network'), addBlocksListener: hear('blocks') } },
      passwordCopy: { passwordCopy: copy }, haptics: { haptic() {} }, theme: { radius: {}, spacing: {}, touch: {}, type: { body: {}, size: {} } },
      ThemeContext: { useTheme: () => ({ colors: {} }) }, EngineContext: { useEngineActions: () => ({ showNotice: (n, ms) => { notices.push(n.message); stays.push(ms); } }) }, openFile: { ACTION_NOTICE_MS },
      ui: names, SettingsParts: names, PasswordField: names, PasswordPage: names, useTell: { useTell: () => (reply, actions) => failures.push(actions) },
      bridge: { passwordsApi: api, onPasswordEvent: (_name, fn) => hear('passwords')(fn) }, errors: { failure }, front: { backInFront, onLeave, watchFocus }, windowFocus: { file: 'utils/passwords/windowFocus.ts' }, logic: { hostText, accountLine, splitNames, offerAnswer },
      usePasswords: { usePasswordsList: () => list, usePasswordsStatus: () => ({ data: null }), useChargeLine: () => null },
      useSecret: { useSecret: () => ({ secret: null, ask() {}, hide() {} }) }, useNewest: { file: 'utils/passwords/useNewest.ts' }, ...modules,
    } });
    const inFront = (on) => { if (on) onBlur = onFocus(); else onBlur(); };
    if (onFocus) inFront(true);
    return { ...s, app, notices, stays, spoken, failures, gone, inFront, ears, say: (what, e) => [...ears[what]].forEach((fn) => fn(e)), tap: async (label) => { s.one('Button', { label }).onPress(); await settle(); } };
  };
  const later = async (name, fn) => {
    let wrong;
    await fn().catch((e) => { wrong = e; });
    check(name, () => { if (wrong) throw wrong; });
  };
  const edit = async (answers) => {
    const sent = [];
    const p = open('app/settings/passwords-entry.tsx', {
      passwordEditBegin: async () => ({ ok: true, ticket: 't', username: 'anna', password: 'saved-1' }),
      passwordEditDrop: async () => ({ ok: true }),
      passwordEditSave: async (_t, e) => { sent.push(e); return answers.shift() ?? { ok: true }; },
    });
    await p.tap(copy.entry.edit);
    return { ...p, sent, box: () => p.one('PasswordField'), leave: () => { p.app.go('background'); p.app.go('active'); } };
  };
  const BUSY = { ok: false, code: 'PW_BUSY' };

  console.log('typing, leaving and trying again');
  await later('the recent apps take the saved password out of the Edit box, but not what was typed', async () => {
    const p = await edit([]);
    p.app.lookAway();
    assert.deepEqual([p.box().value, p.box().placeholder, p.box().help], ['', copy.dots, copy.entry.unchanged]);
    p.box().onChangeText('new-1');
    p.app.lookAway();
    assert.deepEqual([p.box().value, p.box().help], ['new-1', copy.entry.unchanged]);
    await p.tap(copy.save);
    assert.deepEqual(p.sent, [{ username: 'anna', password: 'new-1' }]);
  });
  await later('the recent apps also take a saved password that was only changed a little, and say so', async () => {
    const p = await edit([]);
    p.box().onChangeText('saved-12');
    p.app.lookAway();
    assert.deepEqual([p.box().value, p.box().help], ['', copy.entry.cleared]);
    const first = await edit([]);
    first.box().onChangeText('aved-1');
    first.box().onChangeText('aved-');
    first.app.lookAway();
    assert.equal(first.box().value, '');
    // Emptied first, or typed over as a whole: nothing of the saved one is in it.
    for (const steps of [['', 'saved-2'], ['x', 'x-new']]) {
      const own = await edit([]);
      steps.forEach((t) => own.box().onChangeText(t));
      own.app.lookAway();
      assert.equal(own.box().value, steps.at(-1));
    }
  });
  await later('the recent apps over an unlock that is closing leave no saved password in the Edit box', async () => {
    let reply, clock = 0;
    const timed = { front: { backInFront: (from, _now, watch) => backInFront(from, () => clock, watch), onLeave, watchFocus } };
    const answer = async (r) => { reply(r); await settle(); };
    const page = (api) => open('app/settings/passwords-entry.tsx', { passwordEditBegin: async () => ({ ok: true, ticket: 't', username: 'anna', password: 'saved-1' }), passwordEditDrop: async () => ({ ok: true }), ...api }, { modules: timed });
    for (const [away, box] of [[300, 'saved-1'], [60_000, '']]) {
      const p = page({ passwordEditBegin: () => new Promise((done) => { reply = done; }) });
      await p.tap(copy.entry.edit);
      p.app.lookAway();
      await answer({ ok: true, ticket: 't', username: 'anna', password: 'saved-1' });
      assert.equal(p.all('PasswordField').length, 0, 'nothing is drawn before the window has the focus');
      clock += away;
      p.app.lookBack();
      await settle();
      assert.equal(p.one('PasswordField').value, box);
      assert.equal(p.ears.box.size, 1, 'only the Edit box still listens');
    }
    for (const typed of ['saved-12', null]) {
      const p = page({ passwordEditSave: () => new Promise((done) => { reply = done; }) });
      await p.tap(copy.entry.edit);
      if (typed) p.one('PasswordField').onChangeText(typed);
      else p.one('NameField').onChangeText('ben');
      await p.tap(copy.save);
      p.app.lookAway();
      await answer({ ok: false, code: 'PW_UNLOCK_CANCELLED' });
      clock += 60_000;
      p.app.lookBack();
      await settle();
      assert.equal(p.one('PasswordField').value, '');
    }
  });
  await later('the unlock for a late save takes nothing out of the Edit box', async () => {
    let reply;
    const p = open('app/settings/passwords-entry.tsx', {
      passwordEditBegin: async () => ({ ok: true, ticket: 't', username: 'anna', password: 'saved-1' }),
      passwordEditDrop: async () => ({ ok: true }),
      passwordEditSave: () => new Promise((done) => { reply = done; }),
    });
    await p.tap(copy.entry.edit);
    p.one('PasswordField').onChangeText('saved-12');
    await p.tap(copy.save);
    p.app.lookAway();
    p.app.lookBack();
    reply({ ok: false, code: 'PW_BUSY' });
    await settle();
    assert.equal(p.one('PasswordField').value, 'saved-12');
  });
  await later('the Edit box that was emptied looks empty, and TalkBack hears why once Maglev is back', async () => {
    const p = await edit([]);
    assert.equal(p.box().value, 'saved-1');
    p.leave();
    assert.deepEqual([p.box().value, p.box().placeholder, p.box().help], ['', copy.dots, copy.entry.unchanged], 'nothing typed: the saved one is still there');
    assert.deepEqual(p.spoken, []);
    p.box().onChangeText('new-1');
    p.leave();
    assert.deepEqual([p.box().value, p.box().placeholder, p.box().help], ['', undefined, copy.entry.cleared]);
    assert.deepEqual(p.spoken, [['active', copy.entry.cleared]]);
    p.leave();
    assert.equal(p.spoken.length, 1);
  });
  await later('Save after that never says that a password was saved', async () => {
    const same = await edit([]);
    same.box().onChangeText('new-1');
    same.leave();
    await same.tap(copy.save);
    assert.deepEqual(same.sent, [], 'there is nothing to save');
    assert.deepEqual(same.notices, ['Nothing changed. The password is still the old one.']);
    const renamed = await edit([]);
    renamed.box().onChangeText('new-1');
    renamed.leave();
    renamed.one('NameField').onChangeText('ben');
    await renamed.tap(copy.save);
    assert.deepEqual(renamed.sent, [{ username: 'ben', password: null }]);
    assert.deepEqual(renamed.notices, ['Username saved. The password is still the old one.']);
    const typed = await edit([]);
    typed.box().onChangeText('new-1');
    typed.leave();
    typed.box().onChangeText('new-2');
    await typed.tap(copy.save);
    assert.deepEqual([typed.sent, typed.notices], [[{ username: 'anna', password: 'new-2' }], [copy.entry.saved]]);
  });
  await later('Try again saves what is on the Edit page now, and nothing once it is closed', async () => {
    const p = await edit([BUSY, BUSY]);
    p.box().onChangeText('new-1');
    await p.tap(copy.save);
    p.box().onChangeText('new-2');
    p.one('NameField').onChangeText('ben');
    p.failures[0].retry();
    await settle();
    assert.deepEqual(p.sent, [{ username: 'anna', password: 'new-1' }, { username: 'ben', password: 'new-2' }]);
    await p.tap(copy.cancel);
    p.failures[1].retry();
    await settle();
    assert.equal(p.sent.length, 2);
  });
  await later('Try again saves what is on the Add page now, and nothing once it is closed', async () => {
    const sent = [], answers = [BUSY, BUSY];
    const p = open('app/settings/passwords-add.tsx', { passwordAdd: async (e) => { sent.push(e); return answers.shift(); } });
    const fill = (address, name, word) => { p.one('TextField').onChangeText(address); p.one('NameField').onChangeText(name); p.one('PasswordField').onChangeText(word); };
    fill('a.example', 'anna', 'new-1');
    await p.tap(copy.save);
    fill('b.example', 'ben', 'new-2');
    p.failures[0].retry();
    await settle();
    assert.deepEqual(sent, [{ address: 'a.example', username: 'anna', password: 'new-1' }, { address: 'b.example', username: 'ben', password: 'new-2' }]);
    p.close();
    p.failures[1].retry();
    await settle();
    assert.equal(sent.length, 2);
  });
  await later('Try again saves what is in the save bar now, and nothing once it is closed', async () => {
    const sent = [], answers = [BUSY, BUSY];
    const offer = { offerId: 'o1', origin: 'https://a.example', username: 'anna', kind: 'save', accounts: [] };
    const p = open('components/passwords/SaveBar.tsx', { passwordOfferSeen: async () => ({ ok: true }), passwordOfferAnswer: async (_id, a) => { sent.push(a); return answers.shift(); } },
      { name: 'SaveBar', props: { offer, onEnd() {}, onTyping() {} } });
    await p.tap(copy.offer.yes);
    await p.tap(copy.offer.details);
    p.one('NameField').onChangeText('ben');
    p.failures[0].retry();
    await settle();
    assert.deepEqual(sent, [{ answer: 'save', username: 'anna' }, { answer: 'save', username: 'ben' }]);
    p.close();
    p.failures[1].retry();
    await settle();
    assert.equal(sent.length, 2);
  });
  await later('answering one save question leaves the next one, which came before the answer was back, on screen', async () => {
    const ask = (id) => ({ offerId: id, origin: 'https://a.example', username: id, kind: 'save', accounts: [] });
    const p = open('components/passwords/PasswordDock.tsx', { passwordOffer: async () => ({ ok: true, offer: ask('o1') }) },
      { name: 'PasswordDock', props: { fill: undefined, charge: undefined, onLeft() {}, focused: true, visible: true },
        modules: { useKeyboardInset: { useKeyboardInset: () => ({ ref: null, inset: 0 }) }, FillRow: names, SaveBar: names, usePasswords: { usePasswordsStatus: () => ({ data: null }), useChargeLine: () => null, moveOldSignIns: async () => {} } } });
    await settle();
    const first = p.one('SaveBar');
    p.say('passwords', { offer: ask('o2') });
    first.onEnd();
    assert.equal(p.one('SaveBar').offer.offerId, 'o2');
    p.one('SaveBar').onEnd();
    assert.throws(() => p.one('SaveBar'), /no SaveBar/);
    p.close();
  });
  await later('the small sign-in box drops a typed password when Maglev is left, but not for the phone\'s own unlock screen', async () => {
    let reply;
    const browser = { current: { answerHttpAuth: () => new Promise((done) => { reply = done; }) } };
    const request = { id: 'h1', origin: 'https://a.example', realm: 'Media', reuse: true, inCharge: 'maglev', privateMode: false };
    const p = open('components/browser/HttpAuthDialog.tsx', { passwordsForSite: async () => ({ ok: true, names: [], canSave: true }) }, { name: 'HttpAuthDialog', props: { visible: true, request, browser, close: () => {} } });
    await settle();
    const word = () => p.one('PasswordField').value;
    p.one('NameField').onChangeText('anna');
    p.one('PasswordField').onChangeText('typed-1');
    p.app.go('background');
    assert.equal(word(), '', 'at once, not on return');
    p.app.go('active');
    assert.equal(p.one('NameField').value, 'anna');
    p.one('PasswordField').onChangeText('typed-2');
    await p.tap(copy.box.signIn);
    p.app.go('background');
    reply({ ok: false, code: 'PW_UNLOCK_CANCELLED' });
    await settle();
    p.app.go('active');
    await settle();
    assert.deepEqual([word(), p.one('Dialog').visible], ['typed-2', true], 'the unlock screen of an older phone');
    p.app.go('background');
    assert.equal(word(), '', 'and the next leave counts again');
  });

  await later('a shown password goes with the focus of the window, as in the recent apps, but the unlock is no leave', async () => {
    let reply;
    const p = open('app/settings/passwords-entry.tsx', { passwordShow: () => new Promise((done) => { reply = done; }) }, { modules: { useSecret: { file: 'utils/passwords/useSecret.ts' } } });
    const secure = () => p.one('PasswordBox').secure;
    p.one('IconButton', { accessibilityLabel: copy.showLabel }).onPress();
    p.app.lookAway();
    p.app.lookBack();
    reply({ ok: true, password: 'saved-1' });
    await settle();
    assert.equal(secure(), true, 'the window of the unlock takes the focus too');
    assert(p.all('Text').some((t) => t.props.children?.includes('saved-1')));
    p.app.lookAway();
    assert.equal(p.app.currentState, 'active');
    assert.equal(secure(), false);
    assert(!p.all('Text').some((t) => t.props.children?.includes('saved-1')));
    p.one('IconButton', { accessibilityLabel: copy.showLabel }).onPress();
    reply({ ok: true, password: 'saved-1' });
    await settle();
    assert.equal(secure(), true);
    p.app.go('background');
    assert.equal(secure(), false, 'and as before when another app comes in front');
  });
  await later('a box with the eye open turns to dots when the window loses the focus, and keeps what was typed', async () => {
    const readable = [], typed = [];
    const p = open('components/passwords/PasswordField.tsx', {}, { name: 'PasswordField', props: { value: 'typed-1', onReadable: (on) => readable.push(on), onChangeText: (t) => typed.push(t) } });
    p.one('IconButton').onPress();
    assert.equal(p.one('TextField').secureTextEntry, false);
    p.app.lookAway();
    assert.deepEqual([p.one('TextField').secureTextEntry, readable, typed], [true, [true, false], []]);
  });
  await later('a saved password that arrives after the window was left waits for the focus, and is dropped when that takes long', async () => {
    let reply, clock = 0;
    const real = Date.now;
    Date.now = () => clock;
    try {
      const p = open('app/settings/passwords-entry.tsx', { passwordShow: () => new Promise((done) => { reply = done; }) }, { modules: { useSecret: { file: 'utils/passwords/useSecret.ts' } } });
      const secure = () => p.one('PasswordBox').secure;
      const show = () => p.one('IconButton', { accessibilityLabel: copy.showLabel }).onPress();
      const answer = async () => { reply({ ok: true, password: 'saved-1' }); await settle(); };
      show();
      p.app.lookAway();
      await answer();
      assert.equal(secure(), false, 'the unlock is still closing');
      clock += 300;
      p.app.lookBack();
      await settle();
      assert.equal(secure(), true, 'it shows once the window has the focus');
      p.one('IconButton', { accessibilityLabel: copy.hideLabel }).onPress();
      show();
      p.app.lookAway();
      p.app.lookBack();
      p.app.lookAway(); // the recent apps, right after the unlock
      await answer();
      assert.deepEqual([secure(), p.app.currentState], [false, 'active']);
      clock += 60_000;
      p.app.lookBack();
      await settle();
      assert.equal(secure(), false, 'not after a long look elsewhere');
      show();
      await answer();
      assert.equal(secure(), true, 'and the next tap asks again');
      p.close();
      assert.equal(p.app.heard.size + p.ears.box.size, 0);
    } finally {
      Date.now = real;
    }
  });
  await later('so does a box in a window of its own, a dialog, whose focus the app state says nothing about', async () => {
    const readable = [];
    const p = open('components/passwords/PasswordField.tsx', {}, { name: 'PasswordField', props: { value: 'typed-1', onReadable: (on) => readable.push(on) } });
    p.app.lookAway(); // the dialog opens
    p.say('box', true);
    p.one('IconButton').onPress();
    p.say('box', true);
    assert.equal(p.one('TextField').secureTextEntry, false);
    p.say('box', false);
    assert.deepEqual([p.one('TextField').secureTextEntry, readable.at(-1), p.app.currentState], [true, false, 'active']);
  });
  await later('on the web, where the app state knows no focus, the password pages open', async () => {
    const heard = [];
    const app = { currentState: 'active', addEventListener: (type) => { if (type !== 'change') throw new Error('unknown event ' + type); heard.push(type); return { remove() {} }; } };
    const p = open('components/passwords/PasswordField.tsx', {}, { name: 'PasswordField', os: 'web', app, props: { value: 'typed-1' } });
    p.one('IconButton').onPress();
    assert.deepEqual([p.one('TextField').secureTextEntry, heard], [false, ['change']]);
  });
  await later('a box that goes away with the eye open leaves nothing protected behind', async () => {
    const readable = [];
    const p = open('components/passwords/PasswordField.tsx', {}, { name: 'PasswordField', props: { value: 'typed-1', onReadable: (on) => readable.push(on) } });
    p.one('IconButton').onPress();
    p.close();
    assert.deepEqual(readable, [true, false]);
  });

  await later('the Undo search result matches the actual password row only while an import can be undone', async () => {
    const { SETTINGS_INDEX } = await import('../utils/settingsIndex.ts');
    const { pickAnchor, rowKey, sectionKey } = await import('../components/settings/settingsFocusMatch.ts');
    const entry = SETTINGS_INDEX.find((e) => e.id === 'passwords-undo');
    assert.ok(entry);
    for (const undo of [null, { added: 1, replaced: 2 }]) {
      const status = { phoneApp: { set: false, name: null }, inCharge: 'maglev', chosen: 'maglev', canSave: true, whyNot: null, asking: true, saved: 5, lost: 0, never: 0, undo };
      const p = open('app/settings/passwords.tsx', {}, { modules: {
        'expo-file-system': {}, 'maglev-engine': { useWebViewAvailable: () => true }, UndoImport: names, picker: {}, logic: { phoneAppName: () => 'Example Keys' },
        usePasswords: { moveOldSignIns: async () => {}, usePasswordsStatus: () => ({ data: status, error: null, reload() {} }) },
      } });
      const rows = p.all('ListRow').map(r => rowKey(r.props.title));
      const group = sectionKey('Saved in Maglev');
      assert.equal(rows.includes(rowKey(entry.title)), !!undo);
      assert.equal(pickAnchor(entry, [...rows, group]), undo ? rowKey(entry.title) : group);
    }
  });

  await later('a tap on the one that is in charge only by default stores it, and one that is stored is left alone', async () => {
    const pick = async (icon, who) => {
      const stored = [];
      const status = { phoneApp: { set: true, name: 'Example Keys' }, canSave: true, whyNot: null, asking: true, saved: 0, lost: 0, never: 0, undo: null, ...who };
      const p = open('app/settings/passwords.tsx', { passwordsSetCharge: async (to) => { stored.push(to); return { ok: true }; } }, { modules: {
        'expo-file-system': {}, 'maglev-engine': { useWebViewAvailable: () => true }, UndoImport: names, picker: {}, logic: { phoneAppName: () => 'Example Keys' },
        usePasswords: { moveOldSignIns: async () => {}, usePasswordsStatus: () => ({ data: status, error: null, reload() {} }) },
      } });
      p.one('RadioCard', { icon }).onPress();
      await settle();
      return stored;
    };
    assert.deepEqual(await pick('lock', { inCharge: 'maglev', chosen: null }), ['maglev'], 'or a password app set later takes over');
    assert.deepEqual(await pick('smartphone', { inCharge: 'phone', chosen: null }), ['phone']);
    assert.deepEqual(await pick('lock', { inCharge: 'maglev', chosen: 'maglev' }), []);
    assert.deepEqual(await pick('smartphone', { inCharge: 'phone', chosen: 'phone' }), []);
    assert.deepEqual(await pick('smartphone', { inCharge: 'maglev', chosen: 'maglev' }), ['phone']);
  });

  await later('an export says how many passwords are missing from the file, long enough to read it, and nothing about it when there are none', async () => {
    const said = async (reply) => {
      const status = { phoneApp: { set: false, name: null }, inCharge: 'maglev', chosen: 'maglev', canSave: true, whyNot: null, asking: true, saved: 5, lost: 0, never: 0, undo: null };
      const p = open('app/settings/passwords.tsx', { passwordsExport: async () => ({ ok: true, name: 'p.csv', lost: 0, ...reply }) }, { modules: {
        'expo-file-system': { Directory: { pickDirectoryAsync: async () => ({ uri: 'content://folder' }) } }, 'maglev-engine': { useWebViewAvailable: () => true }, UndoImport: names, picker: {}, logic: { phoneAppName: () => 'Example Keys' },
        usePasswords: { moveOldSignIns: async () => {}, usePasswordsStatus: () => ({ data: status, error: null, reload() {} }) },
      } });
      p.one('ListRow', { title: copy.page.export }).onPress();
      const dialog = p.all('Dialog').find((d) => d.props.title === copy.export.title);
      dialog.props.actions.props.children.flat().find((b) => b?.props?.label === copy.export.action).props.onPress();
      await settle();
      return [...p.notices, ...p.stays];
    };
    assert.deepEqual(await said({ count: 5, unopened: 0 }), ['Exported 5 passwords to p.csv.', 6000]);
    assert.deepEqual(await said({ count: 3, unopened: 2 }), ["Exported 3 passwords to p.csv. 2 others aren't in the file. Your phone didn't open them.", ACTION_NOTICE_MS]);
    assert.deepEqual(await said({ count: 4, unopened: 1 }), ["Exported 4 passwords to p.csv. 1 other isn't in the file. Your phone didn't open it.", ACTION_NOTICE_MS]);
    assert(ACTION_NOTICE_MS > 6000);
  });

  console.log('the saved names on a waiting download');
  const NAMES = { ok: true, answered: true, names: [{ id: 'p1', username: 'anna' }] };
  const NOBODY = { ok: true, answered: true, names: [] };
  const NO_ANSWER = { ok: true, answered: false, names: [] };
  const signIns = async (answers, props = {}) => {
    const asked = [];
    const p = open('components/passwords/SavedSignIn.tsx', { passwordsForDownload: (id) => { asked.push(id); return Promise.resolve(answers.shift() ?? NO_ANSWER); } },
      { name: 'SavedSignIn', props: { from: 'd1', onPick: async () => null, ...props } });
    await settle();
    return { ...p, asked, hears: async (what, e) => { p.say(what, e); await settle(); }, rows: () => p.all('ListRow').map((r) => r.props.title) };
  };
  await later('names that could not be looked up come once Wi-Fi is back, and are then not looked up again', async () => {
    const p = await signIns([NO_ANSWER, NO_ANSWER, NAMES]);
    assert.deepEqual([p.asked.length, p.rows()], [1, []]);
    await p.hears('network', { connected: false, metered: false });
    assert.equal(p.asked.length, 1, 'no network, no question');
    // The network event can be ahead of the rule that still holds downloads back. The end of that rule asks again.
    await p.hears('network', { connected: true, metered: false });
    assert.deepEqual([p.asked.length, p.rows()], [2, []]);
    await p.hears('blocks', []);
    assert.deepEqual([p.asked.length, p.rows()], [3, ['anna']]);
    await p.hears('network', { connected: true, metered: true });
    await p.hears('blocks', [{ tag: 'wifi_only' }]);
    p.app.go('background');
    p.app.go('active');
    p.inFront(false);
    p.inFront(true);
    await settle();
    assert.equal(p.asked.length, 3);
  });
  await later('a link that the download took is asked for names while there are none', async () => {
    const p = await signIns([NOBODY, NAMES], { linksTaken: 0 });
    assert.deepEqual([p.asked.length, p.rows()], [1, []]);
    p.gets({ linksTaken: 1 });
    await settle();
    assert.deepEqual([p.asked.length, p.rows()], [2, ['anna']]);
    p.gets({ linksTaken: 2 });
    await settle();
    assert.deepEqual([p.asked.length, p.rows()], [2, ['anna']]);
  });
  await later('the page hears when a saved name is on it, and when none is left', async () => {
    const said = [];
    const p = await signIns([NAMES, NOBODY], { onNames: (on) => said.push(on) });
    assert.equal(said.at(-1), true);
    await p.hears('passwords', {});
    assert.deepEqual([p.rows(), said.at(-1)], [[], false]);
  });
  await later('they come when the page is in front again, from another app or another screen', async () => {
    const p = await signIns([NO_ANSWER, { ok: false, code: 'PW_BUSY' }, NAMES]);
    p.app.go('background');
    await p.hears('network', { connected: true, metered: false });
    assert.equal(p.asked.length, 1, 'nothing is asked while Maglev is behind');
    p.app.go('active');
    await settle();
    assert.equal(p.asked.length, 2);
    p.inFront(false);
    p.inFront(true);
    await settle();
    assert.deepEqual([p.asked.length, p.rows()], [3, ['anna']]);
  });
  await later('a site that gives no answer is asked once each time, never in a loop, and one that answered is left alone', async () => {
    const p = await signIns([]);
    for (let i = 0; i < 5; i++) await settle();
    assert.equal(p.asked.length, 1);
    await p.hears('blocks', [{ tag: 'battery', levelPct: 19 }]);
    const first = p.asked.length;
    for (const levelPct of [18, 17, 16]) await p.hears('blocks', [{ tag: 'battery', levelPct }]);
    assert.equal(p.asked.length, first, 'the battery says nothing about the site');
    await p.hears('network', { connected: true, metered: false });
    for (let i = 0; i < 5; i++) await settle();
    assert.equal(p.asked.length, first + 1);
    const none = await signIns([NOBODY]);
    await none.hears('network', { connected: true, metered: false });
    none.app.go('background');
    none.app.go('active');
    await settle();
    assert.equal(none.asked.length, 1);
  });
  await later('a network that comes back while the question is on its way asks once more, and only if that one failed', async () => {
    let reply;
    const p = await signIns([new Promise((done) => { reply = done; })]);
    await p.hears('network', { connected: true, metered: false });
    await p.hears('blocks', []);
    assert.equal(p.asked.length, 1, 'one question at a time');
    reply(NO_ANSWER);
    for (let i = 0; i < 5; i++) await settle();
    assert.equal(p.asked.length, 2);
    p.close();
    assert.deepEqual(Object.values(p.ears).map((s) => s.size).concat(p.app.heard.size), [0, 0, 0, 0, 0], 'a closed page listens to nothing');
  });
  await later('TalkBack hears "Signing in" once for each tap', async () => {
    let done;
    const p = await signIns([NAMES], { onPick: () => new Promise((r) => { done = r; }) });
    assert.deepEqual(p.spoken, []);
    p.one('ListRow').onPress();
    p.one('ListRow').onPress();
    await settle();
    assert.equal(p.one('ListRow').subtitle, copy.download.signingIn);
    assert.deepEqual(p.spoken, [['active', copy.download.signingIn]]);
    done(copy.download.refused);
    await settle();
    const line = p.one('Text');
    assert.deepEqual(line.children, [copy.download.refused]);
    assert(p.spoken.length === 1 && !line.accessibilityLiveRegion && !line.accessibilityRole, 'the page says the refusal, once');
    p.one('ListRow').onPress();
    assert.equal(p.spoken.length, 2);
  });

  await later('a line about the link goes once the download has another link, and stays when it has not', async () => {
    const p = await signIns([NAMES, NAMES], { onPick: async () => copy.download.wrongLink, linksTaken: 0 });
    const line = () => p.all('Text').flatMap((t) => t.props.children).filter((t) => t === copy.download.wrongLink).length;
    p.one('ListRow').onPress();
    await settle();
    assert.equal(line(), 1);
    p.gets({ linksTaken: 0 });
    await settle();
    assert.equal(line(), 1);
    p.gets({ linksTaken: 1 });
    await settle();
    assert.deepEqual([line(), p.rows(), p.asked.length], [0, ['anna'], 1], 'the names stay, and the site is not asked again');
  });

  // The whole page of a download, with only the parts around it played here.
  const { sessionCopy } = await import('../constants/copy.ts');
  const real = {
    copy: await import('../constants/copy.ts'), downloadCopy: await import('../utils/downloadCopy.ts'),
    sessionHandOff: await import('../utils/browser/sessionHandOff.ts'), reasons: await import('../utils/blocks/reasons.ts'),
  };
  const downloadPage = (more = {}, api = {}, does = {}) => {
    const d = { id: 'd1', urlDisplay: 'https://nas.example/a.bin', name: 'a.bin', state: 'needs_link', pausedBy: null, size: 100, downloaded: 10, downBps: 0, eta: -1,
      segmentsActive: 0, resumable: true, folder: '/d', addedAt: 1, sessionWait: null, error: { code: 'AUTH_REQUIRED', message: 'raw', httpStatus: 401 }, ...more };
    const style = new Proxy({}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : style) });
    const engine = { downloads: [d], debridJobs: [] }, actions = { ...does }, settings = { appearance: {}, notifications: {} };
    const none = () => null;
    const spoken = [], app = phone('active'), time = { now: 0 };
    let blur;
    const given = {
      'react-native': { StyleSheet: { create: (x) => x }, Text: 'Text', View: 'View', AppState: app, useWindowDimensions: () => ({ fontScale: 1 }), AccessibilityInfo: { announceForAccessibility: (t) => spoken.push(t) } },
      front: { backInFront: (from) => backInFront(from, () => time.now) },
      'expo-router': { useLocalSearchParams: () => ({ id: 'd1' }), useRouter: () => actions, useFocusEffect: (fn) => { blur ??= fn(); } }, 'expo-clipboard': { getStringAsync: async () => '' }, bridge: { passwordsApi: api }, errors: { signInLine },
      'maglev-engine': { isDownloadLink: (t) => /^https?:/.test(t), normalizeIncoming: (t) => t.trim() }, videoSiteRefresh: { pastedLinkUse: () => 'file', pasteNeedsRead: () => false },
      ThemeContext: { useTheme: () => ({ colors: style }) }, theme: { spacing: style, type: style }, format: { formatSpeed: String },
      EngineContext: { useEngineActions: () => actions, useEngineTelemetry: () => engine }, SettingsContext: { useSettings: () => ({ settings }) },
      sortDestination: { friendlySavePath: String, rootFolderLeaf: String }, SettingsParts: { friendlyPath: String, formatLimit: String },
      useFollowToggle: { useFollowToggle: () => [false, none] }, StatusLine: { toneColor: none }, useStatusOpts: { useFlowClock: () => ({}) },
      useDownloadActions: { useDownloadActions: () => actions }, rowModel: { downloadRowFacts: () => ({ show: false }) }, useSubtitleEntry: { useSubtitleAvailability: none },
      useActiveBlocks: { useLiveBlockContext: () => ({}) }, useVideoSiteRefresh: { useRefreshMarks: none }, relink: { file: 'components/transfers/relink.ts' }, ...real,
    };
    const p = screen('app/download/[id].tsx', { modules: new Proxy(given, { has: () => true, get: (all, k) => all[k] ?? names }) });
    // What is read or heard, but for the field a link can still be pasted in.
    const lines = () => [
      ...p.all('Text').flatMap((n) => n.props.children), ...p.all('ProgressBadge').map((n) => n.props.label),
      ...['ProgressCard', 'LongName'].flatMap((x) => p.all(x).map((n) => n.props.accessibilityLabel)),
    ].filter((t) => typeof t === 'string');
    return { ...p, lines, spoken, app, time, leave: () => blur(), becomes: (now) => { engine.downloads = [{ ...d, ...now }]; } };
  };
  await later('while a saved name is on the page of a download, no line on it asks for a new link', async () => {
    const p = downloadPage();
    const asks = () => p.lines().filter((t) => /link|paste/i.test(t));
    assert(asks().length > 0 && p.one('ProgressBadge').label === 'Needs sign-in · Paste new link', 'with no name a new link is the way on');
    p.one('SavedSignIn').onNames(true);
    assert.deepEqual(asks(), []);
    assert.equal(p.one('ProgressBadge').label, sessionCopy.signin.lead);
    assert(p.lines().includes('Why it stopped') && p.all('LinkFields').length === 1, 'the title and the field stay');
    p.one('SavedSignIn').onNames(false);
    assert(asks().length > 0, 'the last name is gone');
  });

  await later('a refused link says to add it again only when no link can help', async () => {
    const asked = { error: { code: 'AUTH_REQUIRED', message: 'raw', httpStatus: null } };
    for (const [code, line] of [['AUTH_REQUIRED', "Couldn't use that link."], ['ADD_AGAIN', "Couldn't use that link. Remove this download and add the link again."]]) {
      const p = downloadPage(asked, {}, { newLink: async () => ({ ok: false, code }) });
      p.one('LinkFields').onChangeText('https://nas.example/a.bin?token=SECRET');
      p.one('LinkFields').onUse();
      await settle();
      assert.equal(p.one('LinkFields').error, line);
    }
  });

  await later('the saved names hear of a link that the download took, and of no other', async () => {
    let answer = { ok: false, code: 'ADD_AGAIN' };
    const p = downloadPage({}, {}, { newLink: async () => answer, showNotice() {} });
    const paste = async () => { p.one('LinkFields').onChangeText('https://nas.example/a.bin?token=SECRET'); p.one('LinkFields').onUse(); await settle(); return p.one('SavedSignIn').linksTaken; };
    assert.equal(await paste(), 0);
    answer = { ok: true };
    assert.deepEqual([await paste(), await paste()], [1, 2]);
  });

  await later('the same link that brings a saved name back leaves no error and no link behind, on the page and in Change link', async () => {
    const lost = { code: 'AUTH_REQUIRED', message: 'raw', httpStatus: null }, asked = { sessionWait: null, error: { ...lost, httpStatus: 401 } };
    const link = 'https://nas.example/a.bin?token=SECRET';
    const paste = async (p, box) => { p.one(box).onChangeText(link); p.one(box).onUse(); await settle(); };
    const refused = { ok: false, code: 'AUTH_REQUIRED' };
    const p = downloadPage({ error: lost }, {}, { newLink: async () => { p.becomes(asked); return refused; } });
    await paste(p, 'LinkFields');
    assert.deepEqual([p.one('LinkFields').error, p.one('LinkFields').value], [real.copy.RELINK.failed, link], 'with no saved name the link did not help');
    p.one('SavedSignIn').onNames(true);
    assert.deepEqual([p.one('LinkFields').error, p.one('LinkFields').value], [null, '']);
    // Another link, now that the name is there, is a link that didn't work. So is an empty clipboard no link.
    await paste(p, 'LinkFields');
    assert.deepEqual([p.one('LinkFields').error, p.one('LinkFields').value], [real.copy.RELINK.failed, link]);
    p.one('LinkFields').onPaste();
    await settle();
    assert.equal(p.one('LinkFields').error, real.copy.RELINK.clipboardEmpty);
    refused.code = 'STORAGE_UNAVAILABLE';
    await paste(p, 'LinkFields');
    assert.equal(p.one('LinkFields').error, storageFailed);
    refused.code = 'PERMISSION';
    await paste(p, 'LinkFields');
    assert.equal(p.one('LinkFields').error, "Maglev can't write to that folder.");
    refused.code = 'AUTH_REQUIRED';

    // Where the site's page is a way on too, the link is pasted in a sheet, which would hide the name.
    const s = downloadPage({ error: lost, sessionWait: 'open', pageUrl: 'https://nas.example/' }, {}, { newLink: async () => { s.becomes(asked); return refused; } });
    s.one('Button', { testID: 'download-paste-link' }).onPress();
    await settle();
    assert.equal(s.one('ChangeLinkSheet').visible, true);
    await paste(s, 'ChangeLinkSheet');
    assert.equal(s.one('ChangeLinkSheet').error, real.copy.RELINK.failed);
    s.one('SavedSignIn').onNames(true);
    assert.deepEqual([s.one('ChangeLinkSheet').visible, s.one('ChangeLinkSheet').error, s.one('ChangeLinkSheet').value], [false, null, '']);
  });

  // The page says it and not the names, because a check takes those off the page before or just after the answer.
  await later('what came of a tap is shown, and TalkBack hears it once, but not on another screen', async () => {
    const tap = async (reply, left) => {
      const p = downloadPage({}, { passwordSignInDownload: async () => reply });
      const line = p.one('SavedSignIn').onPick('p1');
      if (left) p.leave();
      return [await line, p.spoken];
    };
    const check = { ok: false, code: 'SITE_CHECK' }, busy = { ok: false, code: 'HTTP_STATUS', retryAfterSecs: 540 };
    assert.deepEqual(await tap(check), [sessionCopy.check.title, [sessionCopy.check.title]]);
    assert.deepEqual(await tap(check, true), [sessionCopy.check.title, []], 'it is there when you come back');
    assert.deepEqual(await tap(busy), [sessionCopy.stripWait(540), [sessionCopy.stripWait(540)]]);
    assert.deepEqual(await tap({ ok: false, code: 'AUTH_REQUIRED' }), [copy.download.refused, [copy.download.refused]]);
    assert.deepEqual(await tap({ ok: true }), [null, []]);
  });
  await later('nothing of it is heard over another app, and the phone\'s own unlock screen is waited for', async () => {
    const away = async (ms, elsewhere) => {
      const p = downloadPage({}, { passwordSignInDownload: async () => ({ ok: false, code: 'AUTH_REQUIRED' }) });
      p.app.go('background');
      assert.equal(await p.one('SavedSignIn').onPick('p1'), copy.download.refused, 'the page has the line at once');
      await settle();
      assert.deepEqual(p.spoken, [], 'not over what is in front');
      if (elsewhere) p.leave();
      p.time.now += ms;
      p.app.go('active');
      await settle();
      assert.equal(p.app.heard.size, 0);
      return p.spoken;
    };
    assert.deepEqual(await away(300), [copy.download.refused], 'the unlock screen of an older phone was still going away');
    assert.deepEqual(await away(60_000), [], 'it is there when you come back');
    assert.deepEqual(await away(300, true), [], 'the page is behind another screen by then');
  });

  console.log('errors');
  const page = read('handbook/engine-boundary.md');
  const table = page.slice(page.indexOf('### Saved passwords: errors')).split('\n###')[0];
  const rows = table.split('\n').filter((l) => /^\| `PW_/.test(l)).map((l) => l.split('|').map((c) => c.trim()));
  check('every code of the contract says what the contract says', () => {
    assert(rows.length >= 24);
    for (const [, codes, says] of rows) {
      const names = [...codes.matchAll(/`(PW_\w+)`/g)].map((m) => m[1]);
      const texts = [...says.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      names.forEach((code, i) => {
        if (code === 'PW_OTHER_ADDRESS') return; // a question, not an error: asked by the sheet
        const f = failure({ ok: false, code });
        if (!texts.length) assert.equal(f, null, code);
        else assert.equal(f?.text, texts[i], code);
      });
    }
  });
  check('every action the contract names has a button', () => {
    for (const [, codes, , action] of rows) {
      const code = codes.match(/PW_\w+/)[0];
      if (code === 'PW_OTHER_ADDRESS') continue;
      const f = failure({ ok: false, code });
      if (!action) assert(!f?.action, code);
      else assert(f?.action, `${code} needs ${action}`);
    }
  });
  check('the text that came with the reply is the one shown; the table is for a code without one', () => {
    assert.equal(failure({ ok: false, code: 'PW_EXPORT_FAILED', message: 'Part of it is still in that folder.' }).text, 'Part of it is still in that folder.');
    assert.equal(failure({ ok: false, code: 'PW_EXPORT_FAILED', message: 'Part of it is still in that folder.' }).action, 'pickFolder');
    assert.equal(failure({ ok: false, code: 'PW_UNLOCK_CANCELLED', message: 'x' }), null);
    assert.equal(failure({ ok: false, code: 'PW_FILE_NOT_PASSWORDS', message: 'That file has bookmarks, not passwords.' }).text, 'That file has bookmarks, not passwords.');
    assert.equal(failure({ ok: false, code: 'PW_BUSY' }).text, "Your phone didn't open the passwords. Try again.");
    assert.equal(failure({ ok: false, code: 'SOMETHING_NEW', message: 'java.lang.Boom: hunter' }).text, copy.unknownError);
  });
  check('a file can be deleted until its page closes, so the import is dropped only then', () => {
    const page = read('app/settings/passwords-import.tsx');
    assert.match(page, /passwordsImportDeleteFile\(importId\)/);
    assert.match(page, /return \(\) => \{\s+live\.current = false;\s+drop\(\);/);
    assert(!/if \(reply\.ok\) waiting\.current = null/.test(page));
  });

  console.log('what a prompt and a question say');
  check('every prompt says what it is for, in the words of the contract', () => {
    const kotlin = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/UnlockSession.kt');
    const says = [...kotlin.matchAll(/^    [A-Z_]+\("([^"]+)"\)/gm)].map((m) => `${m[1]}.`);
    const start = page.indexOf('| For | The text ends with |');
    const wanted = page.slice(start).split('\n\n')[0].split('\n').slice(2).map((l) => l.match(/"([^"]+)"/)[1]);
    assert(wanted.length >= 14);
    assert.deepEqual([...says].sort(), [...wanted].sort());
    assert.equal(new Set(says).size, says.length);
  });
  check('undoing an import asks first, on both pages, with what goes and what comes back', () => {
    const ask = 'components/passwords/UndoImport.tsx';
    assert(fs.existsSync(path.join(root, ask)), 'no question');
    const users = ['app/settings/passwords.tsx', 'app/settings/passwords-import.tsx'];
    for (const f of users) assert(/<UndoImport /.test(read(f)) && !/passwordsImportUndo\(/.test(read(f)), f);
    const t = read(ask);
    assert(/<Dialog /.test(t) && /<ButtonPair>/.test(t) && /variant="dangerFilled"/.test(t) && /passwordsImportUndo\(/.test(t));
    assert.equal(copy.undoImport.body(112, 4), "112 imported passwords go, and 4 replaced ones go back to their old password. You can't get the imported ones back without the file.");
    assert.match(copy.undoImport.body(1, 0), /^1 imported password goes\. You can't get /);
    assert.match(copy.undoImport.body(0, 1), /^1 replaced password goes back to the old one\. You can't get /);
    assert(!/\b0\b/.test(copy.page.undoLine(0, 2)));
  });
  check('the previous password can be reached whenever there is one: "it worked" is only a guess', () => {
    const entry = read('app/settings/passwords-entry.tsx');
    assert(/\{row\.hasPrevious \? </.test(entry) && !/hasPrevious && !row\.worked/.test(entry));
    assert(!/worked/.test(copy.entry.restoreLine(true)) && /hasn't worked/.test(copy.entry.restoreLine(false)));
  });
  check('no text says that a password goes to one address only: another one gets it after a question', () => {
    const lines = [copy.entry.usedOn('https://a.example'), copy.add.addressHelp];
    for (const l of lines) assert(!/only on/i.test(l) && /asks before/.test(l), l);
  });

  console.log('list');
  const row = (host, username, more = {}) => ({ id: host + username, origin: `https://${host}`, host, username, realm: null, lost: false, hasPrevious: false, addedBy: 'page', changedAt: 0, usedAt: null, ...more });
  const list = [row('cloud.example.com', 'anna@example.org'), row('nas.example.com', 'admin', { realm: 'Media' }), row('shop.example.org', '')];
  check('search looks at the address, the name and the area', () => {
    assert.deepEqual(searchRows(list, ' ANNA ').map((r) => r.host), ['cloud.example.com']);
    assert.deepEqual(searchRows(list, 'media').map((r) => r.host), ['nas.example.com']);
    assert.equal(searchRows(list, '').length, 3);
    assert.equal(searchRows(list, 'nothing').length, 0);
  });
  check('a row names its area, and an account without a name says so', () => {
    assert.equal(accountLine(list[1]), 'admin · Media');
    assert.equal(accountLine(list[2]), copy.noName);
  });
  check('erased passwords come last above the keyboard', () => {
    const names = [{ id: '1', username: 'a', lost: true }, { id: '2', username: 'b', lost: false }];
    assert.deepEqual(splitNames(names).map((n) => n.id), ['2', '1']);
  });

  console.log('asking to save');
  const offer = (more) => ({ offerId: 'o', kind: 'save', origin: 'https://a.example', username: 'anna', accounts: [], ...more });
  check('the answer carries the corrected name, or the account that was picked', () => {
    assert.deepEqual(offerAnswer(offer(), 'anna2', null), { answer: 'save', username: 'anna2' });
    const two = offer({ username: '', accounts: [{ id: 'p1', username: 'x' }, { id: 'p2', username: 'y' }] });
    assert.deepEqual(offerAnswer(two, '', 'p2'), { answer: 'save', entryId: 'p2' });
    assert.equal(offerAnswer(two, '', null), null, 'nothing picked: ask first');
    assert.deepEqual(offerAnswer(two, 'new name', null), { answer: 'save', username: 'new name' });
  });

  console.log('who is in charge');
  const status = (more) => ({ inCharge: 'maglev', phoneApp: { set: true, name: 'Example Keys' }, canSave: true, ...more });
  check('the line names the app of the page, and never says that Maglev saves when it can\'t', () => {
    assert.equal(chargeLine(status(), 'maglev'), copy.charge.line('Maglev'));
    assert.equal(chargeLine(status(), 'phone'), copy.charge.line('Example Keys'), 'a page that is open keeps its app after a new choice');
    assert.equal(chargeLine(status({ phoneApp: { set: true, name: null } }), 'phone'), copy.charge.line(copy.phoneApp));
    assert.equal(chargeLine(status({ canSave: false }), 'maglev'), null);
    assert.equal(chargeLine(status({ canSave: false }), 'phone'), copy.charge.line('Example Keys'));
  });
  check('the first sign-in box brings the line, also with nothing saved or the phone\'s app in charge', () => {
    assert(/onPasswordCharge: \(e: ChargeEvent\) => h\.onPasswordCharge\(id, e\)/.test(read('components/browser/TabWebView.tsx')));
    const browser = read('app/browser.tsx');
    assert(/onPasswordCharge: \(id, e\) => patch\(id, \(d\) => void \(d\.passwordCharge = e\)\)/.test(browser));
    assert(/d\.passwordFill = undefined;\s+d\.passwordCharge = undefined;/.test(browser), 'another document forgets it');
    assert(/<PasswordDock [^>]*charge=\{[^}]*data\.passwordCharge\}/.test(browser));
    assert(/useChargeLine\(/.test(read('components/passwords/PasswordDock.tsx')) && /useChargeLine\(/.test(read('components/browser/HttpAuthDialog.tsx')), 'one rule for both places');
  });
  check('an answer to a small box never rejects: an error could quote what was typed', () => {
    const ts = read('modules/maglev-engine/src/MaglevBrowser.tsx');
    for (const name of ['answerHttpAuth', 'answerHttpAuthSaved']) assert(new RegExp(`${name}: \\([^)]*\\) => answered\\(`).test(ts), name);
    assert(/const answered = [\s\S]{0,200}\.catch\(\(\) => NOT_ANSWERED\)/.test(ts));
  });

  console.log('downloads that need a sign-in');
  const waiting = (more = {}) => ({ state: 'needs_link', error: { code: 'AUTH_REQUIRED', message: '', httpStatus: 401 }, ...more });
  check('only a file whose site answered 401 is offered a saved name', () => {
    assert(waitsForSignIn(waiting()));
    assert(!waitsForSignIn(waiting({ state: 'paused' })));
    assert(!waitsForSignIn(waiting({ error: { code: 'AUTH_REQUIRED', message: '', httpStatus: 403 } })));
    assert(!waitsForSignIn(waiting({ error: { code: 'LINK_REFUSED', message: '', httpStatus: 401 } })));
    assert(!waitsForSignIn(waiting({ error: null })));
    assert(!waitsForSignIn(waiting({ stream: {} })) && !waitsForSignIn(waiting({ secretLink: true })) && !waitsForSignIn(waiting({ debridJobId: 'j' })), 'a stream and a debrid link have a sign-in of their own');
  });
  check('a refusal is one short line, a closed prompt says nothing, and no engine text gets through', () => {
    assert.equal(signInLine({ ok: true }), null);
    for (const code of ['AUTH_REQUIRED', 'LINK_REFUSED']) assert.equal(signInLine({ ok: false, code, message: 'nas said no' }), copy.download.refused);
    assert(copy.download.refused.length <= 70);
    assert.equal(signInLine({ ok: false, code: 'PW_UNLOCK_CANCELLED' }), null);
    assert.equal(signInLine({ ok: false, code: 'PW_KEY_LOST' }), copy.entry.lost);
    for (const code of ['BLOCKED', 'FILE_CHANGED', 'NETWORK', 'INVALID_STATE']) {
      const line = signInLine({ ok: false, code, message: 'raw engine text' });
      assert(line && !/raw/.test(line), code);
      assert.notEqual(line, copy.download.refused, code + ' says nothing about the password');
    }
    // The site asked to be left alone, or something in between answered for it.
    for (const code of ['HTTP_STATUS', 'LOCAL_REDIRECT']) assert.equal(signInLine({ ok: false, code, retryAfterSecs: 24 }), sessionCopy.stripWait(24));
    assert.equal(signInLine({ ok: false, code: 'SITE_CHECK' }), sessionCopy.check.title);
    // Nobody gave a link here.
    assert.equal(signInLine({ ok: false, code: 'FILE_CHANGED' }), copy.download.otherFile);
    assert(copy.download.otherFile && !/link/i.test(copy.download.otherFile));
    // You did, and the site is not to blame.
    assert.equal(signInLine({ ok: false, code: 'FILE_CHANGED' }, true), 'That link is a different file. Paste a new link to the same file.');
    assert.equal(signInLine({ ok: false, code: 'AUTH_REQUIRED' }, true), copy.download.refused);
    // Nothing could be compared, so nobody says that it is another file.
    assert.equal(signInLine({ ok: false, code: 'ADD_AGAIN' }, true), "Couldn't use that link. Remove this download and add the link again.");
    // The bytes on disk can't be read now, as with the SD card out. They may all be there, so nobody is told to remove the download.
    assert.equal(signInLine({ ok: false, code: 'STORAGE_UNAVAILABLE', message: 'raw engine text' }, true), storageFailed);
    // Neither the link nor another try is the way on then.
    assert.equal(signInLine({ ok: false, code: 'PERMISSION', message: 'raw engine text' }, true), "Maglev can't write to that folder.");
    assert(/signInLine\(await passwordsApi\.passwordSignInDownload\(id, entryId\), d\?\.linkUnproven === true\)/.test(read('app/download/[id].tsx')));
  });
  check('a link added with a saved password makes way like every other add, so a link shared meanwhile is not covered', () => {
    const add = read('app/add-download.tsx');
    assert(/passwordSignInDownload\([\s\S]{0,160}if \(!own\(\)\) return;\s+leave\(\(\) => router\.replace\(\{ pathname: '\/download\/\[id\]'/.test(add));
  });
  check('a link that was taken while the site still asks is never silent', () => {
    assert(/if \(linkOpen \|\| ownPage \|\| waitsForSignIn\(d\)\) showNotice\(/.test(read('app/download/[id].tsx')), 'the form on the page empties, so a line has to say why');
  });
  check("the download's page and Add a link show the same rows, and nothing without a name", () => {
    const rows = read('components/passwords/SavedSignIn.tsx');
    const page = read('app/download/[id].tsx');
    const add = read('app/add-download.tsx');
    assert(/if \(!names\.length\) return null;/.test(rows) && /<ListRow[\s\S]{0,200}c\.box\.saved/.test(rows));
    assert(/\{waitsForSignIn\(d\) \?\s+\(?\s*<SavedSignIn/.test(page), 'the page');
    assert(page.indexOf('<SavedSignIn') > page.indexOf('problem.body') && page.indexOf('<SavedSignIn') < page.indexOf('<LinkFields'), 'between why it stopped and the link');
    // "Sign in in your browser and paste the link again" is not the way on while one tap is.
    assert(/onNames=\{setNameOffered\}/.test(page) && /signsInHere = waitsForSignIn\(d\) && nameOffered;/.test(page) && /\{signsInHere \? null : <Text style=\{styles\.whyBody\}>\{problem\.body\}/.test(page), 'the old way on goes while a name is offered');
    assert(/code === 'AUTH_REQUIRED' && res\.httpStatus === 401/.test(add) && /<SavedSignIn/.test(add), 'Add a link');
    assert(/signsInHere = !!signInLink && signInLink\.view === errorView && nameOffered;/.test(add) && /body=\{signsInHere \? undefined : errorView\?\.body\}/.test(add) && /<SavedSignIn from=\{signInLink\.link\} onNames=\{setNameOffered\}/.test(add), 'Add a link asks for no new link either while a name is offered');
  });
  check('no reply about a download has a field for a password, and Kotlin wipes its copy whatever happens', () => {
    const ts = read('modules/maglev-engine/src/MaglevPasswords.ts');
    for (const name of ['passwordsForDownload', 'passwordsForLink', 'passwordSignInDownload']) assert(!/password: string/.test(ts.split(`export const ${name} =`)[1].split(';')[0]), name);
    assert(/finally \{\s+signIn\.password\.wipe\(\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/DownloadSignIn.kt')));
  });

  console.log('import');
  const preview = { new: 112, same: 9, differs: [], differsCount: 4, leftOut: [], leftOutCounts: { app: 2, noAddress: 1, notSite: 1, notLogin: 5 }, repeated: 0, severalAccounts: 0, alsoHas: { passkey: 1, note: 3 }, cut: false };
  await later('the page offers to undo an import only when that takes or brings back something, and asks with those numbers', async () => {
    const logic = await import('../utils/passwords/logic.ts');
    const done = async (undo) => {
      const p = open('app/settings/passwords-import.tsx', {
        passwordsImportOpen: async () => ({ ok: true, importId: 'i1', ...preview }),
        passwordsImportApply: async () => ({ ok: true, added: 9, replaced: 1, kept: 0, same: 0, keepFileFirst: false, undo }),
        passwordsImportDrop: async () => ({ ok: true }),
      }, { modules: { logic, UndoImport: names, LoadingDots: names, 'expo-document-picker': { getDocumentAsync: async () => ({ assets: [{ uri: 'content://file', name: 'p.csv' }] }) } } });
      p.all('ListRow')[0].props.onPress();
      await settle();
      await p.tap(copy.import.run(preview.new));
      return p;
    };
    const buttons = (p) => p.all('Button').filter((b) => b.props.label === copy.undoImport.action);
    assert.equal(buttons(await done(null)).length, 0);
    const some = await done({ at: 1, added: 2, replaced: 1 });
    assert.equal(buttons(some).length, 1);
    await some.tap(copy.undoImport.action);
    const asked = some.one('UndoImport').undo;
    assert.deepEqual([asked.added, asked.replaced], [2, 1]);
  });
  check('the button counts what will be written', () => {
    assert.equal(importCount(preview, 'keep'), 112);
    assert.equal(importCount(preview, 'replace'), 116);
  });
  check('every reason of the contract has words', () => {
    const why = ['app', 'http', 'noAddress', 'noPassword', 'tooLong', 'unreadable', 'notSite', 'notLogin'];
    for (const w of why) assert(leftOutLines({ [w]: 1 })[0].length > 8 && leftOutLines({ [w]: 2 })[0] !== leftOutLines({ [w]: 1 })[0], w);
    assert.equal(leftOutLines({ somethingNew: 2 }).length, 1, 'a reason this build does not know is still counted');
  });
  check('what the file also has, and a file that was cut short, are said', () => {
    const lines = importFacts({ ...preview, cut: true, repeated: 2, severalAccounts: 3 });
    assert(lines.some((l) => /passkey/.test(l)) && lines.some((l) => /note/.test(l)) && lines.some((l) => /cut short/.test(l)));
    assert.equal(importFacts({ ...preview, alsoHas: {} }).length, 0);
  });

  console.log('rules');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && files.push(path.join(d, e.name)); };
  for (const d of ['app', 'components', 'utils', 'context', 'constants']) walk(d);
  const all = files.map((f) => [f, read(f)]);
  const mine = all.filter(([f]) => /passwords/.test(f) || /HttpAuthDialog/.test(f));
  check('only four places take a password out of Kotlin', () => {
    const users = (name) => all.filter(([f, t]) => new RegExp(`\\b${name}\\(`).test(t) && !/utils\/passwords\/(bridge|types)/.test(f)).map(([f]) => f);
    assert.deepEqual(users('passwordShow'), ['app/settings/passwords-entry.tsx']);
    assert.deepEqual(users('passwordEditBegin'), ['app/settings/passwords-entry.tsx']);
    assert.deepEqual(users('passwordOfferShow'), ['components/passwords/SaveBar.tsx']);
  });
  check('no password screen logs, stores or routes anything but an id', () => {
    for (const [f, t] of mine) {
      assert(!/console\.|AsyncStorage|kv-store|setItem|uiTrace/.test(t), f);
      for (const m of t.matchAll(/router\.(?:push|replace|navigate)\(([^;]*)\)/g)) assert(!/password[^-s'/]|\bsecret\b|\bsay\b/i.test(m[1].replace(/passwords-?\w*/g, '')), `${f}: ${m[1]}`);
    }
  });
  check('a password is typed or drawn only inside PasswordBox, and a visible one keeps screenshots out', () => {
    for (const [f, t] of mine) {
      if (/secureTextEntry|<PasswordField/.test(t) && !/PasswordField\.tsx$/.test(f)) assert(/<PasswordBox/.test(t), f);
    }
    assert(/<PasswordBox [^>]*secure/.test(read('app/settings/passwords-entry.tsx')) && /<PasswordBox [^>]*secure/.test(read('components/passwords/SaveBar.tsx')) && /<PasswordBox [^>]*secure/.test(read('components/browser/HttpAuthDialog.tsx')) && /<PasswordBox [^>]*secure/.test(read('app/settings/passwords-add.tsx')));
    const box = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/PasswordBoxView.kt');
    assert(/FLAG_SECURE/.test(box) && /onDetachedFromWindow/.test(box) && /Prop\("secure"\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/PasswordBoxModulePart.kt')));
  });
  check('no other box can open its eye, so every window that can show a password is one with a PasswordBox', () => {
    for (const [f, t] of all) {
      if (f !== 'components/passwords/PasswordField.tsx') assert(!/secureTextEntry(=\{(?!true\}|secure\})|: (?!true\b))/.test(t), f);
      assert(!/[\s{]secure=\{[^}]*(readable|show|visible)/i.test(t) || /<PasswordBox /.test(t), f);
    }
  });
  check('a shown password goes when the screen closes or Maglev leaves the front', () => {
    const hook = read('utils/passwords/useSecret.ts');
    assert(/onLeave\(AppState, /.test(hook) && /useFocusEffect/.test(hook) && /onLeave\(AppState, /.test(read('components/passwords/PasswordField.tsx')));
    for (const f of ['app/settings/passwords-entry.tsx', 'components/passwords/SaveBar.tsx']) assert(/useSecret\(/.test(read(f)), f);
  });
  check('an answer that arrives after Maglev was left is not shown, and the phone\'s own unlock screen is no leave', () => {
    assert.deepEqual(front, { there: true, soon: true, left: 0, late: false });
    assert(/backInFront\(AppState, Date\.now, watch\)/.test(read('utils/passwords/useSecret.ts')) && (read('app/settings/passwords-entry.tsx').match(/backInFront\(AppState, Date\.now, watch\)/g) ?? []).length === 2);
  });
  check('the Edit page empties its password box when Maglev leaves the front, says so, and keeps no second copy', () => {
    const entry = read('app/settings/passwords-entry.tsx');
    const edit = entry.slice(entry.indexOf('function EditEntry'));
    assert(/if \(s !== 'active' && !saving\.current\) empty\(\)/.test(edit), 'whatever was typed');
    assert(/touched\.current = false;\s+setTyped\(null\);/.test(edit));
    assert(/onRead\(\)/.test(edit) && /onRead=\{\(\) => setEditing\(\(e\) => e && \{ \.\.\.e, password: null \}\)\}/.test(entry), "the page's own copy");
    assert(/cleared \? c\.entry\.cleared/.test(edit) && /Type it again/.test(copy.entry.cleared));
  });
  check('the simulator is for development on the web only', () => {
    assert(/if \(__DEV__ && Platform\.OS === 'web'\)[\s\S]{0,200}require\('\.\/mock\.ts'\)/.test(read('utils/passwords/bridge.ts')));
    assert(all.filter(([, t]) => /passwords\/mock|'\.\/mock/.test(t)).every(([f]) => f === 'utils/passwords/bridge.ts'));
  });
  check('the save bar is part of the page column: no scrim, no modal, no focus taken', () => {
    const bar = read('components/passwords/SaveBar.tsx');
    assert(!/<Sheet|<Dialog|Modal|overlay|autoFocus|absolute/.test(bar));
    const browser = read('app/browser.tsx');
    assert(browser.indexOf('<PasswordDock') > browser.indexOf('<HistorySuggestions') && browser.indexOf('<PasswordDock') < browser.indexOf('<GroupStrip\n'));
  });
  check('the pages can be reached from the browser menu, Settings and search', () => {
    assert(/passwordCopy\.menuRow[\s\S]{0,200}'\/settings\/passwords'/.test(read('app/browser.tsx')));
    assert(/passwordCopy\.title[\s\S]{0,120}\/settings\/passwords/.test(read('app/settings/browser.tsx')));
    assert(/"browser-passwords"/.test(read('utils/settingsIndex.ts')));
  });
  check('Clear browsing data has its own Passwords choice, off at first, and an unlock that was closed clears nothing', () => {
    const sheet = read('components/browser/ClearHistorySheet.tsx');
    assert(/passwords: false/.test(sheet) && !/passwords: true/.test(sheet));
    assert(sheet.indexOf('passwordsClear()') > 0 && sheet.indexOf('passwordsClear()') < sheet.indexOf('clearBrowserData({'), 'the unlock comes before anything is cleared');
  });

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll saved password screen checks passed.');
})();
