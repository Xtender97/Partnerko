/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SyncCoordinator } from '@/services/sync-coordinator';
import type { SyncResult } from '@/services/sync-engine';

interface FakeTimer {
  id: number;
  fn: () => void;
  fireAt: number;
}

function createFakeClock() {
  let currentMs = 10_000;
  let nextId = 1;
  const timers = new Map<number, FakeTimer>();

  return {
    now: () => currentMs,
    setTimeoutFn: ((fn: () => void, delayMs: number) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, { id, fn, fireAt: currentMs + delayMs });
      return id as unknown as ReturnType<typeof setTimeout>;
    }),
    clearTimeoutFn: ((timer: ReturnType<typeof setTimeout>) => {
      timers.delete(timer as unknown as number);
    }),
    advanceBy: async (ms: number) => {
      currentMs += ms;
      const due = [...timers.values()]
        .filter((t) => t.fireAt <= currentMs)
        .sort((a, b) => a.fireAt - b.fireAt);
      for (const timer of due) {
        if (timers.has(timer.id)) {
          timers.delete(timer.id);
          timer.fn();
        }
      }
      await Promise.resolve();
      await Promise.resolve();
    },
    pendingTimerCount: () => timers.size,
  };
}

function createOkResult(overrides: Partial<SyncResult> = {}): SyncResult {
  return {
    itemCount: 1,
    taskCount: 0,
    expenseCount: 0,
    syncedAt: '2026-12-10T20:00:00.000Z',
    partnerDevices: [
      {
        deviceId: 'partner-dev',
        accountEmail: 'partner@example.com',
        pushToken: 'ExponentPushToken[partner]',
        language: 'sr',
        updatedAt: '2026-12-10T20:00:00.000Z',
      },
    ],
    usedFastNoOp: false,
    didRemoteChange: true,
    tasksChanged: false,
    ...overrides,
  };
}

test('rapid edits debounce into 1 sync and batch pendingNotifyEvents', async () => {
  const clock = createFakeClock();
  let runCount = 0;
  const sentNotifications: unknown[] = [];

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => true,
    hasPendingChanges: async () => false,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      return createOkResult();
    },
    notifyPartner: (_devices, events) => {
      sentNotifications.push(events);
    },
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    editDebounceMs: 500,
  });

  coordinator.enqueueNotifyEvents([{ type: 'added', itemName: 'Mleko' }]);
  await coordinator.requestSync('edit');
  await clock.advanceBy(200);
  coordinator.enqueueNotifyEvents([{ type: 'added', itemName: 'Hleb' }]);
  await coordinator.requestSync('edit');
  await clock.advanceBy(200);
  coordinator.enqueueNotifyEvents([{ type: 'bought', itemName: 'Jaja' }]);
  await coordinator.requestSync('edit');

  assert.equal(runCount, 0);
  await clock.advanceBy(499);
  assert.equal(runCount, 0);
  await clock.advanceBy(1);

  assert.equal(runCount, 1);
  assert.equal(sentNotifications.length, 1);
  assert.deepEqual(sentNotifications[0], [
    { type: 'added', itemName: 'Mleko' },
    { type: 'added', itemName: 'Hleb' },
    { type: 'bought', itemName: 'Jaja' },
  ]);
  coordinator.dispose();
});

test('flushPendingSync runs debounced edit immediately without duplicate timer execution', async () => {
  const clock = createFakeClock();
  let runCount = 0;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => true,
    hasPendingChanges: async () => false,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      return createOkResult();
    },
    notifyPartner: () => {},
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    editDebounceMs: 500,
  });

  await coordinator.requestSync('edit');
  assert.equal(clock.pendingTimerCount(), 1);

  await coordinator.flushPendingSync();
  assert.equal(runCount, 1);
  assert.equal(clock.pendingTimerCount(), 0);

  await clock.advanceBy(1_000);
  assert.equal(runCount, 1);
  coordinator.dispose();
});

