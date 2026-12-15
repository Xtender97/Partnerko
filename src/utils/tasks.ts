import type { Language } from '@/constants/translations';
import {
  computeAlertTimestamp,
  computeDayBeforeAtNine,
  computeOneDayBefore,
  inferAlertPreset,
} from '@/utils/task-schedule';

export type RecurrenceUnit = 'day' | 'week' | 'month';

export function isRecurrenceUnit(value: unknown): value is RecurrenceUnit {
  return value === 'day' || value === 'week' || value === 'month';
}

export interface TaskRecurrence {
  unit: RecurrenceUnit;
  interval: number;
}

export const MIN_RECURRENCE_INTERVAL = 1;
export const MAX_RECURRENCE_INTERVAL = 24;
const MAX_RECURRENCE_ADVANCE_STEPS = 3650;

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function clampRecurrenceInterval(interval: number): number {
  if (!Number.isFinite(interval)) {
    return MIN_RECURRENCE_INTERVAL;
  }
  const rounded = Math.trunc(interval);
  return Math.min(MAX_RECURRENCE_INTERVAL, Math.max(MIN_RECURRENCE_INTERVAL, rounded));
}

/**
 * Adds `interval` days, weeks, or calendar months to `date` in local time,
 * clamping month-end days (e.g. Jan 31 + 1 month -> Feb 28/29).
 */
