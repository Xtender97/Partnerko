/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildCalendarMonthGrid,
  computeAlertTimestamp,
  computeDayBeforeAtNine,
  getDefaultTaskDateTime,
  getWeekdayHeaders,
  inferAlertPreset,
  isSameInstant,
  type AlertPreset,
} from '@/utils/task-schedule';
import { advanceRecurringTaskDates } from '@/utils/tasks';

test('getDefaultTaskDateTime picks next whole hour today and 09:00 on other days', () => {
  const morningNow = new Date(2026, 11, 10, 14, 25, 0, 0);
  const todayDefault = getDefaultTaskDateTime(new Date(2026, 11, 10, 12, 0, 0, 0), morningNow);
  assert.equal(todayDefault.getHours(), 15);
  assert.equal(todayDefault.getMinutes(), 0);

  const lateNow = new Date(2026, 11, 10, 23, 30, 0, 0);
  const lateDefault = getDefaultTaskDateTime(new Date(2026, 11, 10, 12, 0, 0, 0), lateNow);
  assert.equal(lateDefault.getHours(), 23);
  assert.equal(lateDefault.getMinutes(), 55);

  const tomorrowDefault = getDefaultTaskDateTime(new Date(2026, 11, 11, 12, 0, 0, 0), morningNow);
  assert.equal(tomorrowDefault.getHours(), 9);
  assert.equal(tomorrowDefault.getMinutes(), 0);
});

test('computeAlertTimestamp and inferAlertPreset round-trip for all presets', () => {
  const dueAt = new Date(2026, 11, 15, 17, 30, 0, 0).toISOString();
  const presets: Exclude<AlertPreset, 'custom' | 'none'>[] = [
    'at_due',
    '15m_before',
    '1h_before',
    'day_before_9am',
    '1d_before',
  ];

  for (const preset of presets) {
    const remindAt = computeAlertTimestamp(dueAt, preset);
    assert.ok(remindAt);
    assert.equal(inferAlertPreset(dueAt, remindAt), preset);
  }

  const customRemind = new Date(2026, 11, 14, 12, 15, 0, 0).toISOString();
  assert.equal(inferAlertPreset(dueAt, customRemind), 'custom');
  assert.equal(inferAlertPreset(null, customRemind), 'custom');
  assert.equal(inferAlertPreset(dueAt, null), 'none');
});

test('day_before_9am handles month boundaries cleanly', () => {
  const marchFirst = new Date(2026, 2, 1, 18, 0, 0, 0).toISOString();
  const marchAlert = computeDayBeforeAtNine(marchFirst);
  assert.ok(marchAlert);
  const marchAlertDate = new Date(marchAlert);
  assert.equal(marchAlertDate.getFullYear(), 2026);
  assert.equal(marchAlertDate.getMonth(), 1);
  assert.equal(marchAlertDate.getDate(), 28);
  assert.equal(marchAlertDate.getHours(), 9);
  assert.equal(marchAlertDate.getMinutes(), 0);

  const aprilFirst = new Date(2026, 3, 1, 18, 0, 0, 0).toISOString();
  const aprilAlert = computeDayBeforeAtNine(aprilFirst);
  assert.ok(aprilAlert);
  const aprilAlertDate = new Date(aprilAlert);
  assert.equal(aprilAlertDate.getFullYear(), 2026);
  assert.equal(aprilAlertDate.getMonth(), 2);
  assert.equal(aprilAlertDate.getDate(), 31);
  assert.equal(aprilAlertDate.getHours(), 9);
});

test('advanceRecurringTaskDates preserves day_before_9am across month lengths', () => {
  const febFirstDue = new Date(2026, 1, 1, 18, 0, 0, 0).toISOString();
  const jan31Alert = computeDayBeforeAtNine(febFirstDue);
  assert.ok(jan31Alert);

  const advanced = advanceRecurringTaskDates({
    dueAt: febFirstDue,
    remindAt: jan31Alert,
    recurrenceUnit: 'month',
    recurrenceInterval: 1,
    now: new Date(2026, 1, 1, 19, 0, 0, 0),
  });

  const nextDue = new Date(advanced.dueAt);
  assert.equal(nextDue.getMonth(), 2);
  assert.equal(nextDue.getDate(), 1);
  assert.equal(nextDue.getHours(), 18);

  assert.ok(advanced.remindAt);
  const nextRemind = new Date(advanced.remindAt);
  assert.equal(nextRemind.getMonth(), 1);
  assert.equal(nextRemind.getDate(), 28);
  assert.equal(nextRemind.getHours(), 9);
  assert.equal(nextRemind.getMinutes(), 0);
});

test('buildCalendarMonthGrid builds complete weeks with localized start day', () => {
  const srHeaders = getWeekdayHeaders('sr');
  assert.equal(srHeaders.weekStartsOn, 1);
  const srGrid = buildCalendarMonthGrid(2026, 11, srHeaders.weekStartsOn);
  assert.equal(srGrid.length % 7, 0);
  assert.equal(srGrid[0]?.date.getDay(), 1);
  assert.equal(srGrid.filter((cell) => cell.inCurrentMonth).length, 31);

  const enHeaders = getWeekdayHeaders('en');
  assert.equal(enHeaders.weekStartsOn, 0);
  const enGrid = buildCalendarMonthGrid(2026, 11, enHeaders.weekStartsOn);
  assert.equal(enGrid.length % 7, 0);
  assert.equal(enGrid[0]?.date.getDay(), 0);
  assert.equal(enGrid.filter((cell) => cell.inCurrentMonth).length, 31);
});

test('isSameInstant matches identical instants regardless of ISO format', () => {
  assert.equal(
    isSameInstant('2026-12-10T18:00:00.000Z', '2026-12-10T19:00:00.000+01:00'),
    true,
  );
  assert.equal(
    isSameInstant('2026-12-10T18:00:00.000Z', '2026-12-10T17:00:00.000Z'),
    false,
  );
  assert.equal(isSameInstant(null, '2026-12-10T18:00:00.000Z'), false);
});
