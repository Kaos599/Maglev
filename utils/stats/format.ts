/**
 * Words and numbers for the Stats screen. Pure. Sizes are binary (1 GB = 1024 MB),
 * the same as the rest of the app. Unknown stays unknown: callers show "—" for null.
 */
import { readoutCopy } from '../../constants/readoutCopy.ts';
import { unitsCopy } from '../../constants/unitsCopy.ts';
import { CATEGORY_LABELS, dayLabelOf, fullMonthName, rangeHolds, shortDateOf, spanLabelOf, type Bucket, type StatsRange } from './insights.ts';
import { mondayOf, partsOf } from './time.ts';
import { commonCopy } from '../../constants/commonCopy.ts';
import { formatDateTime, formatGroupedNumber, formatLocale, formatTime } from '../i18n/locale.ts';
export { fullMonthName } from './insights.ts';

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;
const TB = GB * 1024;

export interface Parts {
  n: string;
  before: string;
  after: string;
}

const numberFormat = new Intl.NumberFormat(formatLocale(), { useGrouping: false }); // i18n-ok: reads numeric symbols from the app locale
const decimal = numberFormat.formatToParts?.(1.1).find((part) => part.type === 'decimal')?.value ?? '.';
const digits = Array.from({ length: 10 }, (_, digit) => numberFormat.format(digit));

/** Localize already rounded digits so the precision and unit thresholds stay independent of the locale. */
function showNumber(rounded: string): string {
  return rounded.replace(/[.0-9]/g, (symbol) => symbol === '.' ? decimal : digits[Number(symbol)]);
}

const FIRST_NUMBER = '\uE000';
const SECOND_NUMBER = '\uE001';

/** Keep translated surrounding text apart from the number so the UI can give them different sizes. */
export function numberParts(n: string, message: (number: string) => string): Parts {
  const [before, ...after] = message(FIRST_NUMBER).split(FIRST_NUMBER);
  return { n, before, after: after.join(n) };
}

export const partsText = ({ n, before, after }: Parts): string => before + n + after;

type Measure = (values: { n: string }) => string;

function measure(amount: string, message: Measure): Parts {
  return numberParts(showNumber(amount), (n) => message({ n }));
}

/** "212 MB", "1.8 GB", "412 GB", "1.77 TB". */
export function sizeParts(bytes: number): Parts {
  const b = typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units = unitsCopy.bytes;
  if (b >= TB) return measure((b / TB).toFixed(2), units.terabytes);
  if (b >= 10 * GB) return measure(String(Math.round(b / GB)), units.gigabytes);
  if (b >= GB) return measure((b / GB).toFixed(1), units.gigabytes);
  if (b >= MB) return measure(String(Math.round(b / MB)), units.megabytes);
  if (b >= KB) return measure(String(Math.round(b / KB)), units.kilobytes);
  return measure(String(Math.round(b)), units.bytes);
}
export const fmtSize = (bytes: number): string => partsText(sizeParts(bytes));

const duration = readoutCopy.stats;

function wholeHours(hours: number): Parts {
  return numberParts(showNumber(String(hours)), (n) => duration.hour({ hours: n }));
}

function wholeMinutes(minutes: number): Parts {
  return numberParts(showNumber(String(minutes)), (n) => duration.minute({ minutes: n }));
}

/** Coarse time for totals: "42 s", "3 min", "2 h 5 min", "37 h". */
export function durationParts(secs: number): Parts[] {
  const s = Number.isFinite(secs) && secs > 0 ? secs : 0;
  if (s <= 0) return [wholeMinutes(0)];
  if (s >= 36000) return [wholeHours(Math.round(s / 3600))];
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    if (!m) return [wholeHours(h)];
    const text = duration.hourMinute({ hour: FIRST_NUMBER, minute: SECOND_NUMBER });
    const [before, ...parts] = text.split(/([\uE000\uE001])/);
    const result: Parts[] = [];
    for (let i = 0; i < parts.length; i += 2) {
      result.push({
        n: showNumber(String(parts[i] === FIRST_NUMBER ? h : m)),
        before: i === 0 ? before : '',
        after: parts[i + 1],
      });
    }
    return result;
  }
  if (s >= 60) return [wholeMinutes(Math.round(s / 60))];
  return [numberParts(showNumber(String(Math.round(s))), (n) => duration.second({ seconds: n }))];
}
export const fmtDuration = (secs: number): string => durationParts(secs).map(partsText).join('');

