#!/usr/bin/env node
/**
 * Parity between the shared Compose kit (ui/kit) and the React Native primitives (components/ui).
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * every RN prop has a Kotlin counterpart or a documented divergence, every Kotlin parameter maps
 * back to the RN API or is a documented Compose addition, the design tokens are the same, and each
 * control keeps the accessibility contract (role, label, state, 44 dp target, focus ring).
 *
 * It is not a replacement for a Compose UI test: it never renders anything.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}`);
  }
}

/** The text of `export interface <name> ... { ... }`, or '' when there is no such interface. */
function tsInterface(src, name) {
  const m = new RegExp(`export interface ${name}(?:<[^>]*>)?(?:\\s+extends\\s+[^{]+)?\\s*\\{`).exec(src);
  if (!m) return '';
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  return src.slice(start, i - 1);
}

/** Prop names of a TS interface body, ignoring properties of nested object types. */
function tsProps(body) {
  const names = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    const m = depth === 0 && /^([A-Za-z_$][\w$]*)\??\s*:/.exec(trimmed);
    if (m) names.push(m[1]);
    depth += (line.match(/[{[(]/g) || []).length - (line.match(/[}\])]/g) || []).length;
  }
  return names;
}

/** Parameters of a Kotlin function or class, by name. */
function kotlinParams(src, name) {
  const m = new RegExp(`(?:fun|class)\\s+(?:<[^>]*>\\s+)?${name}(?:<[^>]*>)?\\s*\\(`).exec(src);
  if (!m) return null;
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < src.length && depth > 0) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') depth--;
    i++;
  }
  const names = [];
  let nested = 0;
  for (const line of src.slice(start, i - 1).split('\n')) {
    const p = nested === 0 && /^(?:val |var )?([A-Za-z_]\w*)\s*:/.exec(line.trim());
    if (p) names.push(p[1]);
    nested += (line.match(/[({[]/g) || []).length - (line.match(/[})\]]/g) || []).length;
  }
  return names;
}

/** Whether a Kotlin parameter of a function has a default value. */
function kotlinHasDefault(src, fn, param) {
  const m = new RegExp(`(?:fun|class)\\s+(?:<[^>]*>\\s+)?${fn}(?:<[^>]*>)?\\s*\\(`).exec(src);
  if (!m) return false;
  const end = src.indexOf('\n)', m.index);
  const block = src.slice(m.index, end < 0 ? src.length : end);
  const line = block.split('\n').find((l) => new RegExp(`^\\s*${param}\\s*:`).test(l));
  return !!line && /=/.test(line.slice(line.indexOf(':')));
}

