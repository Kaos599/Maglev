import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ScheduleRule } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { scheduleRuleCopy } from '../../constants/copy';
import { RuleRemoval } from '../settings/RuleRemoval';
import { haptic } from '../../constants/haptics';
import { Button, ButtonPair, Chip, Banner, SegmentedControl, Sheet, useNarrowText } from '../ui';
import { PressableScale } from '../ui/PressableScale';
import { DAY_LABELS, LIMIT_PRESETS, isAllDay, isOvernight } from '../../utils/prefs/schedule';
import { TimePicker } from './TimePicker';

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
      accessibilityLabel={`${label} time ${value}`}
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
  const narrow = useNarrowText();
  const [draft, setDraft] = useState<ScheduleRule>(rule);
  const [page, setPage] = useState<'editor' | 'start' | 'end' | 'delete'>('editor');

  useEffect(() => {
    if (visible) {
      setDraft(rule);
      setPage('editor');
    }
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
    ? 'Start and end are the same, so this runs all day.'
    : isOvernight(draft)
      ? `Runs overnight, from ${draft.start} until ${draft.end} the next morning. Days mean the day it starts.`
      : null;

  const edit = () => setPage('editor');
  const deleting = page === 'delete' && !isNew && onDelete;
  const picking = page === 'start' || page === 'end';
  const title = deleting ? 'Delete rule?' : picking ? (page === 'start' ? 'Start time' : 'End time') : isNew ? 'New rule' : 'Edit rule';

  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={onClose}
      onBack={() => {
        if (page === 'editor') return false;
        edit();
        return true;
      }}
    >
      {deleting ? (
        <RuleRemoval
          target={`${rule.start}–${rule.end} · ${rule.days.map((d) => DAY_LABELS[d]).join(', ')}`}
          onCancel={edit}
          onConfirm={deleting}
        />
      ) : picking ? (
        <TimePicker
          value={draft[page]}
          onClose={edit}
          onSubmit={(v) => {
            setDraft((r) => ({ ...r, [page]: v }));
            edit();
          }}
        />
      ) : (
        <>
          <Text style={styles.label}>Days</Text>
          <View style={styles.wrap}>
            {DAY_LABELS.map((label, d) => (
              <Chip key={label} label={label} role="checkbox" selected={draft.days.includes(d)} onPress={() => toggleDay(d)} />
            ))}
          </View>

          <Text style={styles.label}>Time</Text>
          <View style={[styles.timeRow, narrow && styles.timeStack]}>
            <TimeButton label="From" value={draft.start} onPress={() => setPage('start')} />
            <TimeButton label="Until" value={draft.end} onPress={() => setPage('end')} />
          </View>
          {note ? <Text style={styles.note}>{note}</Text> : null}

          <Text style={styles.label}>What happens</Text>
          <SegmentedControl
            accessibilityLabel="Rule action"
            options={[
              { value: 'pause', label: 'Pause' },
              { value: 'limit', label: 'Limit speed' },
            ]}
            value={draft.action}
            onChange={setAction}
          />

          {draft.action === 'limit' ? (
            <>
              <Text style={styles.label}>Download limit</Text>
              <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Download limit">
                {LIMIT_PRESETS.map((p) => (
                  <Chip key={p.bps} label={p.label} role="radio" selected={(draft.downBps ?? 0) === p.bps} onPress={() => setDraft((r) => ({ ...r, downBps: p.bps }))} />
                ))}
              </View>
              <Text style={styles.label}>Upload limit</Text>
              <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Upload limit">
                {LIMIT_PRESETS.map((p) => (
                  <Chip key={p.bps} label={p.label} role="radio" selected={(draft.upBps ?? 0) === p.bps} onPress={() => setDraft((r) => ({ ...r, upBps: p.bps }))} />
                ))}
              </View>
              {noLimit ? <Banner tone="danger" title={scheduleRuleCopy.noLimit} /> : null}
            </>
          ) : null}
          {noDays ? <Banner tone="danger" title={scheduleRuleCopy.noDays} /> : null}

          <View style={styles.actions}>
            {onDelete && !isNew ? (
              <Button label="Delete rule" variant="danger" fullWidth onPress={() => {
                haptic('warn');
                setPage('delete');
              }} />
            ) : null}
            <ButtonPair>
              <Button label="Save" guardKey="save-rule" fullWidth onPress={() => onSave(draft)} disabled={noDays || noLimit} />
              <Button label="Cancel" variant="secondary" guardKey="cancel-rule" fullWidth onPress={onClose} />
            </ButtonPair>
          </View>
        </>
      )}
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    label: { ...type.body, fontSize: type.size.md, color: c.textMuted, marginTop: spacing.md, marginBottom: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    timeRow: { flexDirection: 'row', gap: spacing.md },
    timeStack: { flexDirection: 'column' },
    time: {
      flexGrow: 1,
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
    actions: { gap: spacing.sm, marginTop: spacing.xl },
  });
