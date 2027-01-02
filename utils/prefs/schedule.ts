import { useSyncExternalStore } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import Storage from 'expo-sqlite/kv-store';
import { maglevEngine } from 'maglev-engine';
import type { ScheduleConfig, ScheduleRule } from 'maglev-engine';

/** Mirrors the config Kotlin evaluates. Days are 0 = Monday through 6 = Sunday. */
const KEY = 'maglev.schedule.v1';
const MB = 1_048_576;

const words = settingsBCopy.rule;
export const DAY_LABELS = [words.weekday.mon, words.weekday.tue, words.weekday.wed, words.weekday.thu, words.weekday.fri, words.weekday.sat, words.weekday.sun] as const;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Speed presets in bytes per second. 0 means no limit in that direction. */
export const LIMIT_PRESETS: readonly { bps: number; label: string }[] = [
  { bps: 0, label: settingsBCopy.states.noLimit },
  { bps: 256 * 1024, label: words.kilobytesPerSecond({ speed: 256 }) },
  { bps: MB, label: words.megabytesPerSecond({ speed: 1 }) },
  { bps: 5 * MB, label: words.megabytesPerSecond({ speed: 5 }) },
  { bps: 10 * MB, label: words.megabytesPerSecond({ speed: 10 }) },
];

export const NIGHT_PRESET = { start: '01:00', end: '07:00' } as const;

function defaults(): ScheduleConfig {
  return { enabled: false, rules: [] };
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizeRule(x: unknown): ScheduleRule | null {
  const r = x as Partial<ScheduleRule> | null;
  if (!r || typeof r.id !== 'string' || !TIME.test(String(r.start)) || !TIME.test(String(r.end))) return null;
  const days = Array.isArray(r.days)
    ? Array.from(new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
    : [];
  const action = r.action === 'limit' ? 'limit' : 'pause';
  const rule: ScheduleRule = { id: r.id, days, start: r.start as string, end: r.end as string, action };
  if (action === 'limit') {
    rule.downBps = typeof r.downBps === 'number' && r.downBps > 0 ? Math.floor(r.downBps) : 0;
    rule.upBps = typeof r.upBps === 'number' && r.upBps > 0 ? Math.floor(r.upBps) : 0;
  }
  return rule;
}

function normalize(raw: unknown): ScheduleConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: o.enabled === true,
    rules: Array.isArray(o.rules) ? o.rules.flatMap((r) => normalizeRule(r) ?? []) : [],
  };
}

let cache: ScheduleConfig | null = null;
const listeners = new Set<() => void>();

function getSchedule(): ScheduleConfig {
  if (cache) return cache;
  let parsed: unknown = null;
  try {
    const raw = Storage.getItemSync(KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    // Storage unavailable: defaults for this session.
  }
  cache = normalize(parsed) ?? defaults();
  return cache;
}

/** Sends the current schedule to Kotlin. Failures are swallowed: the next change or app start retries. */
export async function syncScheduleToNative(): Promise<void> {
  try {
    await maglevEngine.setSchedule(getSchedule());
  } catch {
    // Native side unavailable.
  }
}

/** Saves, notifies and pushes to native. */
export function updateSchedule(change: Partial<ScheduleConfig> | ((s: ScheduleConfig) => Partial<ScheduleConfig>)): ScheduleConfig {
  const prev = getSchedule();
  const patch = typeof change === 'function' ? change(prev) : change;
  const next = normalize({ ...prev, ...patch });
  cache = next;
  try {
    Storage.setItemSync(KEY, JSON.stringify(next));
  } catch {
    // Kept in memory only.
  }
  listeners.forEach((l) => l());
  void syncScheduleToNative();
  return next;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useSchedule(): [ScheduleConfig, typeof updateSchedule] {
  const s = useSyncExternalStore(subscribe, getSchedule, getSchedule);
  return [s, updateSchedule];
}

function newRuleId(): string {
  return `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function pauseRule(start: string, end: string, days: number[] = ALL_DAYS): ScheduleRule {
  return { id: newRuleId(), days, start, end, action: 'pause' };
}

/** True when the window runs past midnight (end before start). */
export function isOvernight(r: Pick<ScheduleRule, 'start' | 'end'>): boolean {
  return r.end < r.start;
}

export function isAllDay(r: Pick<ScheduleRule, 'start' | 'end'>): boolean {
  return r.start === r.end;
}

function speedLabel(bps: number | undefined): string {
  if (!bps || bps <= 0) return settingsBCopy.states.noLimit;
  const preset = LIMIT_PRESETS.find((p) => p.bps === bps);
  if (preset) return preset.label;
  return bps >= MB
    ? words.megabytesPerSecond({ speed: +(bps / MB).toFixed(1) })
    : words.kilobytesPerSecond({ speed: Math.round(bps / 1024) });
}

/** "Limit 1 MB/s down, 256 KB/s up", or "Pause". */
export function actionLabel(r: ScheduleRule): string {
  if (r.action === 'pause') return words.pause;
  if (r.downBps && r.upBps) return words.limitBoth({ download: speedLabel(r.downBps), upload: speedLabel(r.upBps) });
  if (r.downBps) return words.limitDownload({ download: speedLabel(r.downBps) });
  if (r.upBps) return words.limitUpload({ upload: speedLabel(r.upBps) });
  return words.limitNone;
}

export function daysLabel(days: number[]): string {
  if (days.length === 7) return words.everyDay;
  if (days.length === 0) return words.noDays;
  if (days.join() === '0,1,2,3,4') return words.weekdays;
  if (days.join() === '5,6') return words.weekends;
  return days.map((d) => DAY_LABELS[d]).join(' ');
}

/** Short value for the Settings list. */
export function scheduleSummary(s: ScheduleConfig): string {
  if (!s.enabled) return settingsBCopy.states.off;
  const copy = settingsBCopy.scheduling;
  if (s.rules.length === 0) return copy.summaryEmpty;
  if (s.rules.length === 1) {
    const r = s.rules[0];
    const summary = r.action === 'pause' ? copy.summaryPause : copy.summaryLimit;
    return summary({ start: r.start, end: r.end });
  }
  return copy.summaryRules(s.rules.length);
}

export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
