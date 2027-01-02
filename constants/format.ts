import { formatLocale } from '../utils/i18n/locale.ts';
import { unitsCopy } from './unitsCopy.ts';

const BYTE_UNITS = ['bytes', 'kilobytes', 'megabytes', 'gigabytes', 'terabytes'] as const;
const DECIMAL_SEPARATOR = new Intl.NumberFormat(formatLocale()).formatToParts?.(1.1) // i18n-ok: decimal follows the selected app locale
  .find((part) => part.type === 'decimal')?.value ?? '.';

/** Keep the existing rounding and precision, then show the locale's decimal separator. */
function localiseDecimal(value: string): string {
  return value.replace('.', DECIMAL_SEPARATOR);
}

/** Keep the rounded amount and unit available separately when formatting a progress ratio. */
function byteParts(bytes: number): { unit: typeof BYTE_UNITS[number]; amount: string } {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 1) return { unit: 'bytes', amount: '0' };
  let i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(1024)), 0), BYTE_UNITS.length - 1);
  let val = bytes / Math.pow(1024, i);
  // A value that would print as 1024 of a unit reads as 1.0 of the next one ("1.0 GB", not "1024 MB").
  if (val >= 1023.5 && i < BYTE_UNITS.length - 1) {
    i += 1;
    val /= 1024;
  }
  // One decimal below 100 ("3.2 MB", "45.5 MB"); whole numbers from 100 up ("412 MB"), where a decimal is noise.
  return { unit: BYTE_UNITS[i], amount: val.toFixed(i === 0 || val >= 99.95 ? 0 : 1) };
}

/** Total: anything that is not a positive finite number reads as "0 B". Fractions below 1 B round to 0 B. */
export function formatBytes(bytes: number): string {
  const { unit, amount } = byteParts(bytes);
  return unitsCopy.bytes[unit]({ n: localiseDecimal(amount) });
}

/**
 * Bytes in decimal units (1 GB = 1000 MB), the way a mobile data plan counts: "312 MB", "1 GB", "4.6 GB".
 * Used for Boost, whose limit is 1000 MB to the GB; `formatBytes` counts in 1024s and would show 1 GB as "954 MB".
 */
export function formatDecimalBytes(bytes: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 1) return unitsCopy.bytes.bytes({ n: '0' });
  let i = Math.min(Math.floor(Math.log10(bytes) / 3), BYTE_UNITS.length - 1);
  let val = bytes / Math.pow(1000, i);
  if (val >= 999.5 && i < BYTE_UNITS.length - 1) {
    i += 1;
    val /= 1000;
  }
  const digits = i === 0 || val >= 99.95 ? 0 : 1;
  return unitsCopy.bytes[BYTE_UNITS[i]]({ n: localiseDecimal(val.toFixed(digits).replace(/\.0$/, '')) });
}

/**
 * A media size as people read it: "82 MB" when the size is exact (the site gave the file's real length), "~82 MB" when
 * it is an estimate (the site's rough figure, or bitrate times length, or a lossy conversion).
 */
export function sizeLabel(bytes: number, exact: boolean): string {
  const n = formatBytes(bytes);
  return exact ? n : unitsCopy.estimated({ n });
}

/**
 * The compact amount, "134/587 MB" when both sides format to the same unit and
 * "820 MB/2.1 GB" when they differ. `done` drops a trailing ".0". `approx` goes before the total ("~", a stream's estimate).
 */
export function formatCompactAmount(done: number, total: number, approx = ''): string {
  const left = byteParts(done);
  const right = byteParts(total);
  const leftAmount = localiseDecimal(left.amount.replace(/\.0$/, ''));
  const rightAmount = localiseDecimal(right.amount);
  if (left.unit === right.unit) {
    const n = unitsCopy.compactAmount({ done: leftAmount, total: rightAmount, approx });
    return unitsCopy.bytes[right.unit]({ n });
  }
  return unitsCopy.compactAmount({
    done: unitsCopy.bytes[left.unit]({ n: leftAmount }),
    total: unitsCopy.bytes[right.unit]({ n: rightAmount }),
    approx,
  });
}

/** A playlist reports bits per second. A direct media playlist can omit the rate entirely. */
export function streamBitrate(bitsPerSecond: number): string {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return unitsCopy.bitrate.unknown;
  if (bitsPerSecond < 1000) return unitsCopy.bitrate.belowKilobit;
  if (bitsPerSecond < 100000) return unitsCopy.bitrate.kilobits({ n: Math.round(bitsPerSecond / 1000) });
  return unitsCopy.bitrate.megabits({ n: localiseDecimal((bitsPerSecond / 1_000_000).toFixed(1)) });
}

/**
 * An English speed in 7-9 characters: 3 significant digits ("2.00 MB/s", "62.5 MB/s", "125 MB/s"), and the unit moves up at
 * 1000 rather than 1024 ("0.98 MB/s", never "1000 KB/s"). The status line keeps a 9-character slot for it, so the
 * amount beside it never shifts and never floats away from it. Bytes per second stay whole.
 */
export function formatSpeed(bytesPerSec: number): string {
  const b = typeof bytesPerSec === 'number' && Number.isFinite(bytesPerSec) && bytesPerSec >= 1 ? bytesPerSec : 0;
  let i = 0;
  let val = b;
  while (i < BYTE_UNITS.length - 1 && Number(val.toFixed(0)) >= 1000) {
    i += 1;
    val /= 1024;
  }
  if (i === 0) return unitsCopy.speed.bytes({ n: String(Math.round(val)) });
  // Round first, then pick the decimals from the rounded value, so 9.996 reads "10.0" and 99.96 reads "100".
  const two = val.toFixed(2);
  const one = val.toFixed(1);
  const shown = Number(two) < 10 ? two : Number(one) < 100 ? one : val.toFixed(0);
  return unitsCopy.speed[BYTE_UNITS[i]]({ n: localiseDecimal(shown) });
}

/** The torrent page's progress text: one decimal, "42.0%". Takes a fraction from 0 to 1. */
export function formatProgressPercent(fraction: number): string {
  return unitsCopy.percent({ n: localiseDecimal((fraction * 100).toFixed(1)) });
}

export function formatEta(seconds: number): string {
  if (seconds <= 0 || !isFinite(seconds)) return unitsCopy.eta.unknown;
  if (seconds < 60) return unitsCopy.eta.compactSeconds({ seconds: localiseDecimal(String(seconds)) });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return unitsCopy.eta.compactMinutesSeconds({ minutes, seconds: localiseDecimal(String(seconds % 60)) });
  }
  return unitsCopy.eta.compactHoursMinutes({ hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
