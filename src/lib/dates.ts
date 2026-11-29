import {
  addDays, addMonths, addWeeks, addYears, endOfDay, format, isSameDay, isToday, isYesterday,
  startOfDay, startOfMonth, startOfWeek, startOfYear, subDays, formatDistanceToNowStrict,
} from 'date-fns';
import { id } from 'date-fns/locale';

export { id as localeId };

export type PeriodKey = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';
export interface Period {
  start: Date; // inklusif
  end: Date; // eksklusif
}

export const fmt = (d: Date | string, pattern: string) =>
  format(typeof d === 'string' ? new Date(d) : d, pattern, { locale: id });

/** "29 November 2026" */
export const fmtLongDate = (d: Date | string) => fmt(d, 'd MMMM yyyy');
/** "29 Nov 2026, 20.14" */
export const fmtDateTime = (d: Date | string) => fmt(d, 'd MMM yyyy, HH.mm');
export const fmtTime = (d: Date | string) => fmt(d, 'HH.mm');
export const fmtMonth = (d: Date | string) => fmt(d, 'MMMM yyyy');
export const fmtMonthShort = (d: Date | string) => fmt(d, 'MMM');

export function dayHeading(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  if (isToday(date)) return `Hari ini, ${fmt(date, 'd MMMM')}`;
  if (isYesterday(date)) return `Kemarin, ${fmt(date, 'd MMMM')}`;
  return fmt(date, 'EEEE, d MMMM yyyy');
}

export function relativeTime(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = Date.now() - date.getTime();
  if (diff < 45_000) return 'baru saja';
  return `${formatDistanceToNowStrict(date, { locale: id })} lalu`;
}

export const monthPeriod = (d: Date): Period => ({ start: startOfMonth(d), end: addMonths(startOfMonth(d), 1) });
export const dayPeriod = (d: Date): Period => ({ start: startOfDay(d), end: addDays(startOfDay(d), 1) });
export const weekPeriod = (d: Date): Period => {
  const s = startOfWeek(d, { weekStartsOn: 1 });
  return { start: s, end: addWeeks(s, 1) };
};
export const yearPeriod = (d: Date): Period => ({ start: startOfYear(d), end: addYears(startOfYear(d), 1) });

export function periodFor(key: PeriodKey, custom?: { from: string; to: string }): Period | null {
  const now = new Date();
  switch (key) {
    case 'today': return dayPeriod(now);
    case 'week': return weekPeriod(now);
    case 'month': return monthPeriod(now);
    case 'year': return yearPeriod(now);
    case 'custom':
      if (!custom?.from || !custom?.to) return null;
      return { start: startOfDay(new Date(`${custom.from}T00:00:00`)), end: addDays(startOfDay(new Date(`${custom.to}T00:00:00`)), 1) };
    default: return null;
  }
}

export function inPeriod(iso: string, p: Period | null): boolean {
  if (!p) return true;
  const t = new Date(iso).getTime();
  return t >= p.start.getTime() && t < p.end.getTime();
}

/** yyyy-MM-dd di zona waktu lokal perangkat */
export const toDateInput = (d: Date) => format(d, 'yyyy-MM-dd');
export const toTimeInput = (d: Date) => format(d, 'HH:mm');

/** Gabungkan input tanggal + jam lokal menjadi ISO string (UTC). */
export function combineDateTime(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

export const monthKey = (d: Date) => format(d, 'yyyy-MM');

export { addDays, addMonths, endOfDay, isSameDay, startOfDay, startOfMonth, subDays, isToday };
