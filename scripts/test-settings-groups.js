#!/usr/bin/env node
// Settings tab grouping (0.14): four titled groups, About alone, Speed and sharing, Notifications page.
const fs = require('fs');
const path = require('path');
const { readWithTitles } = require('./test-settings-regroup');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failed = 0;
const check = (name, ok) => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.log(`FAIL ${name}`);
  }
};

const index = readWithTitles('app/(tabs)/settings.tsx');
const at = (s) => index.indexOf(s);

// Group titles, in order (0.25: App, General, Finding things, Downloads, Network and power).
const titles = ['App', 'General', 'Finding things', 'Transfers', 'Network and power'];
const tpos = titles.map((t) => at(`<SectionHeader title="${t}"`));
check('all five group titles exist', tpos.every((p) => p > 0));
check('groups run App, General, Finding things, Transfers, Network and power', tpos.every((p, i) => i === 0 || p > tpos[i - 1]));

const endPos = at('</ScrollView>');
const jsx = Object.fromEntries(titles.map((t, i) => [t, index.slice(tpos[i], i + 1 < titles.length ? tpos[i + 1] : endPos)]));
const listOf = (name) => {
  const m = index.match(new RegExp(`const ${name}\\b[^=]*=([\\s\\S]*?);\\n`));
  return m ? m[1] : '';
};
const expected = {
  General: ['generalRows', ['Appearance', 'Assistant', 'Browser', 'Notifications', 'Backup and restore']],
  'Finding things': ['findRows', ['Search sources', 'Auto-download']],
  Transfers: [null, ['Adding and finishing', 'Speed and sharing', 'Storage', 'Scheduling']],
  'Network and power': ['networkRows', ['Network', 'Power']],
  App: ['appRows', ['About', 'Updates']],
};
for (const [g, [list, rows]] of Object.entries(expected)) {
  if (list) check(`${g} renders ${list}`, jsx[g].includes(`${list}.map`));
  for (const r of rows) {
    const where = list ? listOf(list) : listOf('downloadsRow') + listOf('speedRow') + listOf('scheduleRow');
    const ok = r === 'Storage' ? /<StorageRow/.test(jsx[g]) : where.includes(`title: '${r}'`);
    check(`${r} is in ${g}`, ok);
  }
}
check('Transfers renders Adding and finishing, Speed and sharing, Storage, Scheduling, Watches in order', (() => {
  const d = jsx.Transfers;
  const p = ['{...downloadsRow}', '{...speedRow}', '<StorageRow', '{...scheduleRow}', '{...watchRow}'].map((x) => d.indexOf(x));
  return p.every((x, i) => x >= 0 && (i === 0 || x > p[i - 1]));
})());
check('App group is About, Updates, then Stats, with no sections of their own', /appRows[^=]*=\s*\[\s*\{[^}]*title: 'About'[\s\S]*?title: 'Updates'/.test(index) && /<SettingsRow key=\{r\.route\} \{\.\.\.r\} \/>\s*\)\)\}\s*<StatsRow \/>/.test(index) && !/SectionHeader title="About"/.test(index));
check('NeedsAttention banners sit above the groups', at('<NeedsAttention />') > 0 && at('<NeedsAttention />') < tpos[0]);
check('Interface row is titled Appearance, route kept', /title: 'Appearance'[^}]*route: 'interface'/.test(index) && !/title: 'Interface'/.test(index));
const { settingsBCopy } = require('../constants/settingsBCopy.ts');
check('merged row shows limits and queue', settingsBCopy.settings.summary.speedAndQueue({ limits: 'Unlimited', queue: '3 at a time' }) === 'Unlimited · 3 at a time' &&
  index.includes('const summary = settingsBCopy.settings.summary;') && /value: summary\.speedAndQueue\(\{ limits, queue \}\), route: 'speed'/.test(index));
check('Notifications row uses the bell icon', /icon: 'bell', title: 'Notifications'/.test(index));
check('old Bandwidth and Torrents & queue rows are gone', !/title: 'Bandwidth'/.test(index) && !/Torrents & queue/.test(index));

// Appearance page.
const iface = readWithTitles('app/settings/interface.tsx');
check('interface.tsx page title is Appearance', /SettingsPage title="Appearance"/.test(iface));
check('interface.tsx no longer holds the notification rows', !/Finished-download alerts/.test(iface) && !/Live progress in status bar/.test(iface));

