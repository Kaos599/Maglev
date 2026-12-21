#!/usr/bin/env node
// Cold-start window colour: the first frame must be Void, not the platform grey.
// Checks the committed Android resources against constants/theme.ts (palettes.oled.bg is the only source
// of the hex): the window and splash colours, the launch theme and the splash drawable.
// Needs Node 22.18+ (loads the TypeScript source directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, 'android/app/src/main/res', p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, 'android/app/src/main/res', p));

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

(async () => {
  const theme = await import('../constants/theme.ts');
  const voidHex = theme.palettes.oled.bg.toUpperCase();
  check('Void is the default mode background', theme.DEFAULT_MODE === 'oled' && /^#[0-9A-F]{6}$/.test(voidHex), voidHex);

  const colors = read('values/colors.xml');
  const color = (name) => {
    const m = new RegExp(`<color name="${name}">([^<]+)</color>`).exec(colors);
    return m && m[1].toUpperCase();
  };
  check('the window background is Void', color('maglev_window_background') === voidHex, color('maglev_window_background'));
  check('the launcher tile is the deep teal of AGENTS.md', color('iconBackground') === '#0B2A30', color('iconBackground'));
  check('no other colours are hand-written', (colors.match(/<color /g) || []).length === 2);

  const styles = read('values/styles.xml');
  const item = (xml, style, name) => {
    const block = new RegExp(`<style name="${style}"[^>]*>([\\s\\S]*?)</style>`).exec(xml);
    const m = block && new RegExp(`<item name="${name}">([^<]+)</item>`).exec(block[1]);
    return m && m[1];
  };
  check('AppTheme draws Void behind React', item(styles, 'AppTheme', 'android:windowBackground') === '@color/maglev_window_background');
  check('the launch theme shows the splash drawable', item(styles, 'Theme.Maglev.Splash', 'android:windowBackground') === '@drawable/maglev_splash');
  check('the launch theme keeps the system bars Void', item(styles, 'Theme.Maglev.Splash', 'android:statusBarColor') === '@color/maglev_window_background' && item(styles, 'Theme.Maglev.Splash', 'android:navigationBarColor') === '@color/maglev_window_background');
  check('styles.xml has no hex literal of its own', !/#[0-9A-Fa-f]{6}\b/.test(styles));

  const splash = read('drawable/maglev_splash.xml');
  check('the splash is Void plus the mark', /<item android:drawable="@color\/maglev_window_background"/.test(splash) && /android:src="@drawable\/splashscreen_logo"/.test(splash));
  check('the splash mark is 160dp wide and centered', /android:width="160dp"/.test(splash) && /android:height="160dp"/.test(splash) && /android:gravity="center"/.test(splash));
  check('the splash mark exists in every density', ['hdpi', 'mdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].every((d) => exists(`drawable-${d}/splashscreen_logo.png`)));

  const v31 = read('values-v31/styles.xml');
  check('Android 12+ system splash background is Void', item(v31, 'Theme.Maglev.Splash', 'android:windowSplashScreenBackground') === '@color/maglev_window_background');
  check('Android 12+ system splash icon is the mark', item(v31, 'Theme.Maglev.Splash', 'android:windowSplashScreenAnimatedIcon') === '@drawable/splashscreen_logo');
  check('Android 12+ keeps the drawable window background', item(v31, 'Theme.Maglev.Splash', 'android:windowBackground') === '@drawable/maglev_splash');

  const activity = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/maglev/MainActivity.kt'), 'utf8');
  check('MainActivity leaves the splash theme for AppTheme before the window is built', /setTheme\(R\.style\.AppTheme\)[\s\S]{0,400}?super\.onCreate\(null\)/.test(activity));

  console.log(failed ? `\n${failed} check(s) failed` : '\nwindow background checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
