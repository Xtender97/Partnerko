/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildTaskReminderPlan,
  OVERDUE_FOLLOWUP_DAYS,
  TASK_REMINDER_PREFIX,
  type SchedulableTaskInput,
} from '@/utils/task-reminders';

function makeTask(
  overrides: Partial<SchedulableTaskInput> & Pick<SchedulableTaskInput, 'id' | 'title'>,
): SchedulableTaskInput {
  return {
    dueAt: null,
    remindAt: null,
    completedAt: null,
    ...overrides,
  };
}

test('skips completed tasks and tasks without remindAt', () => {
  const nowMs = new Date(2026, 11, 15, 12, 0, 0, 0).getTime();
  const futureIso = new Date(2026, 11, 16, 9, 0, 0, 0).toISOString();
  const pastIso = new Date(2026, 11, 14, 9, 0, 0, 0).toISOString();

  const plan = buildTaskReminderPlan(
    [
      makeTask({ id: 'completed-task', title: 'Done', dueAt: pastIso, remindAt: pastIso, completedAt: futureIso }),
      makeTask({ id: 'no-remind', title: 'No alert', dueAt: pastIso, remindAt: null }),
    ],
    { nowMs },
  );

  assert.deepEqual(plan, []);
});

test('schedules repeating daily trigger for already-overdue task at dueAt clock time', () => {
  const due = new Date(2026, 11, 14, 18, 35, 0, 0);
  const nowMs = new Date(2026, 11, 15, 12, 0, 0, 0).getTime();

  const plan = buildTaskReminderPlan(
    [
      makeTask({
        id: 'task-1',
        title: 'Pay rent',
        dueAt: due.toISOString(),
        remindAt: new Date(due.getTime() - 60 * 60 * 1000).toISOString(),
      }),
    ],
    { nowMs },
  );

  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0], {
    identifier: `${TASK_REMINDER_PREFIX}task-1:overdue:daily`,
    taskId: 'task-1',
    taskTitle: 'Pay rent',
    kind: 'overdue_daily',
    trigger: {
      type: 'daily',
      hour: 18,
      minute: 35,
    },
    scheduleKey: 'daily:18:35',
    sortTimeMs: new Date(2026, 11, 15, 18, 35, 0, 0).getTime(),
  });
});

test('schedules repeating daily trigger for overdue alert-only task using remindAt clock time', () => {
  const remind = new Date(2026, 11, 14, 8, 5, 0, 0);
  const nowMs = new Date(2026, 11, 15, 12, 0, 0, 0).getTime();

  const plan = buildTaskReminderPlan(
    [
      makeTask({
        id: 'task-alert-only',
        title: 'Call plumber',
        dueAt: null,
        remindAt: remind.toISOString(),
      }),
    ],
    { nowMs },
  );

  assert.equal(plan.length, 1);
  assert.equal(plan[0].kind, 'overdue_daily');
  assert.equal(plan[0].identifier, `${TASK_REMINDER_PREFIX}task-alert-only:overdue:daily`);
  assert.deepEqual(plan[0].trigger, { type: 'daily', hour: 8, minute: 5 });
  assert.equal(plan[0].scheduleKey, 'daily:08:05');
});

test('schedules primary trigger and 7 daily overdue follow-ups when remindAt equals dueAt', () => {
  const due = new Date(2026, 11, 20, 17, 15, 0, 0);
  const nowMs = new Date(2026, 11, 15, 12, 0, 0, 0).getTime();

  const plan = buildTaskReminderPlan(
    [
      makeTask({
        id: 'task-upcoming',
        title: 'Water plants',
        dueAt: due.toISOString(),
        remindAt: due.toISOString(),
      }),
    ],
    { nowMs },
  );

  assert.equal(plan.length, 1 + OVERDUE_FOLLOWUP_DAYS);
  assert.equal(plan[0].kind, 'primary');
  assert.equal(plan[0].identifier, `${TASK_REMINDER_PREFIX}task-upcoming`);
  assert.deepEqual(plan[0].trigger, { type: 'date', timestampIso: due.toISOString() });

  for (let dayOffset = 1; dayOffset <= OVERDUE_FOLLOWUP_DAYS; dayOffset += 1) {
    const item = plan[dayOffset];
    assert.equal(item.kind, 'overdue_followup');
    assert.equal(item.identifier, `${TASK_REMINDER_PREFIX}task-upcoming:overdue:${dayOffset}`);
    assert.equal(item.trigger.type, 'date');
    if (item.trigger.type === 'date') {
      const scheduled = new Date(item.trigger.timestampIso);
      assert.equal(scheduled.getFullYear(), 2026);
      assert.equal(scheduled.getMonth(), 11);
      assert.equal(scheduled.getDate(), 20 + dayOffset);
      assert.equal(scheduled.getHours(), 17);
      assert.equal(scheduled.getMinutes(), 15);
    }
  }
});

