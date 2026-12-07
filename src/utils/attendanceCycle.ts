const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, monthIndexZeroBased: number, day: number): string {
  return `${year}-${pad2(monthIndexZeroBased + 1)}-${pad2(day)}`;
}

/**
 * Given an ISO date (YYYY-MM-DD), returns the active 20th-to-20th attendance
 * cycle month (YYYY-MM).
 *
 * Example:
 * - 2026-04-20 -> 2026-05 (cycle 20 Apr 2026 – 20 May 2026)
 * - 2026-05-19 -> 2026-05 (cycle 20 Apr 2026 – 20 May 2026)
 * - 2026-05-20 -> 2026-05 (cycle 20 Apr 2026 – 20 May 2026)
 * - 2026-05-21 -> 2026-06 (cycle 20 May 2026 – 20 Jun 2026)
 */
export function getCycleMonthForDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    if (d > 20) {
      const next = new Date(Date.UTC(y, m, 1));
      return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}`;
    }
    return `${y}-${pad2(m)}`;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (day > 20) {
    const next = new Date(Date.UTC(year, month, 1));
    return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}`;
  }
  return `${year}-${pad2(month)}`;
}

export interface AttendanceCycleRange {
  cycleMonth: string;
  startDate: string;
  endDate: string;
  days: string[];
  totalDays: number;
  rangeLabel: string;
  shortRangeLabel: string;
}

/**
 * Computes the 20th-of-previous-month to 20th-of-selected-month cycle for a
 * given YYYY-MM month key.
 *
 * Example:
 * `2026-05` -> `2026-04-20` through `2026-05-20` inclusive.
 * `2026-01` -> `2025-12-20` through `2026-01-20` inclusive.
 */
export function getAttendanceCycleRange(cycleMonth: string): AttendanceCycleRange {
  const fallback = getCycleMonthForDate(new Date().toISOString().slice(0, 10));
  const safeMonth = /^\d{4}-\d{2}$/.test((cycleMonth || '').trim())
    ? cycleMonth.trim()
    : fallback;
  const [yStr, mStr] = safeMonth.split('-');
  const endYear = Number(yStr);
  const endMonthIndex = Number(mStr) - 1;

  const startDateObj = new Date(Date.UTC(endYear, endMonthIndex - 1, 20));
  const endDateObj = new Date(Date.UTC(endYear, endMonthIndex, 20));

  const startYear = startDateObj.getUTCFullYear();
  const startMonthIndex = startDateObj.getUTCMonth();

  const days: string[] = [];
  const cursor = new Date(startDateObj.getTime());
  while (cursor.getTime() <= endDateObj.getTime()) {
    days.push(
      toIsoDate(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate())
    );
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const startDate = toIsoDate(startYear, startMonthIndex, 20);
  const endDate = toIsoDate(endYear, endMonthIndex, 20);
  const startMonthShort = SHORT_MONTHS[startMonthIndex] ?? '';
  const endMonthShort = SHORT_MONTHS[endMonthIndex] ?? '';

  const rangeLabel =
    startYear === endYear
      ? `20 ${startMonthShort} – 20 ${endMonthShort} ${endYear}`
      : `20 ${startMonthShort} ${startYear} – 20 ${endMonthShort} ${endYear}`;
  const shortRangeLabel = `20 ${startMonthShort} – 20 ${endMonthShort}`;

  return {
    cycleMonth: safeMonth,
    startDate,
    endDate,
    days,
    totalDays: days.length,
    rangeLabel,
    shortRangeLabel,
  };
}

/**
 * Checks whether an ISO date (YYYY-MM-DD) falls inside the 20th-to-20th cycle
 * for the given YYYY-MM cycleMonth.
 */
export function isDateInAttendanceCycle(isoDate: string, cycleMonth: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((isoDate || '').trim())) return false;
  const { startDate, endDate } = getAttendanceCycleRange(cycleMonth);
  return isoDate >= startDate && isoDate <= endDate;
}

export function formatDayBoxParts(isoDate: string): {
  dayNum: string;
  monthShort: string;
  weekdayShort: string;
} {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  return {
    dayNum: String(d || 1).padStart(2, '0'),
    monthShort: SHORT_MONTHS[dt.getUTCMonth()] ?? '',
    weekdayShort: SHORT_WEEKDAYS[dt.getUTCDay()] ?? '',
  };
}
