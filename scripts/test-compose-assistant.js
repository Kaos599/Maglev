#!/usr/bin/env node
/**
 * Parity between the Compose Assistant tab (ui/screens/assistant) and the React Native
 * original (app/(tabs)/assistant.tsx and the components it draws: AssistantChatView, Composer,
 * Message, Trace, WorkingRow, ResultCard, ProposalCard, Questionnaire, CapabilitiesSheet,
 * JargonSheet, WhatsInside, Collapsible, and the pure helpers in utils/assistant/chatView.ts
 * plus the glossary and its scan).
 *
 * It checks the copy string by string, the sections and their order, every state, the item
 * kinds, the accessibility contract, the generated glossary, and the wiring (one host, one
 * prefs store, no hex outside the theme).
 *
 * Compose artifacts are not installed everywhere, so this is a source-level contract: it never
 * renders Compose. The pure decisions run under JUnit (scripts/test-compose-assistant-jvm.js)
 * and the composables are compiled by scripts/test-compose-assistant-compile.js.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/assistant';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) return false;
        i = end + 2;
      } else {
        for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
      }
    } else if (c === "'") {
      for (i++; i < src.length && src[i] !== "'"; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if ('([{'.includes(c)) {
      stack.push(c);
    } else if (')]}'.includes(c)) {
      if (stack.pop() !== pairs[c]) return false;
    }
  }
  return stack.length === 0;
}

/** The Kotlin literal's own text: the escapes the source had are read back. */
function unescapeKt(value) {
  return value
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\$/g, '$')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');
}

const files = fs.readdirSync(path.join(ROOT, SCREEN)).filter((f) => f.endsWith('.kt'));
const kt = Object.fromEntries(files.map((f) => [f, read(`${SCREEN}/${f}`)]));
const ktAll = Object.values(kt).join('\n');
const ktCopy = kt['AssistantCopy.kt'];
const ktLogic = kt['AssistantViewLogic.kt'];
const ktScreen = kt['AssistantScreen.kt'];
const ktItems = kt['AssistantItems.kt'];
const ktParts = kt['AssistantParts.kt'];
const ktSheets = kt['AssistantSheets.kt'];

const rnScreen = read('app/(tabs)/assistant.tsx');
const rnFiles = [
  rnScreen,
  read('components/assistant/AssistantChatView.tsx'),
  read('components/assistant/Composer.tsx'),
  read('components/assistant/Message.tsx'),
  read('components/assistant/Trace.tsx'),
  read('components/assistant/WorkingRow.tsx'),
  read('components/assistant/ResultCard.tsx'),
  read('components/assistant/ProposalCard.tsx'),
  read('components/assistant/Questionnaire.tsx'),
  read('components/assistant/CapabilitiesSheet.tsx'),
  read('components/assistant/JargonSheet.tsx'),
  read('components/assistant/WhatsInside.tsx'),
  read('components/assistant/Collapsible.tsx'),
  read('utils/assistant/chatView.ts'),
  read('utils/assistant/cardMachine.ts'),
];
const rnAll = rnFiles.join('\n');
// RN writes some copy with \uXXXX escapes; compare it decoded too.
const rnDecoded = rnAll.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

// The strings with a Kotlin escape are compared decoded.
const ktDecoded = unescapeKt(ktAll);

// --- copy ---------------------------------------------------------------------------------------
console.log('Copy: the same words, the same order');

