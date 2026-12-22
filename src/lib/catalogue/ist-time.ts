// Admin date/time display in Asia/Kolkata (03a spec Part B §8, §9): "4:05 pm" and "22 Dec 2026, 4:05 pm". Pure.
const parts = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

function pick(iso: string): Record<string, string> | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Object.fromEntries(parts.formatToParts(d).map((p) => [p.type, p.value]));
}

/** "4:05 pm" (Asia/Kolkata). An unparsable value is returned as is. */
export function formatIstTime(iso: string): string {
  const p = pick(iso);
  return p ? `${p.hour}:${p.minute} ${(p.dayPeriod ?? '').toLowerCase()}` : iso;
}

/** "22 Dec 2026, 4:05 pm" (Asia/Kolkata). An unparsable value is returned as is. */
export function formatIstDateTime(iso: string): string {
  const p = pick(iso);
  return p ? `${p.day} ${p.month} ${p.year}, ${formatIstTime(iso)}` : iso;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // Asia/Kolkata is UTC+05:30 all year (no DST)

/** 00:00 IST of `day` plus `addDays`, as an ISO UTC instant; null when `day` is absent or not YYYY-MM-DD. */
function istMidnight(day: string | undefined, addDays: number): string | null {
  const m = day === undefined ? null : ISO_DAY.exec(day);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays);
  return new Date(utc - IST_OFFSET_MS).toISOString();
}

/**
 * Stock history date filter (03b AC-10): IST calendar days, both inclusive, sent as the half-open range
 * [from 00:00 IST, to + 1 day 00:00 IST). An absent day → null.
 */
export function istDayBounds(from?: string, to?: string): { from: string | null; to: string | null } {
  return { from: istMidnight(from, 0), to: istMidnight(to, 1) };
}
