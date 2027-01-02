import React, { useEffect, useMemo, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { PixelIcon } from '../PixelIcon';
import { Banner, Button, Chip, Sheet, TextField, Toggle } from '../ui';
import { CATEGORY_LABEL, ProviderInfo, formatSeconds, methodLine } from '../search/meta';
import { Monogram } from './ProviderRow';
import type { SearchPrefs } from '../../utils/prefs/search';
import type { Category } from '../../utils/search/types';
import { banners } from '../../constants/copy';

export interface TestOutcome {
  ok: boolean;
  ms: number;
  message?: string;
}

const stripScheme = (s: string) => s.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

/** Details for one provider: test, address, categories, priority, on/off. */
export function ProviderSheet({
  provider,
  prefs,
  enabled,
  position,
  onCount,
  test,
  testing,
  onClose,
  onTest,
  onToggle,
  onMove,
  onUseFor,
  onAddress,
  onRemove,
}: {
  provider: ProviderInfo | null;
  prefs: SearchPrefs;
  enabled: boolean;
  /** 0-based index in the On list, or -1. */
  position: number;
  onCount: number;
  test?: TestOutcome;
  testing: boolean;
  onClose: () => void;
  onTest: () => void;
  onToggle: (next: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  onUseFor: (cats: Category[] | null) => void;
  /** Empty string clears the override. */
  onAddress: (value: string) => void;
  onRemove?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const id = provider?.id;
  const defaultAddr = provider ? stripScheme(provider.mirrors[0] ?? '') : '';
  const custom = !!provider?.custom;
  const current = provider ? (custom ? provider.mirrors[0] ?? '' : prefs.mirrorOverride[provider.id] ?? '') : '';
  const [address, setAddress] = useState('');

  useEffect(() => {
    setAddress(stripScheme(current) || defaultAddr);
    // Reset the field only when a different provider opens or the stored value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, current]);

  if (!provider) return <Sheet visible={false} onClose={onClose} title="" />;

  const cats = provider.categories.filter((c) => c !== 'all' && (c !== 'adult' || prefs.adult));
  const selected = prefs.useFor[provider.id] ?? cats;
  const chosen = cats.filter((c) => selected.includes(c));

  const toggleCat = (c: Category) => {
    const on = chosen.includes(c);
    if (on && chosen.length === 1) return; // at least one category stays
    const next = on ? chosen.filter((x) => x !== c) : cats.filter((x) => chosen.includes(x) || x === c);
    onUseFor(next.length === cats.length ? null : next);
  };

  const commitAddress = () => {
    const raw = address.trim();
    if (!raw || (!custom && stripScheme(raw) === defaultAddr)) {
      if (!custom) onAddress('');
      setAddress(stripScheme(current) || defaultAddr);
      return;
    }
    onAddress(/^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : `https://${raw.replace(/\/+$/, '')}`);
  };

  const done = () => {
    commitAddress();
    onClose();
  };

  const modified = !custom && !!prefs.mirrorOverride[provider.id];

  return (
    <Sheet visible onClose={done} title={provider.name} subtitle={methodLine(provider.method)} scroll={false}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {provider.unsafeReason ? <Banner tone="warning" title={banners.sources.unsafe.title} body={provider.unsafeReason} /> : null}

        <View style={styles.headRow}>
          <Monogram abbr={provider.abbr} tint={enabled} />
          <Text style={styles.headText}>{enabled ? settingsBCopy.provider.enabled : settingsBCopy.provider.disabled}</Text>
          <Toggle value={enabled} onValueChange={onToggle} disabled={!!provider.turnedOff} accessibilityLabel={settingsBCopy.provider.enableAccessibility({ name: provider.name })} />
        </View>

        <View style={styles.testRow} accessibilityLiveRegion="polite">
          {test ? (
            <PixelIcon name={test.ok ? 'check' : 'warning'} size={20} color={test.ok ? colors.success : colors.danger} />
          ) : (
            <PixelIcon name="clock" size={20} color={colors.textMuted} />
          )}
          <Text style={styles.testText}>
            {testing
              ? settingsBCopy.provider.checking
              : test
                ? test.ok
                  ? settingsBCopy.provider.answeredIn({ time: formatSeconds(test.ms) })
                  : test.message || settingsBCopy.searchProviders.didNotAnswer
                : settingsBCopy.provider.notChecked}
          </Text>
          <Button label={settingsBCopy.provider.testNow} variant="secondary" onPress={onTest} loading={testing} />
        </View>

        <View style={styles.group}>
          <TextField
            onSurface
            label={settingsBCopy.provider.address}
            value={address}
            onChangeText={setAddress}
            onBlur={commitAddress}
            mono
            keyboardType="url"
            accessibilityLabel={settingsBCopy.provider.addressAccessibility({ name: provider.name })}
          />
          <View style={styles.hintRow}>
            <Text style={styles.hint}>{settingsBCopy.provider.addressCaption}</Text>
            {modified ? (
              <Button label={settingsBCopy.provider.resetAddress} variant="ghost" onPress={() => onAddress('')} accessibilityLabel={settingsBCopy.provider.resetAddressAccessibility} />
            ) : null}
          </View>
        </View>

        {/* Up here in the page, well away from Done. */}
        {onRemove ? <Button label={settingsBCopy.provider.removeIndexer} variant="danger" onPress={onRemove} /> : null}

        {cats.length > 1 ? (
          <View style={styles.group}>
            <Text style={styles.label}>{settingsBCopy.provider.mediaKinds}</Text>
            <View style={styles.wrap}>
              {cats.map((c) => (
                <Chip key={c} label={CATEGORY_LABEL[c]} role="checkbox" selected={chosen.includes(c)} onPress={() => toggleCat(c)} />
              ))}
            </View>
          </View>
        ) : null}

        {enabled && position >= 0 ? (
          <View style={styles.group}>
            <Text style={styles.label}>{settingsBCopy.provider.priority}</Text>
            <Text style={styles.hint}>
              {settingsBCopy.provider.priorityExplanation({ position: position + 1, total: onCount })}
            </Text>
            <View style={styles.wrap}>
              <Button label={settingsBCopy.provider.moveUp} variant="secondary" onPress={() => onMove(-1)} disabled={position === 0} />
              <Button label={settingsBCopy.provider.moveDown} variant="secondary" onPress={() => onMove(1)} disabled={position === onCount - 1} />
            </View>
          </View>
        ) : null}

        <Button label={settingsBCopy.actions.done} onPress={done} fullWidth />
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    content: { gap: spacing.lg, paddingBottom: spacing.sm },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    headText: { ...type.body, flex: 1, fontSize: type.size.md, color: c.textMuted },
    testRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.bg,
    },
    testText: { ...type.body, flex: 1, fontSize: type.size.md, color: c.text },
    group: { gap: spacing.sm },
    label: { ...type.bodyStrong, fontSize: type.size.sm, color: c.textMuted },
    hintRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    hint: { ...type.body, flex: 1, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