test('uses dueAt clock time for overdue follow-ups when alert is 1h_before or day_before_9am', () => {
  const nowMs = new Date(2026, 11, 15, 8, 0, 0, 0).getTime();
  const due = new Date(2026, 11, 18, 19, 45, 0, 0);
  const oneHourBefore = new Date(due.getTime() - 60 * 60 * 1000);
  const dayBeforeNine = new Date(2026, 11, 17, 9, 0, 0, 0);

  const planHourBefore = buildTaskReminderPlan(
    [
      makeTask({
        id: 'hour-before',
        title: 'Take trash out',
        dueAt: due.toISOString(),
        remindAt: oneHourBefore.toISOString(),
      }),
    ],
    { nowMs },
  );
  assert.equal(planHourBefore.length, 1 + OVERDUE_FOLLOWUP_DAYS);
  assert.deepEqual(planHourBefore[0].trigger, {
    type: 'date',
    timestampIso: oneHourBefore.toISOString(),
  });
  const firstFollowupHour = planHourBefore[1];
  assert.equal(firstFollowupHour.kind, 'overdue_followup');
  if (firstFollowupHour.trigger.type === 'date') {
    const d = new Date(firstFollowupHour.trigger.timestampIso);
    assert.equal(d.getDate(), 19);
    assert.equal(d.getHours(), 19);
    assert.equal(d.getMinutes(), 45);
  }

  const planDayBefore = buildTaskReminderPlan(
    [
      makeTask({
        id: 'day-before',
        title: 'Pay electricity',
        dueAt: due.toISOString(),
        remindAt: dayBeforeNine.toISOString(),
      }),
    ],
    { nowMs },
  );
  assert.equal(planDayBefore.length, 1 + OVERDUE_FOLLOWUP_DAYS);
  assert.deepEqual(planDayBefore[0].trigger, {
    type: 'date',
    timestampIso: dayBeforeNine.toISOString(),
  });
  const firstFollowupDay = planDayBefore[1];
  assert.equal(firstFollowupDay.kind, 'overdue_followup');
  if (firstFollowupDay.trigger.type === 'date') {
    const d = new Date(firstFollowupDay.trigger.timestampIso);
    assert.equal(d.getDate(), 19);
    assert.equal(d.getHours(), 19);
    assert.equal(d.getMinutes(), 45);
  }
});

test('keeps overdue follow-ups and avoids overdue_daily between past remindAt and future dueAt', () => {
  const due = new Date(2026, 11, 16, 18, 0, 0, 0);
  const remind = new Date(2026, 11, 15, 9, 0, 0, 0);
  const nowMs = new Date(2026, 11, 15, 14, 0, 0, 0).getTime();

  const plan = buildTaskReminderPlan(
    [
      makeTask({
        id: 'between-window',
        title: 'Pack luggage',
        dueAt: due.toISOString(),
        remindAt: remind.toISOString(),
      }),
    ],
    { nowMs },
  );

  assert.equal(plan.length, OVERDUE_FOLLOWUP_DAYS);
  assert.equal(plan.some((item) => item.kind === 'primary'), false);
  assert.equal(plan.some((item) => item.kind === 'overdue_daily'), false);
  assert.equal(plan[0].kind, 'overdue_followup');
  if (plan[0].trigger.type === 'date') {
    const first = new Date(plan[0].trigger.timestampIso);
    assert.equal(first.getDate(), 17);
    assert.equal(first.getHours(), 18);
    assert.equal(first.getMinutes(), 0);
  }
});

test('does not switch to overdue_daily during the 1s grace window at dueAt', () => {
  const due = new Date(2026, 11, 15, 18, 0, 0, 0);
  const withinGraceMs = due.getTime() + 500;

  const planWithinGrace = buildTaskReminderPlan(
    [
      makeTask({
        id: 'grace-task',
        title: 'Take medicine',
        dueAt: due.toISOString(),
        remindAt: due.toISOString(),
      }),
    ],
    { nowMs: withinGraceMs },
  );
  assert.equal(planWithinGrace.some((item) => item.kind === 'overdue_daily'), false);
  assert.equal(planWithinGrace.length, OVERDUE_FOLLOWUP_DAYS);

  const afterGraceMs = due.getTime() + 1_000;
  const planAfterGrace = buildTaskReminderPlan(
    [
      makeTask({
        id: 'grace-task',
        title: 'Take medicine',
        dueAt: due.toISOString(),
        remindAt: due.toISOString(),
      }),
    ],
    { nowMs: afterGraceMs },
  );
  assert.equal(planAfterGrace.length, 1);
  assert.equal(planAfterGrace[0].kind, 'overdue_daily');
});

