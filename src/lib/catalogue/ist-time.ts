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
