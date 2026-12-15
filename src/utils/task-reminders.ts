import type { TaskItem } from '@/storage/database';

export const TASK_REMINDER_PREFIX = 'partnerko-task-';
export const MIN_REMINDER_LEAD_MS = 5_000;
export const OVERDUE_GRACE_MS = 1_000;
export const OVERDUE_FOLLOWUP_DAYS = 7;
export const MAX_SCHEDULED_TASK_NOTIFICATIONS_IOS = 56;
export const MAX_SCHEDULED_TASK_NOTIFICATIONS_ANDROID = 120;

export type ScheduledTaskReminderKind = 'primary' | 'overdue_daily' | 'overdue_followup';

export type PlannedTaskReminderTrigger =
  | {
      type: 'date';
      timestampIso: string;
    }
  | {
      type: 'daily';
      hour: number;
      minute: number;
    };

export interface PlannedTaskReminder {
  identifier: string;
  taskId: string;
  taskTitle: string;
  kind: ScheduledTaskReminderKind;
  trigger: PlannedTaskReminderTrigger;
  scheduleKey: string;
  sortTimeMs: number;
}

export type SchedulableTaskInput = Pick<
  TaskItem,
  'id' | 'title' | 'dueAt' | 'remindAt' | 'completedAt'
>;

export interface BuildTaskReminderPlanOptions {
  nowMs?: number;
  minLeadMs?: number;
  maxScheduled?: number;
  followupDays?: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function computeNextDailyOccurrenceMs(hour: number, minute: number, nowMs: number): number {
  const candidate = new Date(nowMs);
  candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() <= nowMs) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

/**
 * Plans local notifications for incomplete tasks with a reminder set:
 * - Already-overdue tasks get a repeating daily reminder at the task's due/reminder clock time.
 * - Upcoming tasks get their primary reminder plus up to `followupDays` daily overdue follow-ups
 *   so overdue alerts keep firing even before the app is reopened.
 */
export function buildTaskReminderPlan(
  tasks: SchedulableTaskInput[],
  options?: BuildTaskReminderPlanOptions,
): PlannedTaskReminder[] {
  const nowMs = options?.nowMs ?? Date.now();
  const minLeadMs = options?.minLeadMs ?? MIN_REMINDER_LEAD_MS;
  const maxScheduled = options?.maxScheduled ?? MAX_SCHEDULED_TASK_NOTIFICATIONS_ANDROID;
  const followupDays = options?.followupDays ?? OVERDUE_FOLLOWUP_DAYS;
  const nowThreshold = nowMs + minLeadMs;

  if (maxScheduled <= 0) {
    return [];
  }

  const priority1: PlannedTaskReminder[] = [];
  const followupBuckets: { taskId: string; firstSortTimeMs: number; items: PlannedTaskReminder[] }[] = [];

  for (const task of tasks) {
    if (task.completedAt !== null || !task.remindAt) {
      continue;
    }

    const remindMs = Date.parse(task.remindAt);
    if (!Number.isFinite(remindMs)) {
      continue;
    }

    const parsedDueMs = task.dueAt ? Date.parse(task.dueAt) : Number.NaN;
    const hasValidDue = Number.isFinite(parsedDueMs);
    const anchorDate = hasValidDue ? new Date(parsedDueMs) : new Date(remindMs);
    const overdueHour = anchorDate.getHours();
    const overdueMinute = anchorDate.getMinutes();
    const overdueStartMs = hasValidDue ? Math.max(parsedDueMs, remindMs) : remindMs;

    if (overdueStartMs + OVERDUE_GRACE_MS <= nowMs) {
      priority1.push({
        identifier: `${TASK_REMINDER_PREFIX}${task.id}:overdue:daily`,
        taskId: task.id,
        taskTitle: task.title,
        kind: 'overdue_daily',
        trigger: {
          type: 'daily',
          hour: overdueHour,
          minute: overdueMinute,
        },
        scheduleKey: `daily:${pad2(overdueHour)}:${pad2(overdueMinute)}`,
        sortTimeMs: computeNextDailyOccurrenceMs(overdueHour, overdueMinute, nowMs),
      });
      continue;
    }

    if (remindMs > nowThreshold) {
      priority1.push({
        identifier: `${TASK_REMINDER_PREFIX}${task.id}`,
        taskId: task.id,
        taskTitle: task.title,
        kind: 'primary',
        trigger: {
          type: 'date',
          timestampIso: task.remindAt,
        },
        scheduleKey: `date:${task.remindAt}`,
        sortTimeMs: remindMs,
      });
    }

    if (followupDays <= 0) {
      continue;
    }

    const firstFollowup = new Date(overdueStartMs);
    firstFollowup.setHours(overdueHour, overdueMinute, 0, 0);
    if (firstFollowup.getTime() <= overdueStartMs) {
      firstFollowup.setDate(firstFollowup.getDate() + 1);
    }

    const taskFollowups: PlannedTaskReminder[] = [];
    for (let index = 0; index < followupDays; index += 1) {
      const candidate = new Date(firstFollowup.getTime());
      candidate.setDate(firstFollowup.getDate() + index);
      const candidateMs = candidate.getTime();
      if (candidateMs <= nowThreshold) {
        continue;
      }
      const timestampIso = candidate.toISOString();
      taskFollowups.push({
        identifier: `${TASK_REMINDER_PREFIX}${task.id}:overdue:${index + 1}`,
        taskId: task.id,
        taskTitle: task.title,
        kind: 'overdue_followup',
        trigger: {
          type: 'date',
          timestampIso,
        },
        scheduleKey: `date:${timestampIso}`,
        sortTimeMs: candidateMs,
      });
    }

    if (taskFollowups.length > 0) {
      followupBuckets.push({
        taskId: task.id,
        firstSortTimeMs: taskFollowups[0].sortTimeMs,
        items: taskFollowups,
      });
    }
  }

  priority1.sort((first, second) => {
    if (first.sortTimeMs !== second.sortTimeMs) {
      return first.sortTimeMs - second.sortTimeMs;
    }
    return first.identifier < second.identifier
      ? -1
      : first.identifier > second.identifier
        ? 1
        : 0;
  });

  const planned = priority1.slice(0, maxScheduled);
  if (planned.length >= maxScheduled || followupBuckets.length === 0) {
    return planned;
  }

  followupBuckets.sort((first, second) => {
    if (first.firstSortTimeMs !== second.firstSortTimeMs) {
      return first.firstSortTimeMs - second.firstSortTimeMs;
    }
    return first.taskId < second.taskId ? -1 : first.taskId > second.taskId ? 1 : 0;
  });

  for (let dayIndex = 0; dayIndex < followupDays; dayIndex += 1) {
    for (const bucket of followupBuckets) {
      if (planned.length >= maxScheduled) {
        return planned;
      }
      const item = bucket.items[dayIndex];
      if (item) {
        planned.push(item);
      }
    }
  }

  return planned;
}
