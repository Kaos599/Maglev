import { afterSheetCloses } from '../browser/FloatingSheet';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TorrentLimits } from 'maglev-engine';
import { SPEED_PRESET_MAP } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { Caption, InputSheet } from '../settings/SettingsParts';
import { SliderSetting } from '../settings/SliderSetting';
import { SPEED_STOPS, bpsToMb, formatLimitMb, mbToBps, parseMb } from '../../utils/speedLimits';
import { Sheet } from '../ui';
import { transfersCopy } from '../../constants/transfersCopy';

type Dir = 'down' | 'up';

/** How long the slider rests before its value goes to the engine: one call per drag, not one per stop crossed. */
const SEND_AFTER_MS = 400;

interface Props {
  visible: boolean;
  onClose: () => void;
  limits: TorrentLimits;
  /**
   * Applied right away, no Save button. Resolves false when the engine refused it; the sheet then shows the saved
   * value again, unless a newer value is already on its way.
   */
  onChange: (limits: TorrentLimits) => unknown;
  /** 'download' is for one link download: only a download limit, no upload field. */
  mode?: 'both' | 'download';
}

/** Overall limit from settings in bytes per second, 0 = none. */
function useGlobalLimit(dir: Dir): number {
  const { settings } = useSettings();
  const b = settings.bandwidth;
  const preset = dir === 'down' ? b.downloadPreset : b.uploadPreset;
  const custom = dir === 'down' ? b.downloadLimitBytesPerSec : b.uploadLimitBytesPerSec;
  return preset === 'CUSTOM' ? custom : SPEED_PRESET_MAP[preset];
}

const same = (a: TorrentLimits, b: TorrentLimits) => a.downBps === b.downBps && a.upBps === b.upBps;

/**
 * Per-torrent (or per-download) download and upload limits, on the same slider as Settings > Speed and sharing: MB/s
 * stops with No limit at the right end, and Custom for an exact value. The saved value stays bytes per second, 0 for
 * none. The overall limit still applies.
 */
export function SpeedLimitSheet({ visible, onClose, limits, onChange, mode = 'both' }: Props) {
  const [custom, setCustom] = useState<Dir | null>(null);
  const [moving, setMoving] = useState(false);
  const handoff = useRef<object | null>(null);
  useEffect(() => {
    if (!visible) {
      setCustom(null);
      setMoving(false);
    }
    return () => { handoff.current = null; };
  }, [visible]);
  const moveTo = (next: Dir | null) => {
    if (!visible || handoff.current) return;
    const ticket = {};
    handoff.current = ticket;
    setMoving(true);
    afterSheetCloses(() => {
      if (handoff.current !== ticket) return;
      handoff.current = null;
      setCustom(next);
      setMoving(false);
    });
  };
  const globalDown = useGlobalLimit('down');
  const globalUp = useGlobalLimit('up');

  // The picked value, held until the engine reports it. The slider moves only when its value changes, so without this
  // the thumb would wait about a second for the engine before following the finger.
  const [draft, setDraft] = useState<TorrentLimits | null>(null);
  const shown = draft ?? limits;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const queued = useRef<TorrentLimits | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Bumped when a call comes back, so a value the engine already held is let go then too.
  const [answered, setAnswered] = useState(0);

  useEffect(() => {
    if (draft && !queued.current && same(draft, limits)) setDraft(null);
  }, [draft, limits, answered]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = queued.current;
    queued.current = null;
    if (!next) return;
    const mine = ++seq.current;
    void Promise.resolve(onChangeRef.current(next)).then((ok) => {
      if (ok === false && mine === seq.current && !queued.current) setDraft(null);
      setAnswered((n) => n + 1);
    });
  }, []);

  // A drag that is still resting when the sheet closes or goes away is sent at once.
  useEffect(() => {
    if (!visible) flush();
  }, [visible, flush]);
  useEffect(() => flush, [flush]);

  const set = (dir: Dir, bps: number, now = false) => {
    const cur = shownRef.current;
    const next = dir === 'down' ? { downBps: bps, upBps: cur.upBps } : { downBps: cur.downBps, upBps: bps };
    setDraft(next);
    queued.current = next;
    if (now) {
      flush();
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SEND_AFTER_MS);
  };
  const bps = (dir: Dir) => (dir === 'down' ? shown.downBps : shown.upBps);

  return (
    <>
      <Sheet visible={visible && !moving && custom === null} onClose={onClose} title={transfersCopy.detail.speedLimit.title} subtitle={mode === 'download' ? transfersCopy.detail.speedLimit.onlyDownload : transfersCopy.detail.speedLimit.onlyTorrent}>
        <SliderSetting
          label={transfersCopy.detail.speedLimit.download}
          stops={SPEED_STOPS}
          value={bpsToMb(shown.downBps)}
          format={formatLimitMb}
          exactPosition
          onChange={(mb) => set('down', mbToBps(mb))}
          customLabel={transfersCopy.actions.custom}
          onCustom={() => moveTo('down')}
        />
        {mode !== 'download' ? (
          <SliderSetting
            label={transfersCopy.detail.speedLimit.upload}
            stops={SPEED_STOPS}
            value={bpsToMb(shown.upBps)}
            format={formatLimitMb}
            exactPosition
            onChange={(mb) => set('up', mbToBps(mb))}
            customLabel={transfersCopy.actions.custom}
            onCustom={() => moveTo('up')}
          />
        ) : null}
        {(mode === 'download' ? globalDown > 0 : globalDown > 0 || globalUp > 0) ? (
          <Caption>{transfersCopy.detail.speedLimit.overallNote}</Caption>
        ) : null}
      </Sheet>
      <InputSheet
        visible={visible && !moving && custom !== null}
        title={custom === 'up' ? transfersCopy.detail.speedLimit.customUpload : transfersCopy.detail.speedLimit.customDownload}
        subtitle={transfersCopy.detail.speedLimit.customSubtitle}
        initial={custom && bps(custom) > 0 ? String(parseFloat(bpsToMb(bps(custom)).toFixed(2))) : ''}
        unit="MB/s"
        numeric
        decimal
        validate={(raw) => (parseMb(raw) === null ? transfersCopy.limits.invalid : null)}
        onClose={() => moveTo(null)}
        onSubmit={(raw) => {
          if (handoff.current) return;
          const mb = parseMb(raw);
          if (custom && mb !== null) set(custom, mbToBps(mb), true);
          moveTo(null);
        }}
      />
    </>
  );
}