/** One download's time: "9 s", "2 min 41 s", "3 h 7 min". */
export function fmtTook(secs: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(secs) ? secs : 0));
  if (s < 60) return duration.second({ seconds: showNumber(String(s)) });
  if (s < 3600) {
    const minute = showNumber(String(Math.floor(s / 60)));
    return s % 60 ? duration.minuteSecond({ minute, second: showNumber(String(s % 60)) }) : duration.minute({ minutes: minute });
  }
  const hour = showNumber(String(Math.floor(s / 3600)));
  const m = Math.floor((s % 3600) / 60);
  return m ? duration.hourMinute({ hour, minute: showNumber(String(m)) }) : duration.hour({ hours: hour });
}

/** "13.9 MB/s"; under 1 MB/s, "412 KB/s". */
export function speedParts(bps: number): Parts {
  const b = Number.isFinite(bps) && bps > 0 ? bps : 0;
  return b >= MB ? measure((b / MB).toFixed(1), unitsCopy.speed.megabytes)
    : measure(String(Math.round(b / KB)), unitsCopy.speed.kilobytes);
}
export const fmtSpeed = (bps: number): string => partsText(speedParts(bps));

/** The top of an hour in the device's own clock style, formatted like the browser history times (12-hour or 24-hour by locale). */
export const fmtHour = (h: number): string => {
  const hour = ((Math.floor(h) % 24) + 24) % 24;
  try {
    return formatTime(new Date(2000, 0, 1, hour, 0), { hour: 'numeric', minute: '2-digit' });
  } catch {
    return `${String(hour).padStart(2, '0')}:00`;
  }
};
export const fmtDays = (n: number): string => commonCopy.stats.days(n);
export const fmtCount = (n: number): string => formatGroupedNumber(Math.round(n));
export const dayLabel = dayLabelOf;
export const shortDate = shortDateOf;
export const spanLabel = spanLabelOf;

/** One crate stands for this many finished downloads, so a picture never carries more than `cap` crates (24 by default). */
export function crateUnit(finished: number, cap = 24): number {
  return [1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => Math.ceil(finished / n) <= cap) ?? 1000;
}

/** The speedometer's top, in MB/s. */
export function gaugeMax(mbps: number): number {
  return [5, 10, 20, 40, 60, 100, 200].find((n) => mbps <= n) ?? 400;
}

const weekName = (r: StatsRange, today: number): string => {
  const mon = mondayOf(today);
  if (r.start === mon) return commonCopy.stats.thisWeek;
  if (r.start === mon - 7) return commonCopy.stats.lastWeek;
  return spanLabelOf(r.start, r.end);
};

/** The label between the range arrows: "2026", "November 2026", "This week", "Nov 2–8". */
export function rangeTitle(r: StatsRange, today: number): string {
  const p = partsOf(r.start);
  if (r.kind === 'year') return String(p.y);
  if (r.kind === 'month') return commonCopy.stats.monthTitle({ month: fullMonthName(p.m), year: p.y });
  return weekName(r, today);
}

/** "this year", "in 2025", "this month", "in October", "in October 2025", "this week", "last week", "that week". */
export function periodPhrase(r: StatsRange, today: number): string {
  const now = rangeHolds(r, today);
  const p = partsOf(r.start);
  if (r.kind === 'year') return now ? commonCopy.stats.thisYear : commonCopy.stats.inYear({ year: p.y });
  if (r.kind === 'month') {
    if (now) return commonCopy.stats.thisMonth;
    const month = fullMonthName(p.m);
    return p.y === partsOf(today).y ? commonCopy.stats.inMonth({ month }) : commonCopy.stats.inMonthOfYear({ month, year: p.y });
  }
  if (now) return commonCopy.stats.thisWeekPhrase;
  return r.start === mondayOf(today) - 7 ? commonCopy.stats.lastWeekPhrase : commonCopy.stats.thatWeek;
}

/** The line under the big total. */
export function rangeCaption(r: StatsRange, today: number): string {
  return r.kind === 'week' && rangeHolds(r, today)
    ? commonCopy.stats.downloadedThisWeek
    : commonCopy.stats.downloaded({ period: periodPhrase(r, today) });
}

export const categoryLabel = (key: string): string => CATEGORY_LABELS[key] ?? (key === 'other' ? commonCopy.stats.other : commonCopy.stats.unsorted);

const SOURCE_WORDS: Readonly<Record<string, string>> = commonCopy.stats.source;
/** Where an item came from, in plain words. Every search provider reads "search". */
export const sourceLabel = (s: string): string => SOURCE_WORDS[s] ?? commonCopy.stats.source.search;

