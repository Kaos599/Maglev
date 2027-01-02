import React, { useEffect, useMemo, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { joinList } from '../../constants/joinedListCopy.ts';
import { StyleSheet, Text, View } from 'react-native';
import type { ScheduleRule } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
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
  const narrow = useNarrowText();
  const [draft, setDraft] = useState<ScheduleRule>(rule);
  const [page, setPage] = useState<'editor' | 'start' | 'end' | 'delete'>('editor');
  const [pendingTime, setPendingTime] = useState('');

  useEffect(() => {
    if (visible) {
      setDraft(rule);
      setPage('editor');
      setPendingTime('');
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
    ? settingsBCopy.rule.allDayExplanation
    : isOvernight(draft)
      ? settingsBCopy.rule.overnightExplanation({ start: draft.start, end: draft.end })
      : null;

  const edit = () => {
    setPendingTime('');
    setPage('editor');
  };
  const openTime = (field: 'start' | 'end') => {
    setPendingTime(draft[field]);
    setPage(field);
  };
  const deleting = page === 'delete' && !isNew && onDelete;
  const picking = page === 'start' || page === 'end';
  const timeValue = picking ? (pendingTime || draft[page]) : '';
  const title = deleting ? settingsBCopy.rule.deleteTitle
    : picking ? (page === 'start' ? settingsBCopy.rule.startTime : settingsBCopy.rule.endTime)
      : isNew ? settingsBCopy.rule.newTitle : settingsBCopy.rule.editTitle;

  const footer = deleting ? (
    <ButtonPair>
      <Button label={settingsBCopy.rule.delete} variant="dangerFilled" guardKey="delete-rule" fullWidth onPress={deleting} />
      <Button label={settingsBCopy.actions.cancel} variant="secondary" fullWidth onPress={edit} />
    </ButtonPair>
  ) : picking ? (
    <ButtonPair>
      <Button
        label={settingsBCopy.timePicker.set({ time: timeValue })}
        fullWidth
        onPress={() => {
          setDraft((r) => ({ ...r, [page]: timeValue }));
          edit();
        }}
      />
      <Button label={settingsBCopy.actions.cancel} variant="secondary" fullWidth onPress={edit} />
    </ButtonPair>
  ) : (
    <ButtonPair>
      <Button label={settingsBCopy.actions.save} guardKey="save-rule" fullWidth onPress={() => onSave(draft)} disabled={noDays || noLimit} />
      <Button label={settingsBCopy.actions.cancel} variant="secondary" guardKey="cancel-rule" fullWidth onPress={onClose} />
    </ButtonPair>
  );

  return (
    <Sheet
      visible={visible}
      title={title}
      tight={narrow}
      onClose={onClose}
      onBack={() => {
        if (page === 'editor') return false;
        edit();
        return true;
      }}
      footer={footer}
    >
      {deleting ? (
        <RuleRemoval
          target={`${rule.start}–${rule.end} · ${joinList(rule.days.map((d) => DAY_LABELS[d]))}`}
          showActions={false}
        />
      ) : picking ? (
        <TimePicker
          value={timeValue}
          onChange={setPendingTime}
        />
      ) : (
        <>
          <Text style={styles.label}>{settingsBCopy.rule.days}</Text>
          <View style={styles.wrap}>
            {DAY_LABELS.map((label, d) => (
              <Chip key={d} label={label} role="checkbox" selected={draft.days.includes(d)} onPress={() => toggleDay(d)} />
            ))}
          </View>

          <Text style={styles.label}>{settingsBCopy.rule.time}</Text>
          <View style={[styles.timeRow, narrow && styles.timeStack]}>
            <TimeButton label={settingsBCopy.rule.from} value={draft.start} onPress={() => openTime('start')} />
            <TimeButton label={settingsBCopy.rule.until} value={draft.end} onPress={() => openTime('end')} />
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
              {noLimit ? <Banner tone="danger" title={settingsBCopy.rule.limitRequired} /> : null}
            </>
          ) : null}
          {noDays ? <Banner tone="danger" title={settingsBCopy.rule.dayRequired} /> : null}

          {onDelete && !isNew ? (
            <View style={styles.actions}>
              <Button label={settingsBCopy.rule.delete} variant="danger" fullWidth onPress={() => {
                haptic('warn');
                setPage('delete');
              }} />
            </View>
          ) : null}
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
