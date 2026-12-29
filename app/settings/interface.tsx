import React, { useMemo, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { AccentName, AppearanceMode } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, accents, radius, spacing, touch, type } from '../../constants/theme';
import { PixelIcon } from '../../components/PixelIcon';
import { ListRow, PressableScale, RadioCard, SegmentedControl, Toggle } from '../../components/ui';
import { Card, Caption, ChipGroup, SettingsPage } from '../../components/settings/SettingsParts';
import { useFileNameLines, useTransferNameLines, type NameLines } from '../../utils/prefs/transfers';
import { FontStyle, TelemetryDensity } from 'maglev-engine';
import { fontFamilies, resolveFontStyle } from '../../constants/fontStyles';
import { fontStyleCopy, tabsCopy } from '../../constants/copy';
import { languageCopy } from '../../constants/languageCopy';
import { haptic, setHapticsEnabled } from '../../constants/haptics';
import { DensityThumb } from '../../components/settings/DensityThumb';
import { DensitySheet } from '../../components/settings/DensitySheet';
import { TabsSection } from '../../components/tabs/TabsSection';
import { AppIconSection } from '../../components/settings/AppIconSection';
import type { PixelIconName } from '../../components/PixelIcon';

const MODES = [
  { value: 'oled', label: settingsACopy.interface.modes.oled },
  { value: 'dim', label: settingsACopy.interface.modes.dim },
  { value: 'light', label: settingsACopy.interface.modes.light },
  { value: 'system', label: settingsACopy.interface.modes.system },
] as const;
// The row's second line and its spoken label, one pair per layout.
const DENSITY_ROW: Record<TelemetryDensity, { line: string; spoken: string }> = {
  COMPACT: settingsACopy.interface.downloadPageLayouts.compact,
  VERBOSE: settingsACopy.interface.downloadPageLayouts.detailed,
};
const ACCENTS: { name: AccentName; label: string }[] = [
  { name: 'lime', label: settingsACopy.interface.accents.lime },
  { name: 'cyan', label: settingsACopy.interface.accents.cyan },
  { name: 'pink', label: settingsACopy.interface.accents.pink },
  { name: 'orange', label: settingsACopy.interface.accents.orange },
  { name: 'violet', label: settingsACopy.interface.accents.violet },
  { name: 'blue', label: settingsACopy.interface.accents.blue },
  { name: 'amber', label: settingsACopy.interface.accents.amber },
  { name: 'mint', label: settingsACopy.interface.accents.mint },
];

// UI only: the cards read it directly and it never reaches the engine.
const TRANSFER_LINE_CHOICES: readonly { value: NameLines; label: string }[] = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 0, label: settingsACopy.interface.fullName },
];

const FONT_ICONS: Record<FontStyle, PixelIconName> = { clean: 'interface', retro: 'grid', mono: 'file' };