/** The second line of the city readout. */
export function bucketReadout(b: Pick<Bucket, 'downloaded' | 'finished' | 'failed' | 'cancelled' | 'future'>): string {
  if (b.future) return commonCopy.stats.notHereYet;
  if (!(b.downloaded > 0) && !(b.finished > 0)) return commonCopy.stats.nothingDownloaded;
  const parts = [fmtSize(b.downloaded), commonCopy.stats.finished(b.finished)];
  if (b.failed) parts.push(commonCopy.stats.failed(b.failed));
  if (b.cancelled) parts.push(commonCopy.stats.canceled(b.cancelled));
  return parts.join(' · ');
}

/** A finished row's status lead: "Done in 2 min 41 s" (or "Done in under 1 s") when the engine timed it, else "Done". */
export const doneLead = (activeSecs?: number, finishedAt?: number): string =>
  (finishedAt ?? 0) > 0 ? commonCopy.stats.doneIn({ took: (activeSecs ?? 0) > 0 ? fmtTook(activeSecs!) : commonCopy.stats.underOneSecond }) : commonCopy.stats.done;

/** "Today 14:05", "Yesterday 22:03", "Nov 14 22:03". `tz` minutes east of UTC; omitted means the phone's zone. */
export function whenLabel(unixSecs: number, nowMs: number, tz?: number): string {
  const ms = unixSecs * 1000;
  const off = (t: number) => (typeof tz === 'number' ? tz : -new Date(t).getTimezoneOffset()) * 60_000;
  const d = new Date(ms + off(ms));
  const day = Math.floor((ms + off(ms)) / 86_400_000);
  const today = Math.floor((nowMs + off(nowMs)) / 86_400_000);
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  if (day === today) return commonCopy.stats.today({ time: hm });
  if (day === today - 1) return commonCopy.stats.yesterday({ time: hm });
  return `${shortDateOf(day)} ${hm}`;
}

export interface TimingInput {
  activeSecs?: number;
  finishedAt?: number;
  addedAt?: number;
  sessionBytes?: number;
  bytesWifi?: number;
  bytesMobile?: number;
  /** Torrents only. */
  seedingSecs?: number;
  uploaded?: number;
}

/**
 * What the detail screen's timing row and sheet show. Null means unknown ("—"); an item from before
 * 0.26 has no timing at all. The two parts of the strip add up to the time from added to finished.
 */
export function timingView(t: TimingInput, nowMs: number, tz?: number) {
  const active = t.activeSecs ?? 0;
  const done = (t.finishedAt ?? 0) > 0;
  const known = active > 0 || done;
  const wall = done && (t.addedAt ?? 0) > 0 ? Math.max(0, t.finishedAt! - t.addedAt!) : null;
  const span = wall != null ? Math.max(active, wall) : null;
  const avgSecs = active > 0 ? active : wall != null && wall > 0 ? wall : 0;
  const avg = avgSecs > 0 && (t.sessionBytes ?? 0) > 0 ? (t.sessionBytes ?? 0) / avgSecs : null;
  const took = active > 0 ? fmtTook(active) : done ? commonCopy.stats.underOneSecond : null;
  const wifi = t.bytesWifi ?? 0;
  const mobile = t.bytesMobile ?? 0;
  return {
    known,
    tookLabel: done ? commonCopy.stats.took : commonCopy.stats.downloadingFor,
    took,
    avg: avg != null ? fmtSpeed(avg) : null,
    added: (t.addedAt ?? 0) > 0 ? whenLabel(t.addedAt!, nowMs, tz) : null,
    finished: done ? whenLabel(t.finishedAt!, nowMs, tz) : null,
    span:
      span != null
        ? {
            total: span,
            downloading: active,
            waiting: Math.max(0, span - active),
            totalLabel: span > 0 ? fmtTook(span) : commonCopy.stats.underOneSecond,
            downloadingLabel: active > 0 ? fmtTook(active) : commonCopy.stats.underOneSecond,
            waitingLabel: fmtTook(Math.max(0, span - active)),
          }
        : null,
    network: wifi + mobile > 0 ? { wifi, mobile } : null,
    seeding: (t.seedingSecs ?? 0) > 0 ? fmtTook(t.seedingSecs!) : null,
    uploaded: t.uploaded != null && t.uploaded > 0 ? fmtSize(t.uploaded) : null,
  };
}

/** "26 Nov 2026, 14:05" in the phone's language and zone. Empty when the time is unknown (0 or less). */
export function fullWhen(unixSecs: number | undefined): string {
  if (!(unixSecs != null && unixSecs > 0)) return '';
  return formatDateTime(new Date(unixSecs * 1000), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