test('waits until after custom remindAt > dueAt before scheduling overdue follow-ups or overdue_daily', () => {
  const due = new Date(2026, 11, 15, 10, 0, 0, 0);
  const customRemind = new Date(2026, 11, 16, 14, 0, 0, 0);
  const betweenDueAndCustomMs = new Date(2026, 11, 15, 15, 0, 0, 0).getTime();

  const planBeforeCustom = buildTaskReminderPlan(
    [
      makeTask({
        id: 'custom-after-due',
        title: 'Check parcel',
        dueAt: due.toISOString(),
        remindAt: customRemind.toISOString(),
      }),
    ],
    { nowMs: betweenDueAndCustomMs },
  );

  assert.equal(planBeforeCustom[0].kind, 'primary');
  assert.equal(planBeforeCustom.some((item) => item.kind === 'overdue_daily'), false);
  assert.equal(planBeforeCustom.length, 1 + OVERDUE_FOLLOWUP_DAYS);
  if (planBeforeCustom[1].trigger.type === 'date') {
    const firstFollowup = new Date(planBeforeCustom[1].trigger.timestampIso);
    assert.equal(firstFollowup.getDate(), 17);
    assert.equal(firstFollowup.getHours(), 10);
    assert.equal(firstFollowup.getMinutes(), 0);
  }

  const afterCustomMs = customRemind.getTime() + 2_000;
  const planAfterCustom = buildTaskReminderPlan(
    [
      makeTask({
        id: 'custom-after-due',
        title: 'Check parcel',
        dueAt: due.toISOString(),
        remindAt: customRemind.toISOString(),
      }),
    ],
    { nowMs: afterCustomMs },
  );
  assert.equal(planAfterCustom.length, 1);
  assert.equal(planAfterCustom[0].kind, 'overdue_daily');
  assert.deepEqual(planAfterCustom[0].trigger, { type: 'daily', hour: 10, minute: 0 });
});

test('caps scheduled notifications at maxScheduled, prioritizing primary/overdue_daily then round-robin follow-ups', () => {
  const nowMs = new Date(2026, 11, 15, 12, 0, 0, 0).getTime();
  const tasks: SchedulableTaskInput[] = [];

  for (let i = 0; i < 5; i += 1) {
    const past = new Date(2026, 11, 10 + (i % 4), 9 + i, 0, 0, 0).toISOString();
    tasks.push(makeTask({ id: `overdue-${i}`, title: `Overdue ${i}`, dueAt: past, remindAt: past }));
  }

  for (let i = 0; i < 15; i += 1) {
    const future = new Date(2026, 11, 16 + i, 10, 0, 0, 0).toISOString();
    tasks.push(
      makeTask({ id: `upcoming-${i}`, title: `Upcoming ${i}`, dueAt: future, remindAt: future }),
    );
  }

  const plan = buildTaskReminderPlan(tasks, { nowMs, maxScheduled: 56 });
  assert.equal(plan.length, 56);

  const overdueDaily = plan.filter((item) => item.kind === 'overdue_daily');
  const primaries = plan.filter((item) => item.kind === 'primary');
  const followups = plan.filter((item) => item.kind === 'overdue_followup');
  assert.equal(overdueDaily.length, 5);
  assert.equal(primaries.length, 15);
  assert.equal(followups.length, 36);

  const day1Followups = followups.filter((item) => item.identifier.endsWith(':overdue:1'));
  const day2Followups = followups.filter((item) => item.identifier.endsWith(':overdue:2'));
  const day3Followups = followups.filter((item) => item.identifier.endsWith(':overdue:3'));
  assert.equal(day1Followups.length, 15);
  assert.equal(day2Followups.length, 15);
  assert.equal(day3Followups.length, 6);
  assert.deepEqual(
    day3Followups.map((item) => item.taskId),
    ['upcoming-0', 'upcoming-1', 'upcoming-2', 'upcoming-3', 'upcoming-4', 'upcoming-5'],
  );
});