// Notifications page.
const notif = readWithTitles('app/settings/notifications.tsx');
check('notifications.tsx has both moved rows', /Finished-download alerts/.test(notif) && /Live progress in status bar/.test(notif));
check('notifications.tsx uses SettingsPage and Card', /<SettingsPage title="Notifications"/.test(notif) && /Card/.test(notif));
check('notifications.tsx keeps the API 36 gate', /Platform\.Version/.test(notif));
const notificationPreview = read('components/settings/NotificationPreview.tsx');
check('preview action labels can wrap to a new line within the illustration', /actions: \{[^}]*flexWrap: 'wrap'/.test(notificationPreview) && /action: \{[^}]*flexShrink: 1/.test(notificationPreview));
check('the preview summary title can display its entire message', /<Text style=\{s.title\}>/.test(notificationPreview));
const listRow = read('components/ui/ListRow.tsx');
check('big-download notification title opts out of the two-line cap', /title=\{copy\.bigTitle\}\s+titleNumberOfLines=\{0\}/.test(read('app/settings/notifications.tsx')) && /titleNumberOfLines = 2/.test(listRow) && /numberOfLines=\{titleNumberOfLines\}/.test(listRow));


// Speed and sharing.
const speed = readWithTitles('app/settings/speed.tsx');
check('speed.tsx renders SpeedSection under a Speed header', /<SectionHeader title="Speed"/.test(speed) && /<SpeedSection/.test(speed));
check('speed.tsx renders QueueSection under a Queue header', /<SectionHeader title="Queue"/.test(speed) && /<QueueSection/.test(speed));
check('speed section holds the limits', /Download limit/.test(readWithTitles('components/settings/SpeedSection.tsx')) && /Connections per torrent/.test(readWithTitles('components/settings/SpeedSection.tsx')));
check('queue section holds the queue', /Active downloads/.test(readWithTitles('components/settings/QueueSection.tsx')) && /Share for at most/.test(readWithTitles('components/settings/QueueSection.tsx')));
for (const f of ['bandwidth', 'queue']) {
  check(`${f}.tsx redirect page is gone (0.25)`, !fs.existsSync(path.join(root, `app/settings/${f}.tsx`)));
}

// Routes registered.
const layout = read('app/_layout.tsx');
for (const r of ['speed', 'notifications', 'interface', 'downloads']) check(`layout registers settings/${r}`, layout.includes(`name="settings/${r}"`));

// Assistant knows the new sections.
check('assistant open_screen lists speed and notifications', /'speed'/.test(read('utils/assistant/tools.ts')) && /notifications: '\/settings\/notifications'/.test(read('utils/assistant/chatView.ts')) && /speed: '\/settings\/speed'/.test(read('utils/assistant/chatView.ts')));

// No leftover copy.
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const stale = ['app', 'components', 'constants', 'utils'].flatMap(walk).filter((f) => /\.(tsx?|js)$/.test(f) && /When to download/.test(fs.readFileSync(path.join(root, f), 'utf8')));
check('no "When to download" string', stale.length === 0);

/** Both cross-fade layers are mounted. Neither may truncate progress when text grows. */
async function checkPreviewProgress() {
  const { createApp } = require('./lib/render-screen');
  const app = createApp({ stubs: {
    'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
    'components/brand/MaglevMark': { MaglevMark: () => null },
  } });
  const { NotificationPreview } = app.use('components/settings/NotificationPreview');
  const { files } = app.use('constants/copy').notificationPreviewCopy;
  const preview = (bigOwn) => app.React.createElement(NotificationPreview, { kind: 'summary', bigOwn });
  const wraps = (text) => {
    const line = app.find('Text', (props) => props.children === text);
    return line && !line.numberOfLines && line.allowFontScaling !== false;
  };
  await app.mount(preview(false));
  try {
    check('summary file names and percentages can wrap', files.slice(0, 3).every((f) => wraps(f.file + ' · ' + f.pct + '%')));
    check('individual progress and speed can wrap', files.slice(0, 2).every((f) => wraps(f.text)));
    await app.show(preview(true));
    check('the separate big download can wrap its progress and speed', wraps(files[2].text));
  } finally {
    await app.unmount();
  }
}

checkPreviewProgress().then(() => {
  console.log(failed ? `\nsettings groups: ${failed} failed` : '\nsettings groups: all passed');
  process.exitCode = failed ? 1 : 0;
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