// --- prop parity ------------------------------------------------------------------------------
// missing: RN prop -> why the Compose kit has no parameter with that name (anything else must exist).
// extra: Kotlin parameter -> why it exists besides the RN props.
// tsExtra: props that come from an extended RN interface rather than the interface's own body.
const COMPONENTS = [
  {
    rn: 'PressableScale', tsFile: 'components/ui/PressableScale.tsx', tsInterface: 'PressableScaleProps', ktFile: 'Pressable.kt', ktName: 'PressableScale',
    tsExtra: ['disabled', 'onPress', 'onPressIn', 'onPressOut', 'onLongPress', 'onFocus', 'onBlur', 'focusable', 'testID', 'accessibilityLabel'],
    missing: {
      style: 'a style callback becomes the content lambda, which receives pressed',
      containerStyle: "layout lives on the caller's modifier",
      children: 'the content lambda',
      disabled: 'Compose spells it enabled (inverted)',
      pressableRef: 'a FocusRequester at the call site',
      onPressIn: 'the interaction source the kit owns',
      onPressOut: 'the interaction source the kit owns',
      onFocus: 'focusRing listens to the focus target',
      onBlur: 'focusRing listens to the focus target',
      focusable: 'clickable is focusable when enabled',
      testID: 'Modifier.testTag at the call site',
      accessibilityLabel: 'semantics at the call site (a generic pressable has no single label)',
    },
    extra: {
      modifier: 'Compose convention',
      content: 'the children, with the pressed state',
      enabled: 'the inverse of disabled',
      shape: "the ring follows the control's corners",
      role: 'semantics role of the pressable',
      selected: 'radio/tab semantics when a control is a choice',
      toggleable: 'checkbox semantics when a press toggles a value (SelectionRow)',
    },
  },
  {
    rn: 'Button', tsFile: 'components/ui/Button.tsx', tsInterface: 'ButtonProps', ktFile: 'Button.kt', ktName: 'Button',
    missing: { buttonRef: 'a FocusRequester at the call site' },
    extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'IconButton', tsFile: 'components/ui/IconButton.tsx', tsInterface: 'IconButtonProps', ktFile: 'Button.kt', ktName: 'IconButton',
    missing: { pressableRef: 'a FocusRequester at the call site' },
    extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'ListRow', tsFile: 'components/ui/ListRow.tsx', tsInterface: 'ListRowProps', ktFile: 'ListRow.kt', ktName: 'ListRow',
    missing: { pressableRef: 'a FocusRequester at the call site' },
    extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'Toggle', tsFile: 'components/ui/Toggle.tsx', tsInterface: 'ToggleProps', ktFile: 'Toggle.kt', ktName: 'Toggle',
    missing: {}, extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'Chip', tsFile: 'components/ui/Chip.tsx', tsInterface: 'ChipProps', ktFile: 'Chip.kt', ktName: 'Chip',
    missing: { pressableRef: 'a FocusRequester at the call site' },
    extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'SegmentedControl', tsFile: 'components/ui/SegmentedControl.tsx', tsInterface: 'SegmentedControlProps', ktFile: 'SegmentedControl.kt', ktName: 'SegmentedControl',
    missing: {}, extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'SegmentOption', tsFile: 'components/ui/SegmentedControl.tsx', tsInterface: 'SegmentOption', ktFile: 'SegmentedControl.kt', ktName: 'SegmentOption',
    missing: {}, extra: {},
  },
  {
    rn: 'SectionHeader', tsFile: 'components/ui/SectionHeader.tsx', tsInterface: 'SectionHeaderProps', ktFile: 'SectionHeader.kt', ktName: 'SectionHeader',
    missing: {}, extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'Banner', tsFile: 'components/ui/Banner.tsx', tsInterface: 'BannerProps', ktFile: 'Banner.kt', ktName: 'Banner',
    missing: {}, extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'ProgressBar', tsFile: 'components/ui/ProgressBar.tsx', tsInterface: 'ProgressBarProps', ktFile: 'ProgressBar.kt', ktName: 'ProgressBar',
    missing: { flow: 'FlowChevrons is its own primitive, not part of U0.4' },
    extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'EmptyBlock', tsFile: 'components/ui/EmptyBlock.tsx', tsInterface: 'EmptyBlockProps', ktFile: 'EmptyBlock.kt', ktName: 'EmptyBlock',
    missing: {}, extra: { modifier: 'Compose convention' },
  },
  {
    rn: 'EmptyBlockAction', tsFile: 'components/ui/EmptyBlock.tsx', tsInterface: 'EmptyBlockAction', ktFile: 'EmptyBlock.kt', ktName: 'EmptyBlockAction',
    missing: {}, extra: {},
  },
  {
    rn: 'Sheet', tsFile: 'components/ui/Sheet.tsx', tsInterface: 'SheetProps', ktFile: 'Sheet.kt', ktName: 'Sheet',
    missing: {
      subtitleBreakAnywhere: 'a long subtitle wraps by Compose text rules',
      stableHeight: 'the dialog measures its content each time it opens',
      hideTitle: 'the title is always drawn',
      children: 'the content lambda',
      returnFocusRef: 'the dialog returns focus to its opener',
      scroll: 'the content always scrolls',
    },
    extra: { modifier: 'Compose convention', actions: 'a footer slot the RN sheet leaves to its children', content: 'the children' },
  },
];
// SegmentTrailing has no TS interface of its own: it is the inline `trailing` object of
// SegmentOption, so it is covered by SegmentOption's prop check.

