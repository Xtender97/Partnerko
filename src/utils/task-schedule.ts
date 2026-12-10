import type { Language } from '@/constants/translations';

export type AlertPreset =
  | 'at_due'
  | '15m_before'
  | '1h_before'
  | 'day_before_9am'
  | '1d_before'
  | 'custom'
  | 'none';

export type RelativeAlertPreset = Exclude<AlertPreset, 'custom' | 'none'>;

export interface CalendarDayCell {
  key: string;
  date: Date;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export function isSameLocalDay(first: Date, second: Date): boolean {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

export function isSameInstant(firstIso: string | null, secondIso: string | null): boolean {
  if (!firstIso || !secondIso) {
    return false;
  }
  const firstMs = Date.parse(firstIso);
  const secondMs = Date.parse(secondIso);
  return Number.isFinite(firstMs) && Number.isFinite(secondMs) && firstMs === secondMs;
}

export function getDefaultTaskDateTime(selectedDate: Date, now = new Date()): Date {
  if (isSameLocalDay(selectedDate, now)) {
    const currentHour = now.getHours();
    if (currentHour < 21) {
      return new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
        currentHour + 1,
        0,
        0,
        0,
      );
    }
    if (currentHour < 23) {
      return new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
        Math.min(currentHour + 1, 23),
        0,
        0,
        0,
      );
    }
    const minute = now.getMinutes() < 55 ? 55 : 59;
    return new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate(),
      23,
      minute,
      0,
      0,
    );
  }

  return new Date(
    selectedDate.getFullYear(),
    selectedDate.getMonth(),
    selectedDate.getDate(),
    9,
    0,
    0,
    0,
  );
}

export function computeDayBeforeAtNine(dueIso: string): string | null {
  const dueMs = Date.parse(dueIso);
  if (!Number.isFinite(dueMs)) {
    return null;
  }
  const due = new Date(dueMs);
  return new Date(
    due.getFullYear(),
    due.getMonth(),
    due.getDate() - 1,
    9,
    0,
    0,
    0,
  ).toISOString();
}

export function computeOneDayBefore(dueIso: string): string | null {
  const dueMs = Date.parse(dueIso);
  if (!Number.isFinite(dueMs)) {
    return null;
  }
  const due = new Date(dueMs);
  return new Date(
    due.getFullYear(),
    due.getMonth(),
    due.getDate() - 1,
    due.getHours(),
    due.getMinutes(),
    0,
    0,
  ).toISOString();
}

export function computeAlertTimestamp(
  dueAt: string | null,
  preset: RelativeAlertPreset,
): string | null {
  if (!dueAt) {
    return null;
  }
  const dueMs = Date.parse(dueAt);
  if (!Number.isFinite(dueMs)) {
    return null;
  }

  switch (preset) {
    case 'at_due':
      return new Date(dueMs).toISOString();
    case '15m_before':
      return new Date(dueMs - 15 * 60 * 1000).toISOString();
    case '1h_before':
      return new Date(dueMs - 60 * 60 * 1000).toISOString();
    case 'day_before_9am':
      return computeDayBeforeAtNine(dueAt);
    case '1d_before':
      return computeOneDayBefore(dueAt);
  }
}

export function inferAlertPreset(dueAt: string | null, remindAt: string | null): AlertPreset {
  if (!remindAt) {
    return 'none';
  }
  const remindMs = Date.parse(remindAt);
  if (!Number.isFinite(remindMs)) {
    return 'none';
  }
  if (!dueAt) {
    return 'custom';
  }
  const dueMs = Date.parse(dueAt);
  if (!Number.isFinite(dueMs)) {
    return 'custom';
  }

  if (remindMs === dueMs) {
    return 'at_due';
  }
  if (dueMs - remindMs === 15 * 60 * 1000) {
    return '15m_before';
  }
  if (dueMs - remindMs === 60 * 60 * 1000) {
    return '1h_before';
  }
  const dayBeforeNine = computeDayBeforeAtNine(dueAt);
  if (dayBeforeNine && Date.parse(dayBeforeNine) === remindMs) {
    return 'day_before_9am';
  }
  const oneDayBefore = computeOneDayBefore(dueAt);
  if (oneDayBefore && Date.parse(oneDayBefore) === remindMs) {
    return '1d_before';
  }

  return 'custom';
}

export function formatClockTime(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(Date.parse(isoOrDate)) : isoOrDate;
  if (!Number.isFinite(date.getTime())) {
    return '';
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function formatMonthYearLabel(
  year: number,
  monthIndex: number,
  language: Language,
): string {
  const date = new Date(year, monthIndex, 1);
  try {
    const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
    const formatted = new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  }
}

export function getWeekdayHeaders(language: Language): {
  weekStartsOn: 0 | 1;
  labels: string[];
} {
  if (language === 'sr') {
    return {
      weekStartsOn: 1,
      labels: ['P', 'U', 'S', 'Č', 'P', 'S', 'N'],
    };
  }
  return {
    weekStartsOn: 0,
    labels: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
  };
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildCalendarMonthGrid(
  year: number,
  monthIndex: number,
  weekStartsOn: 0 | 1,
  now = new Date(),
): CalendarDayCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const firstWeekday = firstOfMonth.getDay();
  const leadingDays = (firstWeekday - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((leadingDays + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let index = 0; index < totalCells; index += 1) {
    const dayOffset = index - leadingDays + 1;
    const cellDate = new Date(year, monthIndex, dayOffset, 12, 0, 0, 0);
    cells.push({
      key: toDayKey(cellDate),
      date: cellDate,
      day: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year,
      isToday: isSameLocalDay(cellDate, now),
    });
  }

  return cells;
}

export function mergeCalendarDate(
  baseIso: string | null,
  selectedDate: Date,
  now = new Date(),
): string {
  const baseMs = baseIso ? Date.parse(baseIso) : Number.NaN;
  if (Number.isFinite(baseMs)) {
    const base = new Date(baseMs);
    return new Date(
      selectedDate.getFullYear(),
      selectedDate.getMonth(),
      selectedDate.getDate(),
      base.getHours(),
      base.getMinutes(),
      0,
      0,
    ).toISOString();
  }

  return getDefaultTaskDateTime(selectedDate, now).toISOString();
}

export function mergeClockTime(
  baseIso: string | null,
  hours: number,
  minutes: number,
  fallbackDate = new Date(),
): string {
  const baseMs = baseIso ? Date.parse(baseIso) : Number.NaN;
  const anchor = Number.isFinite(baseMs) ? new Date(baseMs) : fallbackDate;
  return new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate(),
    hours,
    minutes,
    0,
    0,
  ).toISOString();
}