test('focus cooldown skips redundant syncs when clean, but syncs when local changes are pending', async () => {
  const clock = createFakeClock();
  let runCount = 0;
  let pendingChanges = false;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => true,
    hasPendingChanges: async () => pendingChanges,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      return createOkResult();
    },
    notifyPartner: () => {},
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    focusCooldownMs: 15_000,
  });

  await coordinator.requestSync('focus');
  assert.equal(runCount, 1);

  // Within cooldown with no pending local changes -> skipped.
  await clock.advanceBy(5_000);
  await coordinator.requestSync('focus');
  assert.equal(runCount, 1);

  // Within cooldown WITH pending local changes -> syncs immediately.
  pendingChanges = true;
  await coordinator.requestSync('focus');
  assert.equal(runCount, 2);
  pendingChanges = false;

  // Past cooldown -> syncs again.
  await clock.advanceBy(15_000);
  await coordinator.requestSync('focus');
  assert.equal(runCount, 3);
  coordinator.dispose();
});

test('manual and push triggers bypass cooldown and coalesce concurrent requests', async () => {
  const clock = createFakeClock();
  let runCount = 0;
  let releaseSync: (() => void) | null = null;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => true,
    hasPendingChanges: async () => false,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      if (runCount === 1) {
        await new Promise<void>((resolve) => {
          releaseSync = resolve;
        });
      }
      return createOkResult();
    },
    notifyPartner: () => {},
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    focusCooldownMs: 15_000,
  });

  // Start first manual sync and leave it in flight.
  const firstRun = coordinator.requestSync('manual');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(coordinator.getState().status, 'syncing');

  // Fire multiple push/manual requests while first run is active -> coalesced into 1 resync.
  const secondRun = coordinator.requestSync('push');
  const thirdRun = coordinator.requestSync('push');
  const fourthRun = coordinator.requestSync('manual');

  const release = releaseSync as (() => void) | null;
  if (release) {
    release();
  }
  await Promise.all([firstRun, secondRun, thirdRun, fourthRun]);

  assert.equal(runCount, 2);
  assert.equal(coordinator.getState().status, 'synced');

  // Calling manual immediately during cooldown still runs.
  await coordinator.requestSync('manual');
  assert.equal(runCount, 3);
  coordinator.dispose();
});

test('handleConnectionChanged(false) resets state to disconnected and cancels pending edits', async () => {
  const clock = createFakeClock();
  let runCount = 0;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => false,
    hasPendingChanges: async () => false,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      return createOkResult();
    },
    notifyPartner: () => {},
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    editDebounceMs: 500,
  });

  coordinator.enqueueNotifyEvents([{ type: 'added', itemName: 'Kafa' }]);
  await coordinator.requestSync('edit');
  assert.equal(clock.pendingTimerCount(), 1);

  coordinator.handleConnectionChanged(false);
  assert.equal(coordinator.getState().status, 'disconnected');
  assert.equal(clock.pendingTimerCount(), 0);

  await clock.advanceBy(1_000);
  assert.equal(runCount, 0);
  coordinator.dispose();
});

test('foreground trigger bypasses focus cooldown when connected and sets disconnected when not', async () => {
  const clock = createFakeClock();
  let runCount = 0;
  let connected = true;

  const coordinator = new SyncCoordinator({
    hasDriveConnection: async () => connected,
    hasPendingChanges: async () => false,
    getLocalDevice: async () => ({ deviceId: 'dev-1', pushToken: null, language: 'sr' }),
    runSync: async () => {
      runCount += 1;
      return createOkResult();
    },
    notifyPartner: () => {},
    now: clock.now,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn,
    focusCooldownMs: 15_000,
  });

  await coordinator.requestSync('focus');
  assert.equal(runCount, 1);

  // Immediately within focusCooldownMs, 'foreground' must still run.
  await clock.advanceBy(2_000);
  await coordinator.requestSync('foreground');
  assert.equal(runCount, 2);

  // When disconnected, 'foreground' must not call runSync and should report disconnected.
  connected = false;
  coordinator.enqueueNotifyEvents([{ type: 'added', itemName: 'Hleb' }]);
  await coordinator.requestSync('foreground');
  assert.equal(runCount, 2);
  assert.equal(coordinator.getState().status, 'disconnected');
  coordinator.dispose();
});
