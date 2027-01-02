/**
 * The detail screen's timing: one full-width row, "Took" (or "Downloading for") and "Avg download",
 * that opens the Timing sheet. While no timing is known yet it reads "—" and has no chevron. The sheet adds only what the row does not
 * show: when it was added and finished, where that time went, the network split and seeding. Rows with nothing to say
 * are left out.
 */
import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { fmtSize, timingView, type TimingInput } from '../../utils/stats/format';
import { PixelIcon } from '../PixelIcon';
import { PressableScale, Sheet, useNarrowText } from '../ui';
import { timeRowsCopy } from '../../constants/copy';
import { joinList } from '../../constants/joinedListCopy';
import { transfersCopy } from '../../constants/transfersCopy';

/**
 * `onOpen`: open the Timing sheet somewhere else (a host that is itself a sheet shows it as its own step, with
 * `TimingDetails`). Without it the row opens its own sheet.
 */
export function TimingRow({ timing, onOpen }: { timing: TimingInput; onOpen?: () => void }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Android stores 1.3 as a float32 (1.2999999), so the comparison leaves a little room below 1.3.
  const stack = fontScale >= 1.29;
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const ref = useRef<any>(null);
  const v = timingView(timing, Date.now());
  const cellItems = (
    <>
      <View style={stack ? s.cellBoxStacked : s.cellBox}>
        <Text style={s.k}>{v.tookLabel}</Text>
        <Text style={s.v} numberOfLines={stack ? undefined : 1}>
          {v.took ?? '—'}
        </Text>
      </View>
      <View style={stack ? s.cellBoxStacked : s.cellBox}>
        <Text style={s.k}>{transfersCopy.detailRows.avgDownload}</Text>
        <Text style={s.v} numberOfLines={stack ? undefined : 1}>
          {v.avg ?? '—'}
        </Text>
      </View>
    </>
  );
  const cells = stack ? <View style={s.cellsStacked}>{cellItems}</View> : cellItems;
  const label = transfersCopy.timing.summary({
    durationLabel: v.tookLabel.toLowerCase(),
    duration: v.took ?? transfersCopy.timing.unknown,
    speed: v.avg ?? transfersCopy.timing.unknown,
  });
  if (!v.known) {
    return (
      <View style={[s.row, s.box]} accessible accessibilityLabel={label}>
        {cells}
        <View style={s.chev} />
      </View>
    );
  }
  return (
    <>
      <PressableScale
        pressableRef={ref}
        onPress={() => (onOpen ? onOpen() : setOpen(true))}
        style={[s.row, s.box]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={transfersCopy.detailRows.opensDetails}
      >
        {cells}
        <View style={s.chev}>
          <PixelIcon name="chevron-right" size={20} color={colors.textMuted} />
        </View>
      </PressableScale>
      {onOpen ? null : (
        <Sheet visible={open} onClose={() => setOpen(false)} title={transfersCopy.detailRows.timing} returnFocusRef={ref}>
          <TimingDetails timing={timing} />
        </Sheet>
      )}
    </>
  );
}

/** The Timing sheet's rows. Rows with nothing to say are left out. */
function TimingDetails({ timing }: { timing: TimingInput }) {
  const { colors } = useTheme();
  const narrow = useNarrowText();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const v = timingView(timing, Date.now());
  return (
    <>
      {v.added ? <Row k={transfersCopy.timing.added} v={v.added} s={s} narrow={narrow} first /> : null}
      {v.finished ? <Row k={timeRowsCopy.finished} v={v.finished} s={s} narrow={narrow} /> : null}
      {v.span ? (
        <Strip
          s={s}
          narrow={narrow}
          title={transfersCopy.detailRows.fromTo}
          total={v.span.totalLabel}
          parts={[
            { id: 'downloading', label: transfersCopy.status.downloading, value: v.span.downloadingLabel, n: v.span.total === 0 ? 1 : v.span.downloading, color: colors.download },
            { id: 'waiting', label: transfersCopy.detailRows.waiting, value: v.span.waitingLabel, n: v.span.waiting, color: colors.borderStrong },
          ]}
        />
      ) : null}
      {v.network ? (
        <Strip
          s={s}
          narrow={narrow}
          title={transfersCopy.fileActions.network}
          total={fmtSize(v.network.wifi + v.network.mobile)}
          parts={[
            { id: 'wifi', label: transfersCopy.timing.wifi, value: fmtSize(v.network.wifi), n: v.network.wifi, color: colors.download },
            { id: 'mobile', label: transfersCopy.timing.mobile, value: fmtSize(v.network.mobile), n: v.network.mobile, color: colors.borderStrong },
          ]}
        />
      ) : null}
      {v.seeding ? <Row k={transfersCopy.timing.seeding} v={v.seeding} s={s} narrow={narrow} /> : null}
      {v.uploaded ? <Row k={transfersCopy.timing.uploaded} v={v.uploaded} s={s} narrow={narrow} /> : null}
    </>
  );
}

type S = ReturnType<typeof makeStyles>;

function Row({ k, v, s, narrow, first }: { k: string; v: string; s: S; narrow: boolean; first?: boolean }) {
  return (
    <View style={[s.trow, narrow && s.trowStacked, first && s.first]} accessible accessibilityLabel={transfersCopy.timing.row({ label: k, value: v })}>
      <Text style={s.tl}>{k}</Text>
      <Text style={[s.tv, narrow && s.tvStacked]}>{v}</Text>
    </View>
  );
}

function Strip({ s, narrow, title, total, parts }: { s: S; narrow: boolean; title: string; total: string; parts: { id: string; label: string; value: string; n: number; color: string }[] }) {
  return (
    <View style={s.strip} accessible accessibilityLabel={transfersCopy.timing.breakdown({ title, total, parts: joinList(parts.map(({ label, value }) => transfersCopy.timing.row({ label, value }))) })}>
      <View style={[s.hd, narrow && s.hdStacked]}>
        <Text style={s.tl}>{title}</Text>
        <Text style={s.hv}>{total}</Text>
      </View>
      <View style={s.lane}>
        {parts.map((p) => (p.n > 0 ? <View key={p.id} style={[s.seg, { flex: p.n, backgroundColor: p.color }]} /> : null))}
      </View>
      <View style={[s.keys, narrow && s.keysStacked]}>
        {parts.map((p) => (
          <View key={p.id} style={[s.key, narrow && s.keyStacked]}>
            <View style={[s.sw, narrow && s.swStacked, { backgroundColor: p.color }]} />
            {narrow ? (
              <View style={s.keyBody}>
                <Text style={s.kt}>{p.label}</Text>
                <Text style={s.kv}>{p.value}</Text>
              </View>
            ) : (
              <>
                <Text style={s.kt}>{p.label}</Text>
                <Text style={s.kv}>{p.value}</Text>
              </>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    box: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.md, paddingHorizontal: spacing.md },
    cellBox: { flex: 1, minWidth: 0 },
    cellsStacked: { flex: 1, minWidth: 0, gap: spacing.sm },
    cellBoxStacked: { minWidth: 0 },
    chev: { width: 20 },
    k: { ...type.body, fontSize: type.size.xs, color: c.textMuted, marginBottom: 2 },
    v: { ...type.monoBold, fontSize: type.size.md, color: c.text },
    trow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: c.border },
    trowStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', gap: spacing.xs },
    first: { borderTopWidth: 0 },
    tl: { ...type.body, fontSize: type.size.md, color: c.textMuted, flexShrink: 1 },
    tv: { ...type.mono, fontSize: type.size.base, color: c.text, flexShrink: 1, textAlign: 'right' },
    tvStacked: { textAlign: 'left' },
    strip: { paddingVertical: spacing.md, gap: spacing.md, borderTopWidth: 1, borderTopColor: c.border },
    hd: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    hdStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing.xs },
    hv: { ...type.mono, fontSize: type.size.md, color: c.text, flexShrink: 1 },
    lane: { height: 10, flexDirection: 'row', gap: 2 },
    seg: { height: 10, borderRadius: 2 },
    keys: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm },
    keysStacked: { flexDirection: 'column', gap: spacing.sm },
    key: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1, minWidth: 0 },
    keyStacked: { alignItems: 'flex-start', gap: spacing.sm },
    keyBody: { flex: 1, minWidth: 0, gap: spacing.xs },
    sw: { width: 8, height: 8, borderRadius: 2, flexShrink: 0 },
    swStacked: { marginTop: spacing.xs },
    kt: { ...type.body, fontSize: type.size.sm, color: c.textMuted, flexShrink: 1 },
    kv: { ...type.mono, fontSize: type.size.sm, color: c.text, flexShrink: 1 },
  });