export function addRecurrenceInterval(
  date: Date,
  unit: RecurrenceUnit,
  interval: number,
): Date {
  const safeInterval = Math.max(1, Math.trunc(interval));
  if (unit === 'day') {
    const next = new Date(date.getTime());
    next.setDate(next.getDate() + safeInterval);
    return next;
  }

  if (unit === 'week') {
    const next = new Date(date.getTime());
    next.setDate(next.getDate() + safeInterval * 7);
    return next;
  }

  const targetMonth = date.getMonth() + safeInterval;
  const daysInTargetMonth = new Date(date.getFullYear(), targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(date.getDate(), daysInTargetMonth);
  return new Date(
    date.getFullYear(),
    targetMonth,
    clampedDay,
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

/**
 * Advances a recurring task's due date (and optional reminder timestamp) to the
 * next upcoming occurrence strictly after `now`.
 */
export function advanceRecurringTaskDates(params: {
  dueAt: string | null;
  remindAt: string | null;
  recurrenceUnit: RecurrenceUnit;
  recurrenceInterval: number;
  now?: Date;
}): { dueAt: string; remindAt: string | null } {
  const now = params.now ?? new Date();
  const safeInterval = clampRecurrenceInterval(params.recurrenceInterval);
  const parsedDueMs = params.dueAt ? Date.parse(params.dueAt) : Number.NaN;
  const hasValidDue = Number.isFinite(parsedDueMs);
  const baseDue = hasValidDue ? new Date(parsedDueMs) : new Date(now.getTime());

  let steps = 1;
  let nextDue = addRecurrenceInterval(baseDue, params.recurrenceUnit, safeInterval);
  while (nextDue.getTime() <= now.getTime() && steps < MAX_RECURRENCE_ADVANCE_STEPS) {
    steps += 1;
    nextDue = addRecurrenceInterval(baseDue, params.recurrenceUnit, safeInterval * steps);
  }

  const parsedRemindMs = params.remindAt ? Date.parse(params.remindAt) : Number.NaN;
  let nextRemind: Date | null = null;
  if (Number.isFinite(parsedRemindMs)) {
    const nextDueIso = nextDue.toISOString();
    const preset = hasValidDue ? inferAlertPreset(params.dueAt, params.remindAt) : 'custom';

    if (preset === 'day_before_9am') {
      const computed = computeDayBeforeAtNine(nextDueIso);
      if (computed) {
        nextRemind = new Date(computed);
      }
    } else if (preset === '1d_before') {
      const computed = computeOneDayBefore(nextDueIso);
      if (computed) {
        nextRemind = new Date(computed);
      }
    } else if (preset === 'at_due' || preset === '15m_before' || preset === '1h_before') {
      const computed = computeAlertTimestamp(nextDueIso, preset);
      if (computed) {
        nextRemind = new Date(computed);
      }
    } else {
      const baseRemind = new Date(parsedRemindMs);
      nextRemind = addRecurrenceInterval(baseRemind, params.recurrenceUnit, safeInterval * steps);
      if (nextRemind.getTime() <= now.getTime() && hasValidDue) {
        const offsetMs = baseDue.getTime() - baseRemind.getTime();
        const offsetCandidate = new Date(nextDue.getTime() - offsetMs);
        if (offsetCandidate.getTime() > now.getTime()) {
          nextRemind = offsetCandidate;
        }
      }
    }
  }

  return {
    dueAt: nextDue.toISOString(),
    remindAt: nextRemind ? nextRemind.toISOString() : null,
  };
}

export function sortActiveTasks<T extends { dueAt: string | null; createdAt: string }>(
  tasks: T[],
): T[] {
  return [...tasks].sort((first, second) => {
    const firstDue = first.dueAt ? Date.parse(first.dueAt) : Number.NaN;
    const secondDue = second.dueAt ? Date.parse(second.dueAt) : Number.NaN;
    const firstHasDue = Number.isFinite(firstDue);
    const secondHasDue = Number.isFinite(secondDue);

    if (firstHasDue !== secondHasDue) {
      return firstHasDue ? -1 : 1;
    }
    if (firstHasDue && secondHasDue && firstDue !== secondDue) {
      return firstDue - secondDue;
    }

    const firstCreated = Date.parse(first.createdAt);
    const secondCreated = Date.parse(second.createdAt);
    if (
      Number.isFinite(firstCreated) &&
      Number.isFinite(secondCreated) &&
      firstCreated !== secondCreated
    ) {
      return secondCreated - firstCreated;
    }
    return 0;
  });
}

export function sortCompletedTasks<T extends { completedAt: string | null; updatedAt: string }>(
  tasks: T[],
): T[] {
  return [...tasks].sort((first, second) => {
    const firstTime = Date.parse(first.completedAt ?? first.updatedAt);
    const secondTime = Date.parse(second.completedAt ?? second.updatedAt);
    if (Number.isFinite(firstTime) && Number.isFinite(secondTime) && firstTime !== secondTime) {
      return secondTime - firstTime;
    }
    return 0;
  });
}

export function isTaskOverdue(
  dueAt: string | null,
  completedAt: string | null,
  now = new Date(),
): boolean {
  if (completedAt || !dueAt) {
    return false;
  }
  const dueMs = Date.parse(dueAt);
  return Number.isFinite(dueMs) && dueMs < now.getTime();
}

export function formatRecurrenceLabel(
  unit: RecurrenceUnit | null,
  interval: number | null,
  language: Language,
): string | null {
  if (!unit || !interval || !Number.isFinite(interval) || interval < 1) {
    return null;
  }
  const count = Math.trunc(interval);

  if (language === 'sr') {
    if (count === 1) {
      return unit === 'day' ? 'Dnevno' : unit === 'week' ? 'Nedeljno' : 'Mesečno';
    }
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (unit === 'day') {
      if (mod10 === 1 && mod100 !== 11) {
        return `Na ${count} dan`;
      }
      return `Na ${count} dana`;
    }
    if (unit === 'week') {
      if (mod10 === 1 && mod100 !== 11) {
        return `Na ${count} nedelju`;
      }
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
        return `Na ${count} nedelje`;
      }
      return `Na ${count} nedelja`;
    }
    if (mod10 === 1 && mod100 !== 11) {
      return `Na ${count} mesec`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `Na ${count} meseca`;
    }
    return `Na ${count} meseci`;
  }

  if (count === 1) {
    return unit === 'day' ? 'Daily' : unit === 'week' ? 'Weekly' : 'Monthly';
  }
  return unit === 'day'
    ? `Every ${count} days`
    : unit === 'week'
      ? `Every ${count} weeks`
      : `Every ${count} months`;
}

export function formatTaskDateTime(
  iso: string,
  language: Language,
  labels: { today: string; tomorrow: string; yesterday: string },
  options?: { includeTime?: boolean; now?: Date },
): string {
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) {
    return '';
  }

  const date = new Date(parsedMs);
  const now = options?.now ?? new Date();
  const dateKey = toLocalDateKey(date);
  const todayKey = toLocalDateKey(now);
  const tomorrowKey = toLocalDateKey(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  );
  const yesterdayKey = toLocalDateKey(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1),
  );

  let datePart: string;
  if (dateKey === todayKey) {
    datePart = labels.today;
  } else if (dateKey === tomorrowKey) {
    datePart = labels.tomorrow;
  } else if (dateKey === yesterdayKey) {
    datePart = labels.yesterday;
  } else {
    try {
      const locale = language === 'sr' ? 'sr-Latn-RS' : 'en-US';
      const includeYear = date.getFullYear() !== now.getFullYear();
      const formatted = new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        ...(includeYear ? { year: 'numeric' } : {}),
      }).format(date);
      datePart = formatted.charAt(0).toUpperCase() + formatted.slice(1);
    } catch {
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      datePart = `${day}.${month}.`;
    }
  }

  if (!options?.includeTime) {
    return datePart;
  }

  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hours}:${minutes}`;
}