export default function InterfaceSettings() {
  const { settings, updateSettings } = useSettings();
  const { colors, dark } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const a = settings.appearance;
  const fontStyle = resolveFontStyle(a.fontStyle);
  const [densityOpen, setDensityOpen] = useState(false);
  const [transferNameLines, setTransferNameLines] = useTransferNameLines();
  const [fileNameLines, setFileNameLines] = useFileNameLines();
  const set = (patch: Partial<typeof a>) => updateSettings((prev) => ({ appearance: { ...prev.appearance, ...patch } }));

  return (
    <SettingsPage title={settingsACopy.interface.appearance}>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <View style={s.block}>
          <Text style={s.label}>{settingsACopy.interface.mode}</Text>
          <SegmentedControl<AppearanceMode>
            options={MODES}
            value={a.mode}
            onChange={(mode) => set({ mode })}
            accessibilityLabel={settingsACopy.interface.mode}
          />
          <Caption>{settingsACopy.interface.systemModeHint}</Caption>
        </View>
        <View style={s.block}>
          <Text style={s.label}>{settingsACopy.interface.accent}</Text>
          <View style={s.swatches} accessibilityRole="radiogroup" accessibilityLabel={settingsACopy.interface.accent}>
            {ACCENTS.map(({ name, label }) => {
              const selected = a.accent === name;
              const fill = dark ? accents[name].bright : accents[name].deep;
              return (
                <PressableScale
                  key={name}
                  onPress={() => !selected && set({ accent: name })}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ selected, checked: selected }}
                  style={s.swatchItem}
                >
                  <View style={[s.swatchRing, selected && { borderColor: colors.text }]}>
                    <View style={[s.swatch, { backgroundColor: fill }]}>
                      {selected ? <PixelIcon name="check" size={16} color={colors.onAccent} /> : null}
                    </View>
                  </View>
                  <Text style={[s.swatchLabel, selected && { color: colors.text }]}>{label}</Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        <ChipGroup
          label={languageCopy.label}
          options={languageCopy.options}
          value={a.appLanguage}
          onChange={(appLanguage) => appLanguage !== a.appLanguage && set({ appLanguage })}
          caption={languageCopy.caption}
        />
        <View style={s.block} accessibilityRole="radiogroup" accessibilityLabel={fontStyleCopy.label}>
          <Text style={s.label}>{fontStyleCopy.label}</Text>
          {fontStyleCopy.options.map((o) => {
            const fonts = fontFamilies[o.value];
            return (
              <RadioCard
                key={o.value}
                title={o.title}
                icon={FONT_ICONS[o.value]}
                selected={fontStyle === o.value}
                onPress={() => fontStyle !== o.value && set({ fontStyle: o.value })}
                accessibilityLabel={settingsACopy.interface.fontChoiceAnnouncement({ title: o.title, description: o.description })}
                description={
                  <>
                    {o.description}
                    {'\n'}
                    <Text style={{ fontFamily: fonts.mono, fontVariant: ['tabular-nums'], color: colors.text }}>
                      {fontStyleCopy.sampleName} · {fontStyleCopy.sampleSize}
                    </Text>
                  </>
                }
              />
            );
          })}
        </View>
        {/* The "Transfers" heading, then the Download page look row (the old Transfer details control is gone). */}
        <Text style={s.sectionLabel} accessibilityRole="header">
          {settingsACopy.interface.transfers}</Text>
        <ListRow
          title={settingsACopy.interface.downloadPageLook}
          subtitle={DENSITY_ROW[a.telemetryDensity].line}
          accessory={
            <View style={s.thumbWrap}>
              <DensityThumb density={a.telemetryDensity} />
              <PixelIcon name="chevron-right" size={16} color={colors.textFaint} />
            </View>
          }
          onPress={() => setDensityOpen(true)}
          accessibilityLabel={DENSITY_ROW[a.telemetryDensity].spoken}
          accessibilityHint={settingsACopy.interface.downloadPageLookHint}
          testID="download-page-row"
        />
        <ChipGroup
          label={settingsACopy.interface.transferNameLines}
          caption={settingsACopy.interface.transferNameLinesHint}
          options={TRANSFER_LINE_CHOICES}
          value={transferNameLines}
          onChange={setTransferNameLines}
          minChipWidth={touch.min}
        />
        <ChipGroup
          label={settingsACopy.interface.fileNameLines}
          caption={settingsACopy.interface.fileNameLinesHint}
          options={TRANSFER_LINE_CHOICES}
          value={fileNameLines}
          onChange={setFileNameLines}
          minChipWidth={touch.min}
        />
        <ListRow
          title={settingsACopy.interface.speedTotals}
          subtitle={settingsACopy.interface.speedTotalsHint}
          accessory={
            <Toggle
              value={a.showSpeedTotals}
              onValueChange={(showSpeedTotals) => set({ showSpeedTotals })}
              accessibilityLabel={settingsACopy.interface.speedTotals}
            />
          }
        />
        <ListRow
          title={settingsACopy.interface.swipeToPauseOrRemove}
          subtitle={settingsACopy.interface.swipeActionsHint}
          accessory={
            <Toggle
              value={a.swipeActions}
              onValueChange={(swipeActions) => set({ swipeActions })}
              accessibilityLabel={settingsACopy.interface.swipeToPauseOrRemove}
            />
          }
        />
        <ListRow
          title={settingsACopy.interface.vibration}
          accessory={
            <Toggle
              value={a.vibration}
              silent
              onValueChange={(vibration) => {
                set({ vibration });
                // The switch is silent itself so the flag is set first: turning it off never buzzes, turning it on confirms.
                setHapticsEnabled(vibration);
                if (vibration) haptic('select');
              }}
              accessibilityLabel={settingsACopy.interface.vibration}
            />
          }
        />
        <ListRow
          title={settingsACopy.interface.showFileTypeIconsInTransfers}
          accessory={
            <Toggle
              value={a.showFileIcons}
              onValueChange={(showFileIcons) => set({ showFileIcons })}
              accessibilityLabel={settingsACopy.interface.showFileTypeIconsInTransfers}
            />
          }
        />
      </Card>
      {/* Tapping a card saves at once and the sheet stays open. */}
      <DensitySheet
        visible={densityOpen}
        onClose={() => setDensityOpen(false)}
        value={a.telemetryDensity}
        onChange={(telemetryDensity) => set({ telemetryDensity })}
      />
      <Card>
        <View style={s.block}>
          <Text style={s.label}>{tabsCopy.label}</Text>
        </View>
        <TabsSection />
      </Card>
      {Platform.OS === 'android' ? (
        <Card>
          <AppIconSection />
        </Card>
      ) : null}
    </SettingsPage>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    block: { padding: spacing.lg, gap: spacing.sm },
    sectionLabel: { ...type.bodyStrong, fontSize: type.size.base, color: c.textMuted, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
    label: { ...type.bodyStrong, fontSize: type.size.base, color: c.text },
    // Two rows of four: each item is a quarter of the row, so 8 swatches fit a 360dp screen.
    thumbWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
    swatchItem: { width: '25%', alignItems: 'center', gap: spacing.xs },
    swatchLabel: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    // 44px outer target; the ring sits inside it so the swatch itself is 34px.
    swatchRing: {
      width: touch.min,
      height: touch.min,
      borderRadius: radius.md + 2, // design-exception: concentric with the 44 px swatch ring, 2 px over radius.md
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatch: { width: 34, height: 34, borderRadius: radius.md - 2, alignItems: 'center', justifyContent: 'center' }, // design-exception: swatch sits inside the 2 px ring, radius is concentric (radius.md - 2)
  });