const NOTICE = [
  ['What gets sent', 'Your messages, and the torrent names, sizes and search results the Assistant looks at, go to the AI provider you choose. Your files never leave the phone.'],
  ['Your key stays here', "Your API key is kept in this phone's secure storage and only sent to that provider."],
  ['It can be wrong', 'Check the name, size and source on every card before you confirm.'],
  ['Nothing happens without your tap', 'It only suggests. Adding, removing and changing anything needs you to press Confirm.'],
  ['Your provider may charge', 'Each message uses tokens on your provider account. Maglev shows the count, not the cost.'],
];
for (const [title, body] of NOTICE) {
  check(`notice: ${title}`, rnScreen.includes(title) && rnScreen.includes(body) && ktCopy.includes(title) && ktDecoded.includes(body));
}
check(`the notice has all ${NOTICE.length} points, in order`, [...ktCopy.matchAll(/NoticePoint\(\s*\n\s*"/g)].length === NOTICE.length);

const inventory = [
  'ASSISTANT', 'Before you start', 'Only download what you have the right to.', 'I understand', 'Not now',
  'Add an API key in Settings \u2192 Assistant.', 'The Assistant is turned off. Turn it on in Settings \u2192 Assistant.',
  'Read and accept the Assistant notice in Settings \u2192 Assistant to start.',
  'What the Assistant can do', 'Clear chat', 'Clear', 'Open settings',
  'Your messages and the names of your downloads go to ', 'This chat is saved on your phone until you tap Clear.', 'What can it do?',
  'Clear this chat?', 'Messages and cards go. Downloads stay.', 'Cancel',
  'Ask about a download', 'Message', 'Send', 'Stop', 'Model: ', '. Open Assistant settings',
  'Retry', 'Steps', 'Assistant is working',
  "What's inside",
  'It can', "It can't", 'Technical details', 'Show technical details', 'Hide technical details', 'Got it',
  'Also called ', 'On your phone: ', 'Close',
  'Needs your OK', 'Name from the source', 'Assistant says', 'Sizes and space are checked by Maglev. The name comes from the source.',
  'Done.', 'Dismissed.', 'Checking\u2026', 'Working\u2026', 'Try again', 'Add from a risky source?', 'Add anyway',
  'Choose files', 'Ask about this', ', what is this?',
  'Best fit', 'Smaller', 'Best quality', 'Fits', 'Tight', 'Too big',
  'Thinking\u2026', 'Expired. Ask again for a fresh plan.',
  "What's new in movies this week?", 'Popular shows right now', 'Why is my download stuck?',
  'What does WEB-DL mean?', 'Suggest a good book to read', 'How do I download a game?',
];
const missingRn = inventory.filter((s) => !rnDecoded.includes(s));
const missingKt = inventory.filter((s) => !ktDecoded.includes(s));
check(
  `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

const CAN_DO = [
  'Find something to download and compare the copies: quality, size and how many people are sharing.',
  'Explain the words in file names, like WEB-DL or x265.',
  'Look inside a download before you add it.',
  'Check on your downloads and say why one is stuck.',
  'Get an add, pause, file choice or removal ready for you to confirm.',
  'Take you to the right screen or setting.',
];
const CANT_DO = [
  'Change anything without your tap. Every change is a card you confirm.',
  'Remember earlier chats. Leaving Maglev or tapping Clear ends the chat.',
  'Know the newest releases from memory. It searches for those.',
  "Tell you a file is safe, or what's legal where you live.",
];
check('the can-do list is the RN one, in order', CAN_DO.every((s, i) => rnAll.includes(s) && ktDecoded.includes(s) && ktCopy.indexOf(`"${s}"`) > ktCopy.indexOf('CAN_DO') && (i === 0 || ktCopy.indexOf(`"${s}"`) > ktCopy.indexOf(`"${CAN_DO[i - 1]}"`))));
check('the cannot-do list is the RN one, in order', CANT_DO.every((s, i) => rnAll.includes(s) && ktDecoded.includes(s) && (i === 0 || ktCopy.indexOf(`"${s}"`) > ktCopy.indexOf(`"${CANT_DO[i - 1]}"`))));
check('the capabilities note is the RN one', rnAll.includes('Free models are small. They can misread a question, stop early or pick the wrong result. Check every card before you confirm.') && ktDecoded.includes('Free models are small. They can misread a question, stop early or pick the wrong result. Check every card before you confirm.'));

// The other direction: every const in the copy file is a string the RN source has.
const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], unescapeKt(m[2])]);
const stray = consts.filter(([, value]) => !rnAll.includes(value));
check(`every AssistantCopy const comes from the RN source (${consts.length})${stray.length ? ' (stray: ' + stray.map((c) => c[0]).join(', ') + ')' : ''}`, stray.length === 0);
const unused = consts.filter(([name]) => (ktAll.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length < 2);
check(`every AssistantCopy const is used by the screen${unused.length ? ' (unused: ' + unused.map((c) => c[0]).join(', ') + ')' : ''}`, unused.length === 0);

// --- sections and order -------------------------------------------------------------------------
console.log('Layout: the same sections in the same order');
const order = [
  ['notice', 'NoticeScreen('],
  ['body', 'ChatBody('],
  ['composer', 'ComposerBar('],
  ['gate row', 'GateRow('],
  ['clear sheet', 'ClearChatSheet('],
  ['capabilities sheet', 'CapabilitiesSheet('],
  ['jargon sheet', 'JargonSheet('],
];
let last = -1;
let inOrder = true;
for (const [name, marker] of order) {
  const at = ktScreen.indexOf(marker);
  if (at < 0 || at < last) inOrder = false;
  if (at >= 0) last = at;
}
check(`the screen has the ${order.length} sections in the RN order`, inOrder);
const chatHeaderAt = ktScreen.search(/AssistantHeader\(\s*actions = \{/);
check('both the notice and the chat draw the header first', /private fun NoticeScreen[\s\S]{0,800}AssistantHeader\(\)/.test(ktScreen) && chatHeaderAt >= 0 && chatHeaderAt < ktScreen.indexOf('ChatBody('));
const noticeOrder = ['NOTICE_LEAD', 'NOTICE.forEach', 'NOTICE_LEGAL', 'NOTICE_ACCEPT', 'NOTICE_LATER'].map((m) => ktScreen.indexOf(m));
check('the notice keeps the RN order: lead, points, legal, actions', noticeOrder.every((at, i) => at >= 0 && (i === 0 || at > noticeOrder[i - 1])));

// --- states -------------------------------------------------------------------------------------
console.log('States: notice, gate, empty, chat, busy, error');
check('the notice is shown until warningAcceptedAt is set', /prefs\.warningAcceptedAt == null/.test(ktScreen) && /warningAcceptedAt: Date\.now\(\)/.test(rnScreen));
check('accepting the notice writes the same pref', /acceptWarning\(System\.currentTimeMillis\(\)\)/.test(ktScreen) && /update\(\{ warningAcceptedAt: Date\.now\(\) \}\)/.test(rnScreen));
check('Not now goes back to Transfers', /onLater = \{ navigation\.open\("\/"\) \}/.test(ktScreen) && /Button\(\s*AssistantCopy\.NOTICE_LATER/.test(ktScreen) && /router\.navigate\('\/'\)/.test(rnScreen));
check('every gate has its line', ['READY', 'DISABLED', 'NOT_ACCEPTED', 'NO_KEY'].every((g) => new RegExp(`ChatGate\\.${g} ->`).test(ktCopy)) && /GATE_LINE/.test(read('components/assistant/AssistantChatView.tsx')));
check('the gate with no chat is an EmptyBlock with Open settings', /!ready && chat\.items\.isEmpty\(\)[\s\S]{0,300}EmptyBlock\(/.test(ktScreen) && /primary = EmptyBlockAction\(AssistantCopy\.OPEN_SETTINGS/.test(ktScreen) && /<EmptyBlock[\s\S]{0,400}primary=\{\{ label: 'Open settings'/.test(read('components/assistant/AssistantChatView.tsx')));
check('the ready empty chat shows the suggestions and the privacy lines', /chat\.items\.isEmpty\(\)[\s\S]{0,200}EmptyChat\(/.test(ktScreen) && /SUGGESTIONS\.forEach/.test(ktScreen) && /privacyProvider\(providerName\)/.test(ktScreen));
check('the gate with a chat is the bottom row', /else if \(chat\.items\.isNotEmpty\(\)\)[\s\S]{0,120}GateRow\(/.test(ktScreen) && /items\.length > 0 \? \(/.test(read('components/assistant/AssistantChatView.tsx')));
check('the composer shows only when the gate is ready', /if \(chat\.gate == ChatGate\.READY\)[\s\S]{0,120}ComposerBar\(/.test(ktScreen));
check('the working row only shows while busy and thinking', /if \(chat\.busy\) workingLabel\(chat\.phase\)/.test(ktScreen) && /phase === 'thinking' \? 'Thinking/.test(read('utils/assistant/chatView.ts')));
check('Send becomes Stop while busy', /if \(busy\) AssistantCopy\.STOP else AssistantCopy\.SEND/.test(ktScreen) && /busy \? \(\s*<PressableScale[\s\S]{0,200}onStop/.test(read('components/assistant/Composer.tsx')));
check('the error note has its one recovery', /ErrorAction\.SETTINGS[\s\S]{0,200}OPEN_SETTINGS/.test(ktItems) && /ErrorAction\.RETRY[\s\S]{0,200}RETRY/.test(ktItems));
check('a card in flight disables its buttons', /cardWorking\(state\)/.test(ktItems) && /disabled = working/.test(ktItems));

// --- every item kind ----------------------------------------------------------------------------
console.log('Items: every kind the RN union has');
for (const kind of ['User', 'Assistant', 'Note', 'ErrorNote', 'Progress', 'Results', 'Card', 'Question', 'Link']) {
  check(`ChatItem.${kind} is handled`, new RegExp(`is ChatItem\\.${kind}\\b`).test(ktItems) || new RegExp(`is ChatItem\\.${kind}\\b`).test(ktScreen));
}
check('the RN switch covers the same kinds', ['progress', 'results', 'card', 'question', 'link'].every((k) => new RegExp(`case '${k}'`).test(read('components/assistant/AssistantChatView.tsx'))));

// --- accessibility ------------------------------------------------------------------------------
console.log('Accessibility: the same roles, labels and states');
check('the about action is labelled', /accessibilityLabel="What the Assistant can do"/.test(read('components/assistant/AssistantChatView.tsx')) && /contentDescription = AssistantCopy\.CAPABILITIES_ACTION/.test(ktScreen));
check('Clear is labelled and has a warn haptic', /accessibilityLabel="Clear chat"/.test(read('components/assistant/AssistantChatView.tsx')) && /haptic\('warn'\)/.test(read('components/assistant/AssistantChatView.tsx')) && /contentDescription = AssistantCopy\.CLEAR_CHAT/.test(ktScreen) && /haptic = CLEAR_HAPTIC/.test(ktScreen) && /MaglevHaptic\.Warn/.test(ktItems));
check('the composer field is labelled Message', /accessibilityLabel="Message"/.test(read('components/assistant/Composer.tsx')) && /accessibilityLabel = AssistantCopy\.COMPOSER_LABEL/.test(ktScreen));
check('the model chip speaks its model and where it opens', /accessibilityLabel=\{`Model: \$\{modelText\}\. Open Assistant settings`\}/.test(read('components/assistant/Composer.tsx')) && /contentDescription = AssistantCopy\.modelLabel\(modelText\)/.test(ktScreen));
check('Send and Stop are labelled', /accessibilityLabel="Send"/.test(read('components/assistant/Composer.tsx')) && /accessibilityLabel="Stop"/.test(read('components/assistant/Composer.tsx')) && /contentDescription = if \(busy\) AssistantCopy\.STOP else AssistantCopy\.SEND/.test(ktScreen));
check('the working row is one polite live region', /accessibilityLiveRegion="polite"/.test(read('components/assistant/WorkingRow.tsx')) && /clearAndSetSemantics \{[\s\S]{0,200}contentDescription = AssistantCopy\.WORKING[\s\S]{0,200}liveRegion = LiveRegionMode\.Polite/.test(ktItems));
check('a question speaks its state', /questionLabel\(question, answered\)/.test(ktItems) && /answered \? `\$\{question\} You chose \$\{answered\}\.`/.test(read('utils/assistant/chatView.ts')));
check('a card problem is a polite live region', /accessibilityRole="alert"/.test(read('components/assistant/ProposalCard.tsx')) && /liveRegion = LiveRegionMode\.Polite/.test(ktItems));
check('the steps header says the summary', /accessibilityLabel=\{`Steps\. \$\{summary\}`\}/.test(read('components/assistant/Trace.tsx')) && /accessibilityLabel = "\$\{AssistantCopy\.STEPS\}\. \$summary"/.test(ktItems));
check('the result chips are labelled as terms', /\$\{chip\.label\}, what is this\?/.test(read('components/assistant/ResultCard.tsx')) && /contentDescription = AssistantCopy\.chipLabel\(chip\.label\)/.test(ktItems));
check('terms are custom actions on the message, as in RN', /accessibilityActions/.test(read('components/assistant/JargonText.tsx')) && /customActions = actions/.test(ktParts) && /CustomAccessibilityAction/.test(ktParts));
check('a collapsible says whether it is open', /accessibilityState=\{\{ expanded: open \}\}/.test(read('components/assistant/Collapsible.tsx')) && /stateDescription = if \(open\) "Expanded" else "Collapsed"/.test(ktParts));
const targets = [
  ['the header actions', /size\(MaglevTouch\.min\)/.test(ktScreen)],
  ['the composer action', /heightIn\(min = MaglevTouch\.min\)[\s\S]{0,100}widthIn\(min = 56\.dp\)/.test(ktScreen)],
  ['the model chip', /heightIn\(min = MaglevTouch\.min\)/.test(ktScreen)],
  ['the result chips', /heightIn\(min = MaglevTouch\.min\)[\s\S]{0,200}chipLabel/.test(ktItems)],
  ['the question chips', /onAnswer[\s\S]{0,500}heightIn\(min = MaglevTouch\.min\)/.test(ktItems)],
  ['the working row', /heightIn\(min = MaglevTouch\.min\)/.test(ktItems)],
  ['a collapsible header', /heightIn\(min = MaglevTouch\.min\)/.test(ktParts)],
];
for (const [name, ok] of targets) check(`${name} is a 44 dp target`, ok);

// --- theme only, one source ----------------------------------------------------------------------
console.log('Theme only, one source of truth');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
check('no hex or rgba in the Assistant files', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)));
check('no raw Color literal', !/Color\(0x/.test(strip(ktAll)));
check('the screen keeps no chat of its own', !/mutableStateOf\(AssistantChatState|var items/.test(ktScreen) && /host\.state\.collectAsState\(\)/.test(ktScreen));
const ktUi = [ktScreen, ktItems, ktParts, ktSheets, ktCopy, ktLogic].join('\n');
check('the screen never reads the kv store', !/KvStore|ASSISTANT_PREFS_KEY|maglev\.assistant/.test(ktUi) && /AssistantPrefsStore/.test(ktScreen));
const ktPrefs = read(`${DATA}/AssistantPrefsState.kt`);
check('the prefs store reads and writes the one payload', /ASSISTANT_PREFS_KEY/.test(ktPrefs) && /read\(ASSISTANT_PREFS_KEY\)/.test(ktPrefs));
const composeData = read(`${DATA}/ComposeData.kt`);
const composeScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
check('one prefs store in the data layer', /val assistantPrefs: AssistantPrefsStore = AssistantPrefsStore\.open\(context\)/.test(composeData) && /ComposeData\.assistantPrefs/.test(composeScreens));
check('one chat host, attached by the module', /fun attachAssistant\(host: AssistantHost\)/.test(composeData) && /ComposeData\.assistantChat/.test(composeScreens));
check('the tab registers only with a host', /assistantScreens\(\)/.test(composeScreens) && /"\/assistant" to ComposeScreen/.test(composeScreens) && /assistantChat \?: return emptyMap\(\)/.test(composeScreens) && /assistantPrefs \?: return emptyMap\(\)/.test(composeScreens));
check('the route exists in the registry', /Destination\("\/assistant"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));

// --- the generated glossary ---------------------------------------------------------------------
console.log('Glossary: generated from the TS source');
const generated = kt['JargonGlossary.kt'];
check('the glossary says it is generated', /Generated from utils\/assistant\/glossary\.ts/.test(generated));
const rnGlossary = read('utils/assistant/glossary.ts');
const rnKeys = [...rnGlossary.matchAll(/^  '?([\w+]+)'?: \{/gm)].map((m) => m[1]).filter((k) => !['GLOSSARY'].includes(k));
const ktKeys = [...generated.matchAll(/^\s{8}"([^"]+)" to$/gm)].map((m) => m[1]);
check(`every TS glossary entry is in the generated file (${rnKeys.length})`, rnKeys.every((k) => ktKeys.includes(k)) && ktKeys.length === rnKeys.length, `RN ${rnKeys.length} KT ${ktKeys.length}`);
const gen = spawnSync(process.execPath, ['scripts/gen-compose-glossary.js', '--check'], { cwd: ROOT, encoding: 'utf8' });
check('the generated file is up to date (--check)', gen.status === 0, (gen.stderr || gen.stdout || '').trim());

// --- files and wiring --------------------------------------------------------------------------
console.log('Files and wiring');
for (const f of files) check(`${f}: balanced brackets`, balanced(kt[f]));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-assistant|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-assistant.js'));
check('the JVM suite runs in npm test', read('package.json').includes('node scripts/test-compose-assistant-jvm.js'));
check('the compile check runs in npm test', read('package.json').includes('node scripts/test-compose-assistant-compile.js'));

console.log('The pure contract is a JUnit test');
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/assistant/AssistantViewLogicTest.kt';
const test = fs.existsSync(path.join(ROOT, TEST)) ? read(TEST) : '';
for (const name of ['step label', 'step icon', 'step detail', 'summary', 'steps list', 'working row', "what's inside", 'inline text', 'light formatting', 'count', 'token line', 'screen target', 'spoken label', 'technical details', 'capabilities sheet', 'confirm label', 'settled card', 'announced once', "result's meta"]) {
  check(`the logic test covers ${name}`, test.includes(name));
}

console.log(failed === 0 ? '\ncompose assistant: all checks passed' : `\ncompose assistant: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