console.log('Props: every RN prop is ported or documented');
for (const c of COMPONENTS) {
  const ts = [...tsProps(tsInterface(read(c.tsFile), c.tsInterface)), ...(c.tsExtra || [])];
  const ktSrc = read(path.join(KIT, c.ktFile));
  const kt = kotlinParams(ktSrc, c.ktName);
  if (kt === null) {
    check(`${c.rn}: Kotlin ${c.ktName} exists`, false);
    continue;
  }
  const missing = ts.filter((p) => !kt.includes(p));
  const undocumented = missing.filter((p) => !c.missing[p]);
  check(
    `${c.rn}: ${ts.length} RN props, ${missing.length} without a same-named parameter, all documented${undocumented.length ? ' (undocumented: ' + undocumented.join(', ') + ')' : ''}`,
    undocumented.length === 0,
  );
  const extra = kt.filter((p) => !ts.includes(p));
  const undocumentedExtra = extra.filter((p) => !c.extra[p]);
  check(
    `${c.rn}: every extra Kotlin parameter is documented${undocumentedExtra.length ? ' (undocumented: ' + undocumentedExtra.join(', ') + ')' : ''}`,
    undocumentedExtra.length === 0,
  );
  // A divergence entry that no longer describes anything is stale documentation.
  const staleMissing = Object.keys(c.missing).filter((p) => !missing.includes(p));
  const staleExtra = Object.keys(c.extra).filter((p) => !extra.includes(p));
  check(
    `${c.rn}: the divergence table is current${staleMissing.length + staleExtra.length ? ' (stale: ' + [...staleMissing, ...staleExtra].join(', ') + ')' : ''}`,
    staleMissing.length === 0 && staleExtra.length === 0,
  );
}

