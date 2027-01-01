import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import type { FreeSpace } from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions, useEngineFact, type EngineTelemetryValue } from '../context/EngineContext';
import { ThemeColors, radius, spacing, type } from '../constants/theme';
import { formatBytes } from '../constants/format';
import { haptic } from '../constants/haptics';
import { storageCopy } from '../constants/copy';
import { Button, EmptyBlock, IconButton, Screen, SelectionRow } from '../components/ui';
import { removalSummary } from '../utils/transferRemoval';
import { DeleteSheet } from '../components/transfers/DeleteSheet';
import { buildFinishedRows, guardReserveOf, selectedBytes, usableFree, type FinishedRow } from '../components/transfers/freeSpace';

// As text: equal lists are then the same answer, and the screen draws only when a finished download comes, goes or changes.
const finishedRows = ({ telemetry, downloads }: EngineTelemetryValue) => JSON.stringify(buildFinishedRows(telemetry.torrents, downloads));

/**
 * Free up space: free space against the reserve, then finished
 * torrents and finished link downloads, largest first. Sizes come from the engine; an unknown one shows a dash.
 */
export default function FreeSpaceScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { getFreeSpace, removeTransfer, removeTransfers, showNotice } = useEngineActions();
  const [space, setSpace] = useState<FreeSpace | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmation, setConfirmation] = useState<{ rows: FinishedRow[]; bytes: number } | null>(null);

  // Real free space, read again whenever the list changes (a delete frees bytes).
  const finished = useEngineFact(finishedRows);
  const rows = useMemo(() => JSON.parse(finished) as FinishedRow[], [finished]);
  useEffect(() => {
    let alive = true;
    getFreeSpace()
      .then((res) => {
        if (alive) setSpace(res.ok ? res : null);
      })
      .catch(() => {
        if (alive) setSpace(null);
      });
    return () => {
      alive = false;
    };
  }, [getFreeSpace, rows.length]);

  const free = usableFree(space);
  const reserve = space ? guardReserveOf(space) : null;
  const low = free !== null && reserve !== null && free < reserve;
  useEffect(() => {
    const keys = new Set(rows.map((row) => row.key));
    setSelected((prev) => {
      const next = new Set([...prev].filter((key) => keys.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const remove = useCallback(
    async (chosen: readonly FinishedRow[], deleteFiles: boolean) => {
      setSelected(new Set());
      if (!deleteFiles) {
        removeTransfers(chosen);
        return;
      }
      let refused: string | null = null;
      const results = await Promise.all(chosen.map((row) => removeTransfer(row, true, (reason) => { refused ??= reason; })));
      const summary = removalSummary(results);
      const message = refused && chosen.length > 1 ? [summary, refused].filter(Boolean).join(' ') : refused ?? summary;
      showNotice({ message: message ?? storageCopy.removed(chosen.length), error: !!message });
    },
    [removeTransfer, removeTransfers, showNotice],
  );

  const renderRow = useCallback(
    ({ item }: { item: FinishedRow }) => {
      const on = selected.has(item.key);
      const sizeText = item.size === null ? storageCopy.unknown : formatBytes(item.size);
      return (
        <SelectionRow
          card
          checked={on}
          onChange={() => toggle(item.key)}
          accessibilityLabel={`${item.name}, ${sizeText}`}
          title={item.name}
          titleMono
          titleLines={2}
          subtitle={sizeText}
          subtitleMono
          trailing={
            /* An icon, not the full label on every row: the long label squeezed the names. The label stays for screen readers. */
            <IconButton
              icon="trash"
              accessibilityLabel={`${storageCopy.removeAction}: ${item.name}`}
              onPress={() => {
                setSelected(new Set([item.key]));
                haptic('warn');
                setConfirmation({ rows: [item], bytes: item.size ?? 0 });
              }}
            />
          }
        />
      );
    },
    [selected, toggle],
  );

  return (
    <Screen title={storageCopy.screenTitle} onBack={() => router.back()}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.summary}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{storageCopy.freeLabel}</Text>
          <Text style={[styles.statValue, low && { color: colors.danger }]}>{free === null ? storageCopy.unknown : formatBytes(free)}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{storageCopy.reserveLabel}</Text>
          <Text style={styles.statValue}>{reserve === null ? storageCopy.unknown : formatBytes(reserve)}</Text>
        </View>
      </View>
      {low ? <Text style={styles.low}>{storageCopy.pausedTitle}</Text> : null}
      {rows.length === 0 ? (
        <EmptyBlock icon="folder" title={storageCopy.emptyTitle} body={storageCopy.emptyBody} />
      ) : (
        <>
          <View style={styles.listHead}>
            <Text style={styles.listTitle}>{storageCopy.listTitle}</Text>
            <Button
              label={selected.size === rows.length ? storageCopy.selectNone : storageCopy.selectAll}
              variant="ghost"
                onPress={() => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.key)))}
            />
          </View>
          <FlatList data={rows} keyExtractor={(r) => r.key} renderItem={renderRow} extraData={selected} contentContainerStyle={styles.list} />
        </>
      )}
      {selected.size > 0 ? (
        <View style={styles.bar}>
          <Button
            label={storageCopy.removeSelected(selected.size)}
            icon="trash"
            variant="dangerFilled"
            fullWidth
            onPress={() => {
              haptic('warn');
              setConfirmation({ rows: rows.filter((row) => selected.has(row.key)), bytes: selectedBytes(rows, selected) });
            }}
          />
        </View>
      ) : null}
      <DeleteSheet
        visible={!!confirmation}
        count={confirmation?.rows.length ?? 0}
        bytes={confirmation?.bytes ?? 0}
        onClose={() => setConfirmation(null)}
        onConfirm={(deleteFiles) => {
          setConfirmation(null);
          if (confirmation?.rows.length) void remove(confirmation.rows, deleteFiles);
        }}
      />
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    summary: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    stat: { flex: 1, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
    statLabel: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    statValue: { ...type.mono, fontSize: type.size.lg, color: c.text },
    low: { ...type.body, fontSize: type.size.md, color: c.danger, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
    listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
    listTitle: { ...type.body, fontSize: type.size.sm, color: c.textMuted, flex: 1 },
    list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
    bar: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg },
  });
