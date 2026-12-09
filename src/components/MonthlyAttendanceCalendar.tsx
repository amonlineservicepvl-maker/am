import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Lock,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import { useMemo } from 'react';
import type { AttendanceStatus, StaffAttendanceRecord } from '../utils/shopWorkspaceApi';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface MonthlyCalendarStats {
  present: number;
  absent: number;
  halfDay: number;
  leave: number;
  markedDays: number;
  notMarked: number;
  totalDaysInMonth: number;
  attendancePercent: number;
}

export function getCalendarMonthDays(yearMonth: string): {
  year: number;
  monthIndex: number;
  leadingEmpty: number;
  days: string[];
} {
  const [yRaw, mRaw] = yearMonth.split('-');
  const now = new Date();
  const year = Number.parseInt(yRaw ?? '', 10) || now.getFullYear();
  const monthNum = Number.parseInt(mRaw ?? '', 10) || now.getMonth() + 1;
  const clampedMonth = Math.min(12, Math.max(1, monthNum));
  const monthIndex = clampedMonth - 1;
  const totalDays = new Date(year, clampedMonth, 0).getDate();
  const leadingEmpty = new Date(year, monthIndex, 1).getDay();
  const mm = String(clampedMonth).padStart(2, '0');
  const days: string[] = [];
  for (let d = 1; d <= totalDays; d += 1) {
    days.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  }
  return { year, monthIndex, leadingEmpty, days };
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const { year, monthIndex } = getCalendarMonthDays(yearMonth);
  const shifted = new Date(year, monthIndex + deltaMonths, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export function computeCalendarMonthStats(
  records: StaffAttendanceRecord[],
  yearMonth: string,
  todayIst: string
): MonthlyCalendarStats {
  const { days } = getCalendarMonthDays(yearMonth);
  const byDate = new Map<string, StaffAttendanceRecord>();
  for (const rec of records) {
    if (rec.date.startsWith(`${yearMonth}-`)) {
      byDate.set(rec.date, rec);
    }
  }

  let present = 0;
  let absent = 0;
  let halfDay = 0;
  let leave = 0;
  let elapsedUnmarked = 0;

  for (const day of days) {
    const rec = byDate.get(day);
    if (!rec) {
      if (day <= todayIst) elapsedUnmarked += 1;
      continue;
    }
    if (rec.status === 'Present') present += 1;
    else if (rec.status === 'Absent') absent += 1;
    else if (rec.status === 'Half Day') halfDay += 1;
    else if (rec.status === 'Leave') leave += 1;
  }

  const markedDays = present + absent + halfDay + leave;
  const notMarked = Math.max(0, days.length - markedDays);
  const attendancePercent =
    markedDays > 0 ? Math.round(((present + halfDay * 0.5) / markedDays) * 100) : 0;

  return {
    present,
    absent,
    halfDay,
    leave,
    markedDays,
    notMarked: Math.max(elapsedUnmarked, notMarked),
    totalDaysInMonth: days.length,
    attendancePercent,
  };
}

function getCellStyle(status: AttendanceStatus | undefined, isFuture: boolean): {
  surface: string;
  badgeText: string;
  shortText: string;
} {
  if (status === 'Present') {
    return {
      surface: 'border-emerald-400/90 bg-emerald-50 hover:bg-emerald-100/80 text-emerald-950',
      badgeText: 'text-emerald-800',
      shortText: 'Present',
    };
  }
  if (status === 'Absent') {
    return {
      surface: 'border-rose-400/90 bg-rose-50 hover:bg-rose-100/80 text-rose-950',
      badgeText: 'text-rose-800',
      shortText: 'Absent',
    };
  }
  if (status === 'Half Day') {
    return {
      surface: 'border-amber-400/90 bg-amber-50 hover:bg-amber-100/80 text-amber-950',
      badgeText: 'text-amber-800',
      shortText: 'Half Day',
    };
  }
  if (status === 'Leave') {
    return {
      surface: 'border-violet-400/90 bg-violet-50 hover:bg-violet-100/80 text-violet-950',
      badgeText: 'text-violet-800',
      shortText: 'Leave',
    };
  }
  return {
    surface: isFuture
      ? 'border-slate-200/70 bg-slate-50/50 text-slate-400 hover:bg-slate-100/60'
      : 'border-slate-200 bg-slate-100/85 text-slate-600 hover:bg-slate-200/70',
    badgeText: 'text-slate-500',
    shortText: 'Not Marked',
  };
}

interface MonthlyAttendanceCalendarProps {
  yearMonth: string;
  onChangeYearMonth: (nextMonth: string) => void;
  records: StaffAttendanceRecord[];
  todayIst: string;
  selectedDate: string | null;
  onSelectDate: (dateStr: string, record?: StaffAttendanceRecord) => void;
  title?: string;
  subtitle?: string;
  mode: 'staff' | 'admin';
  busyDate?: string | null;
}

export function MonthlyAttendanceCalendar({
  yearMonth,
  onChangeYearMonth,
  records,
  todayIst,
  selectedDate,
  onSelectDate,
  title,
  subtitle,
  mode,
  busyDate = null,
}: MonthlyAttendanceCalendarProps) {
  const { year, monthIndex, leadingEmpty, days } = useMemo(
    () => getCalendarMonthDays(yearMonth),
    [yearMonth]
  );

  const recordByDate = useMemo(() => {
    const map = new Map<string, StaffAttendanceRecord>();
    for (const rec of records) {
      if (rec.date.startsWith(`${yearMonth}-`)) {
        map.set(rec.date, rec);
      }
    }
    return map;
  }, [records, yearMonth]);

  const stats = useMemo(
    () => computeCalendarMonthStats(records, yearMonth, todayIst),
    [records, yearMonth, todayIst]
  );

  const yearOptions = useMemo(() => {
    const currentYear = Number.parseInt(todayIst.slice(0, 4), 10) || new Date().getFullYear();
    const minYear = Math.min(2023, year - 1);
    const maxYear = Math.max(currentYear + 1, year + 1);
    const list: number[] = [];
    for (let y = minYear; y <= maxYear; y += 1) {
      list.push(y);
    }
    return list;
  }, [todayIst, year]);

  const currentYearMonth = todayIst.slice(0, 7);

  return (
    <div className="space-y-4">
      {/* Header + Month & Year Navigation */}
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-600 text-white shadow-xs">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-display text-base font-extrabold text-slate-950 sm:text-lg">
              {title || `${MONTH_NAMES[monthIndex]} ${year} Attendance Calendar`}
            </h3>
            <p className="text-xs text-slate-600">
              {subtitle ||
                (mode === 'admin'
                  ? 'Click any date to mark or correct Present / Absent with full audit history.'
                  : 'Green = Present · Red = Absent · Grey = Not Marked. Submitted days lock automatically.')}
            </p>
          </div>
        </div>

        {/* Month & Year Navigator */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeYearMonth(shiftYearMonth(yearMonth, -1))}
            aria-label="Previous month"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xs transition-colors hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <select
            aria-label="Select attendance month"
            value={monthIndex}
            onChange={(e) => {
              const nextM = Number.parseInt(e.target.value, 10) + 1;
              onChangeYearMonth(`${year}-${String(nextM).padStart(2, '0')}`);
            }}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900 shadow-2xs focus:border-indigo-600 focus:outline-none"
          >
            {MONTH_NAMES.map((name, idx) => (
              <option key={name} value={idx}>
                {name}
              </option>
            ))}
          </select>

          <select
            aria-label="Select attendance year"
            value={year}
            onChange={(e) => {
              const nextY = Number.parseInt(e.target.value, 10);
              onChangeYearMonth(`${nextY}-${String(monthIndex + 1).padStart(2, '0')}`);
            }}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold tabular-nums text-slate-900 shadow-2xs focus:border-indigo-600 focus:outline-none"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onChangeYearMonth(shiftYearMonth(yearMonth, 1))}
            aria-label="Next month"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xs transition-colors hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-900"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>

          {yearMonth !== currentYearMonth && (
            <button
              type="button"
              onClick={() => onChangeYearMonth(currentYearMonth)}
              className="inline-flex h-9 items-center rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 transition-colors hover:bg-indigo-100 whitespace-nowrap"
            >
              This Month
            </button>
          )}
        </div>
      </div>

      {/* Monthly KPI Summary Strip (Present, Absent, Not Marked, Attendance %) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800">
            <span>Monthly Present</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="font-display mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
            {stats.present}
          </p>
          <p className="text-[10px] font-medium text-emerald-800/80">
            {stats.halfDay > 0 ? `+ ${stats.halfDay} Half Day` : 'Confirmed present days'}
          </p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 px-4 py-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-rose-800">
            <span>Monthly Absent</span>
            <XCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />
          </div>
          <p className="font-display mt-1 text-2xl font-extrabold tabular-nums text-rose-700">
            {stats.absent}
          </p>
          <p className="text-[10px] font-medium text-rose-800/80">
            {stats.leave > 0 ? `+ ${stats.leave} Leave` : 'Recorded absent days'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-100/80 px-4 py-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
            <span>Not Marked</span>
            <MinusCircle className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </div>
          <p className="font-display mt-1 text-2xl font-extrabold tabular-nums text-slate-700">
            {stats.totalDaysInMonth - stats.markedDays}
          </p>
          <p className="text-[10px] font-medium text-slate-500 tabular-nums">
            Out of {stats.totalDaysInMonth} days in {MONTH_NAMES[monthIndex].slice(0, 3)}
          </p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-indigo-800">
            <span>Attendance %</span>
            <span className="font-mono text-[10px] font-bold tabular-nums text-indigo-700">
              {stats.markedDays} marked
            </span>
          </div>
          <p className="font-display mt-1 text-2xl font-extrabold tabular-nums text-indigo-800">
            {stats.attendancePercent}%
          </p>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/80">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, stats.attendancePercent))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Clear Color Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-emerald-500 bg-emerald-500" aria-hidden="true" />
            <span>Present (Green)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-rose-500 bg-rose-500" aria-hidden="true" />
            <span>Absent (Red)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-slate-300 bg-slate-200" aria-hidden="true" />
            <span>Not Marked (Grey)</span>
          </span>
          {(stats.halfDay > 0 || stats.leave > 0) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-amber-500 bg-amber-400" aria-hidden="true" />
              <span>Half Day / Leave</span>
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <span>Locked after submission · Admin edits audited</span>
        </span>
      </div>

      {/* 7-Column Sun-Sat Monthly Calendar Grid */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/90">
          {WEEKDAY_LABELS.map((dayName, idx) => (
            <div
              key={dayName}
              className={`py-2 text-center text-[11px] font-extrabold tracking-wide uppercase ${
                idx === 0 ? 'text-rose-600' : 'text-slate-600'
              }`}
            >
              {dayName}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5 p-2 sm:gap-2 sm:p-3">
          {Array.from({ length: leadingEmpty }).map((_, i) => (
            <div
              key={`empty-${yearMonth}-${i}`}
              aria-hidden="true"
              className="min-h-[68px] rounded-xl bg-slate-50/40 sm:min-h-[82px]"
            />
          ))}

          {days.map((dateStr) => {
            const rec = recordByDate.get(dateStr);
            const dayNum = Number.parseInt(dateStr.slice(-2), 10);
            const isToday = dateStr === todayIst;
            const isFuture = dateStr > todayIst;
            const isSelected = selectedDate === dateStr;
            const isBusy = busyDate === dateStr;
            const auditCount = rec?.auditHistory?.length ?? 0;
            const style = getCellStyle(rec?.status, isFuture);

            return (
              <button
                key={dateStr}
                type="button"
                disabled={isBusy}
                onClick={() => onSelectDate(dateStr, rec)}
                aria-label={`${dateStr}: ${rec ? rec.status : 'Not Marked'}${
                  isToday ? ' (Today)' : ''
                }`}
                className={`group relative flex min-h-[68px] flex-col justify-between rounded-xl border p-1.5 text-left transition-all sm:min-h-[82px] sm:p-2 ${
                  style.surface
                } ${
                  isSelected
                    ? 'ring-2 ring-indigo-600 ring-offset-1 shadow-sm'
                    : isToday
                      ? 'ring-2 ring-blue-500/70'
                      : ''
                } disabled:opacity-60`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-lg font-mono text-xs font-extrabold tabular-nums ${
                      isToday
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-900'
                    }`}
                  >
                    {dayNum}
                  </span>

                  <div className="flex items-center gap-0.5">
                    {auditCount > 0 && (
                      <span
                        title={`Admin corrected ${auditCount} time${auditCount > 1 ? 's' : ''}`}
                        className="inline-flex h-4 w-4 items-center justify-center rounded bg-indigo-600 text-white"
                      >
                        <History className="h-2.5 w-2.5" aria-hidden="true" />
                      </span>
                    )}
                    {rec && (
                      <span title="Attendance entry locked">
                        <Lock className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-1 space-y-0.5">
                  <div className={`flex items-center gap-1 text-[10px] font-extrabold leading-tight sm:text-[11px] ${style.badgeText}`}>
                    {rec?.status === 'Present' ? (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : rec?.status === 'Absent' ? (
                      <XCircle className="h-3 w-3 shrink-0 text-rose-600" aria-hidden="true" />
                    ) : rec ? (
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : null}
                    <span className="truncate">{isBusy ? 'Saving...' : style.shortText}</span>
                  </div>
                  {rec?.checkInTime && (
                    <p className="hidden truncate font-mono text-[9px] tabular-nums opacity-75 sm:block">
                      In {rec.checkInTime}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
