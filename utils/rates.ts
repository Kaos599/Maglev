import { unitsCopy } from '../constants/unitsCopy.ts';

/** Time constant of the speed moving average. */
export const TAU_MS = 5000;
/** A longer gap between samples (app was in the background) resets the average. */
export const RESET_GAP_MS = 15_000;
/** Below this rate the time left is unknown. */
const MIN_ETA_BPS = 1024;

/** Exponential moving average of a rate. `prev` is null for the first sample. */
export function smoothRate(prev: number | null | undefined, sample: number, dtMs: number): number {
  const s = Number.isFinite(sample) && sample > 0 ? sample : 0;
  if (prev == null || !Number.isFinite(prev) || dtMs > RESET_GAP_MS) return s;
  if (dtMs <= 0) return prev;
  const alpha = 1 - Math.exp(-dtMs / TAU_MS);
  const next = prev + alpha * (s - prev);
  // The average never reaches 0 on its own. Below 1 B/s it reads "0 B/s" anyway, so it snaps to 0
  // and the row stops changing (and re-rendering) once the transfer is idle.
  return s === 0 && next < 1 ? 0 : next;
}

/** Seconds left, or -1 when the rate is under 1 KB/s. */
export function etaSecs(remainingBytes: number, smoothedBps: number): number {
  if (!Number.isFinite(smoothedBps) || smoothedBps < MIN_ETA_BPS) return -1;
  if (!Number.isFinite(remainingBytes) || remainingBytes <= 0) return 0;
  return Math.ceil(remainingBytes / smoothedBps);
}

const DAY = 86_400;
const HOUR_STEP_MINUTES = 5;

type Band = 'under' | 'min' | 'hour' | 'day';

function bandOf(secs: number): Band {
  if (secs < 60) return 'under';
  if (secs < 59.5 * 60) return 'min';
  if (secs < DAY) return 'hour';
  return 'day';
}

function labelFor(secs: number): string {
  switch (bandOf(secs)) {
    case 'under':
      return unitsCopy.eta.underMinute;
    case 'min':
      return unitsCopy.eta.minutes(Math.max(1, Math.round(secs / 60)));
    case 'hour': {
      const total = Math.min(DAY / 60 - HOUR_STEP_MINUTES, Math.round(secs / (HOUR_STEP_MINUTES * 60)) * HOUR_STEP_MINUTES);
      const hours = unitsCopy.eta.hours(Math.floor(total / 60));
      const m = total % 60;
      return m === 0 ? hours : unitsCopy.eta.hourMinutes({ hours, minutes: unitsCopy.eta.minutes(m) });
    }
    default:
      return unitsCopy.eta.overDay;
  }
}

/** Index the possible display labels once so hysteresis does not need to parse the translated units. */
function buildEtaLabelIndex(): Map<string, number> {
  const labels = new Map([[labelFor(30), 30], [labelFor(DAY), DAY]]);
  for (let minutes = 1; minutes < 60; minutes += 1) {
    labels.set(labelFor(minutes * 60), minutes * 60);
  }
  for (let minutes = 60; minutes < DAY / 60; minutes += HOUR_STEP_MINUTES) {
    labels.set(labelFor(minutes * 60), minutes * 60);
  }
  return labels;
}

let etaLabelIndex: Map<string, number> | undefined;

/** The number of seconds a displayed ETA stands for, or NaN when there is no ETA. */
export function etaLabelSecs(label: string): number {
  if (label === unitsCopy.eta.unknown) return NaN;
  etaLabelIndex ??= buildEtaLabelIndex();
  return etaLabelIndex.get(label) ?? NaN;
}

/**
 * Time-left label in coarse steps. Pass the label shown last time: it is kept
 * while the new value is within 10% of what it stands for and in the same step.
 */
export function formatEta(secs: number, prevLabel: string | null | undefined): string {
  if (!Number.isFinite(secs) || secs < 0) return unitsCopy.eta.unknown;
  const next = labelFor(secs);
  if (!prevLabel || prevLabel === next) return next;
  const prevSecs = etaLabelSecs(prevLabel);
  if (!Number.isFinite(prevSecs)) return next;
  if (bandOf(prevSecs) !== bandOf(secs)) return next;
  return Math.abs(secs - prevSecs) <= prevSecs * 0.1 ? prevLabel : next;
}