console.log('TextField');
{
  const tsSrc = read('components/ui/TextField.tsx');
  const ktSrc = read(path.join(KIT, 'TextField.kt'));
  const kt = kotlinParams(ktSrc, 'TextField') || [];
  const required = ['label', 'help', 'error', 'leadingIcon', 'clearable', 'clearLabel', 'mono', 'size', 'minLines', 'maxLines', 'trailing', 'bare', 'onSurface', 'testID'];
  check(`TextField: all ${required.length} own props are Kotlin parameters`, required.every((p) => kt.includes(p)));
  check('TextField: value/onValueChange replace value/onChangeText', kt.includes('value') && kt.includes('onValueChange') && !kt.includes('onChangeText'));
  check('TextField: editable is enabled', kt.includes('enabled') && !kt.includes('editable'));
  check('TextField: the rest of TextInputProps is a documented subset (keyboard options and actions, visual transformation)', kt.includes('keyboardOptions') && kt.includes('keyboardActions') && kt.includes('visualTransformation'));
  check('TextField: clearLabel defaults to "Clear"', /clearLabel: String = "Clear"/.test(ktSrc));
  check('TextField: the error is exposed to accessibility', /errorText\?\.let \{ error\(it\) \}/.test(ktSrc));
  check('TextField: the error message is a polite live region', /liveRegion = LiveRegionMode\.Polite/.test(ktSrc));
  check('TextField: selection colour is the accent at the contrast-safe opacity', /selectionOpacity\(/.test(ktSrc) && /backgroundColor =\s*colors\.accent\.copy\(\s*alpha =\s*selectionOpacity\(/.test(ktSrc.replace(/\n\s*/g, ' ')));
  check('TextField: mono turns off autocapitalize', /KeyboardCapitalization\.None/.test(ktSrc));
  check('TextField: 44 dp minimum (48 for lg)', /MaglevTouch\.min\b/.test(ktSrc) && /MaglevTouch\.min \+ MaglevSpacing\.xs/.test(ktSrc));
  // The input is one line tall inside the box; a tap on the box's padding must still focus it.
  check('TextField: a tap anywhere in the box focuses the field', /detectTapGestures\(onTap = \{ effectiveRequester\.requestFocus\(\) \}\)/.test(ktSrc));
  check('TextField: an empty error is not invalid', /val invalid = !error\.isNullOrEmpty\(\)/.test(ktSrc));
}

console.log('Tokens');
{
  const kit = fs.readdirSync(path.join(ROOT, KIT)).filter((f) => f.endsWith('.kt'));
  const sources = Object.fromEntries(kit.map((f) => [f, read(path.join(KIT, f))]));
  const all = Object.values(sources).join('\n');
  const code = all.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  check('no hex or rgba outside the theme file', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(code));

  // Every MaglevSpacing/Radius/TypeSize/Touch role the kit names exists in the theme bridge.
  const theme = read(path.join(KIT, '../theme/MaglevTheme.kt'));
  const themeObjects = {
    MaglevSpacing: /object MaglevSpacing \{([\s\S]*?)\n\}/.exec(theme)[1].match(/val (\w+):/g).map((s) => s.slice(4, -1)),
    MaglevRadius: /object MaglevRadius \{([\s\S]*?)\n\}/.exec(theme)[1].match(/val (\w+):/g).map((s) => s.slice(4, -1)),
    MaglevTypeSize: /object MaglevTypeSize \{([\s\S]*?)\n\}/.exec(theme)[1].match(/val (\w+):/g).map((s) => s.slice(4, -1)),
    MaglevTouch: ['min'],
  };
  for (const [object, names] of Object.entries(themeObjects)) {
    const used = [...new Set([...all.matchAll(new RegExp(`${object}\\.(\\w+)`, 'g'))].map((m) => m[1]))];
    const unknown = used.filter((n) => !names.includes(n));
    check(`${object}: every role the kit uses exists (${used.length} used)${unknown.length ? ' (unknown: ' + unknown.join(', ') + ')' : ''}`, unknown.length === 0);
  }
  // Every colour role the kit reads exists in MaglevColors.
  const colorSrc = read(path.join(KIT, '../theme/MaglevColor.kt'));
  const colorBlock = /data class MaglevColors\(([\s\S]*?)\n\)/.exec(colorSrc)[1];
  const roles = [...colorBlock.matchAll(/val (\w+):/g)].map((m) => m[1]);
  const usedRoles = [...new Set([...all.matchAll(/\bcolors\.(\w+)/g)].map((m) => m[1]))];
  const unknownRoles = usedRoles.filter((r) => !roles.includes(r));
  check(`MaglevColors: every role the kit uses exists (${usedRoles.length} used)${unknownRoles.length ? ' (unknown: ' + unknownRoles.join(', ') + ')' : ''}`, unknownRoles.length === 0);

  const tokens = sources['KitTokens.kt'];
  const tsTheme = read('constants/theme.ts');
  check(`press scale is ${/pressScale: ([\d.]+)/.exec(tsTheme)[1]}`, /pressScale: Float = 0\.97f/.test(tokens));
  check('toggle geometry is 44 x 26 with an 18 dp knob and 16 dp travel', /width: Int = 44/.test(tokens) && /height: Int = 26/.test(tokens) && /knob: Int = 18/.test(tokens) && /knobOffset: Int = width - knob - pad \* 2 - 2/.test(tokens) && 44 - 18 - 4 * 2 - 2 === 16);
  const bar = sources['ProgressBar.kt'];
  check('the bar is 6 dp with a half-height radius', /height\(6\.dp\)/.test(bar) && /RoundedCornerShape\(3\.dp\)/.test(bar));

  // Every interactive primitive builds on PressableScale (press, disabled, focus ring) or draws its own ring.
  for (const [file, name] of [['Button.kt', 'Button'], ['Button.kt', 'IconButton'], ['ListRow.kt', 'ListRow'], ['Chip.kt', 'Chip'], ['SegmentedControl.kt', 'SegmentedControl'], ['SectionHeader.kt', 'SectionHeader']]) {
    const src = sources[file];
    check(`${name}: builds on PressableScale (press, disabled, focus ring)`, new RegExp(`internal fun (?:<[^>]+> )?${name}\\(`).test(src) && /PressableScale\(/.test(src));
  }
  check('Toggle: draws its own focus ring', /focusRing\(/.test(sources['Toggle.kt']));
  // Animated values are read in the draw layer: a press frame must redraw, not recompose.
  const pressable = sources['Pressable.kt'];
  check(
    'Pressable: the press amount is read in the layer',
    /pressAmount\(pressed: Boolean, enabled: Boolean\): State<Float>/.test(sources['Motion.kt']) &&
      /graphicsLayer \{[\s\S]*?amount\.value/.test(pressable) &&
      !/val amount by pressAmount/.test(pressable),
  );
  const empty = sources['EmptyBlock.kt'];
  check(
    'EmptyBlock: the entrance phases are read in the layer',
    /graphicsLayer \{[\s\S]*?val tilePhase = phase\(enter\.value/.test(empty) && /graphicsLayer \{[\s\S]*?val copyPhase = phase\(enter\.value/.test(empty),
  );
}

console.log('Accessibility contract');
{
  const toggle = read(path.join(KIT, 'Toggle.kt'));
  check('Toggle: switch role and toggleable state', /toggleable\(/.test(toggle) && /role = Role\.Switch/.test(toggle));
  check('Toggle: accessibilityLabel is required (no default)', !kotlinHasDefault(toggle, 'Toggle', 'accessibilityLabel'));
  check('Toggle: 44 dp target', /size\(MIN_TOUCH_DP\.dp\)/.test(toggle));
  // The ring belongs to the 26 dp track (RN draws it on the track Pressable), not the 44 dp box.
  const track = toggle.slice(toggle.indexOf('.width(ToggleGeometry.width.dp)'));
  check(
    'Toggle: the focus ring hugs the track, not the 44 dp box',
    /onFocusChanged \{ focused = it\.isFocused \}/.test(toggle) && /focusRing\(/.test(track.slice(0, track.indexOf('.background('))),
  );
  const button = read(path.join(KIT, 'Button.kt'));
  check('IconButton: accessibilityLabel is required (no default)', !kotlinHasDefault(button, 'IconButton', 'accessibilityLabel'));
  check('IconButton: 44 dp box', /size\(MaglevTouch\.min, MaglevTouch\.min\)/.test(button));
  check('Button: loading is announced and disables the press', /stateDescription = "Loading"/.test(button) && /enabled = !inactive/.test(button));
  check('Button: disabled dims to 0.4', /alpha\(if \(disabled\) 0\.4f/.test(button));
  check('Button: the stacked icon box only exists with an icon or loading', /if \(loading \|\| icon != null\) \{\s*Box\(Modifier\.height\(20\.dp\)/.test(button));
  const list = read(path.join(KIT, 'ListRow.kt'));
  check('ListRow: selected rows are radios', /role == RowRole\.Radio.*Role\.RadioButton/s.test(list) && /selected = if \(role == RowRole\.Radio\) selected else null/.test(list));
  check('ListRow: disabled dims to 0.4', /alpha\(if \(disabled\) 0\.4f/.test(list));
  check('ListRow: a row with an accessory is not merged', /if \(accessory == null\)/.test(list) && /mergeDescendants = true/.test(list));
  // RN dims the inner view, not the focus ring, so the alpha must sit in the content lambda.
  const listContent = list.slice(list.lastIndexOf(') { pressed ->'));
  check('ListRow: disabled dims the content to 0.4', /alpha\(if \(disabled\) 0\.4f else 1f\)/.test(listContent));
  // The row sets the label itself; a visible value left in the tree would be read after it.
  check('ListRow: the trailing value is hidden from the merged label', /weight\(0\.82f, fill = false\)\.a11yHidden\(\)/.test(list));
  const chip = read(path.join(KIT, 'Chip.kt'));
  check('Chip: radio, tab and button roles', /Role\.RadioButton/.test(chip) && /Role\.Tab/.test(chip) && /Role\.Button/.test(chip));
  const chipContent = chip.slice(chip.lastIndexOf(') { pressed ->'));
  check('Chip: disabled dims the content to 0.4', /alpha\(if \(disabled\) 0\.4f else 1f\)/.test(chipContent));
  const seg = read(path.join(KIT, 'SegmentedControl.kt'));
  check('SegmentedControl: a selectable group with radio segments', /selectableGroup\(\)/.test(seg) && /role = Role\.RadioButton/.test(seg));
  check('SegmentedControl: the wrap report is keyed by font scale too', /val labelsKey = "\$fontScale\|" \+ options\.joinToString/.test(seg));
  const section = read(path.join(KIT, 'SectionHeader.kt'));
  check('SectionHeader: the action keeps a 44 dp target', /widthIn\(min = MaglevTouch\.min\)/.test(section));
  // The trailing chevron is its own button, so it needs the name SegmentTrailing carries.
  const trailingButton = seg.slice(seg.indexOf('trailing.onPress'));
  check('SegmentedControl: the trailing chevron is named by its accessibilityLabel', /contentDescription = trailing\.accessibilityLabel/.test(trailingButton));
  const banner = read(path.join(KIT, 'Banner.kt'));
  check('Banner: assertive for danger, polite otherwise', /if \(tone == BannerTone\.Danger\) LiveRegionMode\.Assertive else LiveRegionMode\.Polite/.test(banner));
  const bar = read(path.join(KIT, 'ProgressBar.kt'));
  check('ProgressBar: a range for determinate bars, nothing when decorative', /progressBarRangeInfo = ProgressBarRangeInfo/.test(bar) && /clearAndSetSemantics \{\}/.test(bar));
  const focus = read(path.join(KIT, 'FocusRing.kt'));
  check('focus ring is 2 dp at a 2 dp gap', /FOCUS_RING_WIDTH_DP: Int = 2/.test(focus) && /FOCUS_RING_OFFSET_DP: Int = 2/.test(focus));
  const pixel = read(path.join(KIT, 'PixelIcon.kt'));
  check('PixelIcon: hard edges, like the RN crispEdges renderer', /isAntiAlias = false/.test(pixel) && /nativeCanvas\.drawPath/.test(pixel));
  const pressable = read(path.join(KIT, 'Pressable.kt'));
  check('PressableScale: its haptic is gated by the theme flag', /haptic != null && hapticsEnabled/.test(pressable) && /LocalHapticsEnabled\.current/.test(pressable));
  check('Toggle: its haptic is gated by the theme flag', /!silent && hapticsEnabled/.test(toggle) && /LocalHapticsEnabled\.current/.test(toggle));
  const sheet = read(path.join(KIT, 'Sheet.kt'));
  check('Sheet: the backdrop is a labelled Close button', /contentDescription = "Close"/.test(sheet) && /role = Role\.Button/.test(sheet));
  check('Sheet: the title is a heading', /semantics \{ heading\(\) \}/.test(sheet));
  check('Sheet: the surface eats taps without a semantics node', /detectTapGestures\(onTap = \{\}\)/.test(sheet) && !/onClick = \{\}/.test(sheet));
}

console.log('Icons');
{
  const { execFileSync } = require('child_process');
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, 'gen-compose-icons.js'), '--check'], { encoding: 'utf8' });
    check(`MaglevIcons.kt is generated from the TS set (${out.trim()})`, true);
  } catch (error) {
    check(`MaglevIcons.kt is generated from the TS set (${String(error.stdout || error.message).trim()})`, false);
  }
}

console.log(failed === 0 ? '\ncompose kit: all checks passed' : `\ncompose kit: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
