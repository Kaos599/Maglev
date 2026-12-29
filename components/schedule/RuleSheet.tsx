import React, { useEffect, useMemo, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScheduleRule } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { Button, ButtonPair, Chip, SegmentedControl, Sheet } from '../ui';
import { PressableScale } from '../ui/PressableScale';
import { DAY_LABELS, LIMIT_PRESETS, isAllDay, isOvernight } from '../../utils/prefs/schedule';
import { TimePickerSheet } from './TimePickerSheet';

export interface RuleSheetProps {
  visible: boolean;
  /** The rule being edited; a fresh draft for "Add rule". */
  rule: ScheduleRule;
  isNew: boolean;
  onClose: () => void;
  onSave: (rule: ScheduleRule) => void;
  onDelete?: () => void;
}

function TimeButton({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={settingsBCopy.rule.timeAccessibility({ label, time: value })}
      style={() => [styles.time]}
    >
      <Text style={styles.timeLabel}>{label}</Text>
      <Text style={styles.timeValue}>{value}</Text>
    </PressableScale>
  );
}

export function RuleSheet({ visible, rule, isNew, onClose, onSave, onDelete }: RuleSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [draft, setDraft] = useState<ScheduleRule>(rule);
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);

  useEffect(() => {
    if (visible) setDraft(rule);
  }, [visible, rule]);

  const toggleDay = (d: number) =>
    setDraft((r) => ({ ...r, days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort() }));

  const setAction = (action: 'pause' | 'limit') =>
    setDraft((r) =>
      action === 'pause'
        ? { id: r.id, days: r.days, start: r.start, end: r.end, action }
        : { ...r, action, downBps: r.downBps || LIMIT_PRESETS[2].bps, upBps: r.upBps ?? 0 },
    );

  const noDays = draft.days.length === 0;
  const noLimit = draft.action === 'limit' && !draft.downBps && !draft.upBps;
  const note = isAllDay(draft)
    ? settingsBCopy.rule.allDayExplanation
    : isOvernight(draft)
      ? settingsBCopy.rule.overnightExplanation({ start: draft.start, end: draft.end })
      : null;

  return (
    <Sheet visible={visible} onClose={onClose} title={isNew ? settingsBCopy.rule.newTitle : settingsBCopy.rule.editTitle} scroll={false}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>{settingsBCopy.rule.days}</Text>
        <View style={styles.wrap}>
          {DAY_LABELS.map((label, d) => (
            <Chip key={d} label={label} selected={draft.days.includes(d)} onPress={() => toggleDay(d)} />
          ))}
        </View>

        <Text style={styles.label}>{settingsBCopy.rule.time}</Text>
        <View style={styles.timeRow}>
          <TimeButton label={settingsBCopy.rule.from} value={draft.start} onPress={() => setPicking('start')} />
          <TimeButton label={settingsBCopy.rule.until} value={draft.end} onPress={() => setPicking('end')} />
        </View>
        {note ? <Text style={styles.note}>{note}</Text> : null}

        <Text style={styles.label}>{settingsBCopy.rule.action}</Text>
        <SegmentedControl
          accessibilityLabel={settingsBCopy.rule.actionAccessibility}
          options={[
            { value: 'pause', label: settingsBCopy.rule.pause },
            { value: 'limit', label: settingsBCopy.rule.limitSpeed },
          ]}
          value={draft.action}
          onChange={setAction}
        />

        {draft.action === 'limit' ? (
          <>
            <Text style={styles.label}>{settingsBCopy.speed.downloadLimit}</Text>
            <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={settingsBCopy.speed.downloadLimit}>
              {LIMIT_PRESETS.map((p) => (
                <Chip key={p.bps} label={p.label} role="radio" selected={(draft.downBps ?? 0) === p.bps} onPress={() => setDraft((r) => ({ ...r, downBps: p.bps }))} />
              ))}
            </View>
            <Text style={styles.label}>{settingsBCopy.speed.uploadLimit}</Text>
            <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={settingsBCopy.speed.uploadLimit}>
              {LIMIT_PRESETS.map((p) => (
                <Chip key={p.bps} label={p.label} role="radio" selected={(draft.upBps ?? 0) === p.bps} onPress={() => setDraft((r) => ({ ...r, upBps: p.bps }))} />
              ))}
            </View>
            {noLimit ? <Text style={styles.error}>{settingsBCopy.rule.limitRequired}</Text> : null}
          </>
        ) : null}
        {noDays ? <Text style={styles.error}>{settingsBCopy.rule.dayRequired}</Text> : null}

        <View style={styles.actions}>
          {onDelete && !isNew ? <Button label={settingsBCopy.rule.delete} variant="danger" fullWidth onPress={onDelete} /> : null}
          <ButtonPair>
            <Button label={settingsBCopy.actions.save} fullWidth onPress={() => onSave(draft)} disabled={noDays || noLimit} />
            <Button label={settingsBCopy.actions.cancel} variant="secondary" fullWidth onPress={onClose} />
          </ButtonPair>
        </View>
      </ScrollView>
      <TimePickerSheet
        visible={picking !== null}
        title={picking === 'start' ? settingsBCopy.rule.startTime : settingsBCopy.rule.endTime}
        value={picking === 'end' ? draft.end : draft.start}
        onClose={() => setPicking(null)}
        onSubmit={(v) => {
          setDraft((r) => (picking === 'end' ? { ...r, end: v } : { ...r, start: v }));
          setPicking(null);
        }}
      />
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    label: { ...type.body, fontSize: type.size.md, color: c.textMuted, marginTop: spacing.md, marginBottom: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    timeRow: { flexDirection: 'row', gap: spacing.md },
    time: {
      flex: 1,
      minHeight: 56,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.borderStrong,
      backgroundColor: c.bg,
      justifyContent: 'center',
    },
    timeLabel: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    timeValue: { ...type.mono, fontSize: type.size.xl, color: c.text },
    note: { ...type.body, fontSize: type.size.sm, color: c.textMuted, marginTop: spacing.sm },
    error: { ...type.body, fontSize: type.size.md, color: c.danger, marginTop: spacing.sm },
    actions: { gap: spacing.sm, marginTop: spacing.xl },
  });
