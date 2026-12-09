import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  advanceRecurringTaskDates,
  clampRecurrenceInterval,
  type RecurrenceUnit,
} from '@/utils/tasks';

export interface ShoppingItem {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  boughtAt: string | null;
}

export interface SharedShoppingItem extends ShoppingItem {
  deletedAt: string | null;
}

export interface SyncableShoppingItem extends SharedShoppingItem {
  syncState: string;
}

export interface DriveConnection {
  fileId: string;
  accountEmail: string;
  webViewLink: string;
}

export interface TaskItem {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  recurrenceUnit: RecurrenceUnit | null;
  recurrenceInterval: number | null;
  completedAt: string | null;
  lastCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SharedTaskItem extends TaskItem {
  deletedAt: string | null;
}

export interface SyncableTaskItem extends SharedTaskItem {
  syncState: string;
}

export interface TaskInput {
  title: string;
  notes?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
  recurrenceUnit?: RecurrenceUnit | null;
  recurrenceInterval?: number | null;
}

export interface PreviousTaskRecurrenceState {
  dueAt: string | null;
  remindAt: string | null;
  lastCompletedAt: string | null;
}

export interface ToggleTaskCompletionResult {
  task: TaskItem;
  advancedRecurring: boolean;
  previousState: PreviousTaskRecurrenceState | null;
}

interface ShoppingItemRow {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  boughtAt: string | null;
}

interface SyncableShoppingItemRow extends ShoppingItemRow {
  deletedAt: string | null;
  syncState: string;
}

interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  recurrenceUnit: string | null;
  recurrenceInterval: number | null;
  completedAt: string | null;
  lastCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SyncableTaskRow extends TaskRow {
  deletedAt: string | null;
  syncState: string;
}

export async function initializeDatabase(db: SQLiteDatabase) {
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = version?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = 'wal';
      CREATE TABLE IF NOT EXISTS shopping_items (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        bought_at TEXT,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS shopping_items_visible_order
        ON shopping_items (deleted_at, bought_at, created_at);
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      PRAGMA user_version = 1;
    `);
  }

  if (currentVersion < 2) {
    await db.execAsync(`
      PRAGMA journal_mode = 'wal';
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        due_at TEXT,
        remind_at TEXT,
        recurrence_unit TEXT,
        recurrence_interval INTEGER,
        completed_at TEXT,
        last_completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS tasks_visible_order
        ON tasks (deleted_at, completed_at, due_at, created_at);
      PRAGMA user_version = 2;
    `);
  }
}

export async function getShoppingItems(db: SQLiteDatabase): Promise<ShoppingItem[]> {
  const rows = await db.getAllAsync<ShoppingItemRow>(`
    SELECT
      id,
      name,
      created_at AS createdAt,
      updated_at AS updatedAt,
      bought_at AS boughtAt
    FROM shopping_items
    WHERE deleted_at IS NULL
    ORDER BY bought_at IS NOT NULL, created_at DESC
  `);

  return rows;
}

export async function getSyncableShoppingItems(
  db: SQLiteDatabase,
): Promise<SyncableShoppingItem[]> {
  return db.getAllAsync<SyncableShoppingItemRow>(`
    SELECT
      id,
      name,
      created_at AS createdAt,
      updated_at AS updatedAt,
      bought_at AS boughtAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM shopping_items
    ORDER BY id
  `);
}

function sameSharedShoppingItem(
  first: SharedShoppingItem,
  second: SharedShoppingItem,
) {
  return (
    first.id === second.id &&
    first.name === second.name &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.boughtAt === second.boughtAt &&
    first.deletedAt === second.deletedAt
  );
}

let transactionQueue: Promise<void> = Promise.resolve();

async function runSerializedTransaction(
  db: SQLiteDatabase,
  task: () => Promise<void>,
): Promise<void> {
  const run = transactionQueue.then(() => db.withTransactionAsync(task));
  transactionQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function applySyncedShoppingItems(
  db: SQLiteDatabase,
  snapshot: SyncableShoppingItem[],
  items: SharedShoppingItem[],
): Promise<boolean> {
  const snapshotById = new Map(snapshot.map((item) => [item.id, item]));

  await runSerializedTransaction(db, async () => {
    const currentItems = await getSyncableShoppingItems(db);
    const currentById = new Map(currentItems.map((item) => [item.id, item]));

    for (const item of items) {
      const current = currentById.get(item.id);
      const previous = snapshotById.get(item.id);
      if (current && (!previous || !sameSharedShoppingItem(current, previous))) {
        continue;
      }

      await db.runAsync(
        `INSERT INTO shopping_items (
           id, name, created_at, updated_at, bought_at, deleted_at, sync_state
         )
         VALUES (?, ?, ?, ?, ?, ?, 'synced')
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           bought_at = excluded.bought_at,
           deleted_at = excluded.deleted_at,
           sync_state = 'synced'`,
        item.id,
        item.name,
        item.createdAt,
        item.updatedAt,
        item.boughtAt,
        item.deletedAt,
      );
    }
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM shopping_items WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

export async function addShoppingItem(db: SQLiteDatabase, itemName: string) {
  const name = itemName.trim();
  if (!name) {
    throw new Error('Shopping item name cannot be empty.');
  }

  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO shopping_items (id, name, created_at, updated_at, sync_state)
     VALUES (?, ?, ?, ?, 'pending')`,
    Crypto.randomUUID(),
    name,
    now,
    now,
  );
}

export async function setShoppingItemBought(
  db: SQLiteDatabase,
  itemId: string,
  bought: boolean,
) {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE shopping_items
     SET bought_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    bought ? now : null,
    now,
    itemId,
  );
}

export async function removeShoppingItem(db: SQLiteDatabase, itemId: string) {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE shopping_items
     SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    now,
    now,
    itemId,
  );
}

export async function getSetting(db: SQLiteDatabase, key: string) {
  return db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    key,
  );
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

export async function getDriveConnection(db: SQLiteDatabase): Promise<DriveConnection | null> {
  const setting = await getSetting(db, 'drive_connection');
  if (!setting) {
    return null;
  }

  const value: unknown = JSON.parse(setting.value);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('fileId' in value) ||
    typeof value.fileId !== 'string' ||
    !('accountEmail' in value) ||
    typeof value.accountEmail !== 'string' ||
    !('webViewLink' in value) ||
    typeof value.webViewLink !== 'string'
  ) {
    throw new Error('Stored Google Drive connection is invalid.');
  }

  return {
    fileId: value.fileId,
    accountEmail: value.accountEmail,
    webViewLink: value.webViewLink,
  };
}

export async function saveDriveConnection(db: SQLiteDatabase, connection: DriveConnection) {
  await setSetting(db, 'drive_connection', JSON.stringify(connection));
}

export async function deleteDriveConnection(db: SQLiteDatabase) {
  await db.runAsync('DELETE FROM app_settings WHERE key = ?', 'drive_connection');
}

export async function getOrCreateDeviceId(db: SQLiteDatabase): Promise<string> {
  const existing = await getSetting(db, 'device_id');
  const trimmed = existing?.value.trim();
  if (trimmed) {
    return trimmed;
  }

  const deviceId = Crypto.randomUUID();
  await setSetting(db, 'device_id', deviceId);
  return deviceId;
}

function normalizeRecurrenceUnit(value: string | null): RecurrenceUnit | null {
  return value === 'week' || value === 'month' ? value : null;
}

function mapTaskRow(row: TaskRow): TaskItem {
  const recurrenceUnit = normalizeRecurrenceUnit(row.recurrenceUnit);
  const recurrenceInterval =
    recurrenceUnit && typeof row.recurrenceInterval === 'number' && row.recurrenceInterval >= 1
      ? clampRecurrenceInterval(row.recurrenceInterval)
      : null;

  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    dueAt: row.dueAt,
    remindAt: row.remindAt,
    recurrenceUnit: recurrenceInterval ? recurrenceUnit : null,
    recurrenceInterval: recurrenceUnit ? recurrenceInterval : null,
    completedAt: row.completedAt,
    lastCompletedAt: row.lastCompletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeTaskInput(input: TaskInput) {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Task title cannot be empty.');
  }

  const trimmedNotes = input.notes?.trim() ?? '';
  const notes = trimmedNotes.length > 0 ? trimmedNotes : null;
  const dueAt = input.dueAt ?? null;
  const remindAt = input.remindAt ?? null;
  const recurrenceUnit =
    input.recurrenceUnit === 'week' || input.recurrenceUnit === 'month'
      ? input.recurrenceUnit
      : null;
  const recurrenceInterval = recurrenceUnit
    ? clampRecurrenceInterval(input.recurrenceInterval ?? 1)
    : null;

  return {
    title,
    notes,
    dueAt,
    remindAt,
    recurrenceUnit,
    recurrenceInterval,
  };
}

export async function getTasks(db: SQLiteDatabase): Promise<TaskItem[]> {
  const rows = await db.getAllAsync<TaskRow>(`
    SELECT
      id,
      title,
      notes,
      due_at AS dueAt,
      remind_at AS remindAt,
      recurrence_unit AS recurrenceUnit,
      recurrence_interval AS recurrenceInterval,
      completed_at AS completedAt,
      last_completed_at AS lastCompletedAt,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM tasks
    WHERE deleted_at IS NULL
    ORDER BY completed_at IS NOT NULL, due_at IS NULL, due_at ASC, created_at DESC
  `);

  return rows.map(mapTaskRow);
}

export async function getSyncableTasks(db: SQLiteDatabase): Promise<SyncableTaskItem[]> {
  const rows = await db.getAllAsync<SyncableTaskRow>(`
    SELECT
      id,
      title,
      notes,
      due_at AS dueAt,
      remind_at AS remindAt,
      recurrence_unit AS recurrenceUnit,
      recurrence_interval AS recurrenceInterval,
      completed_at AS completedAt,
      last_completed_at AS lastCompletedAt,
      created_at AS createdAt,
      updated_at AS updatedAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM tasks
    ORDER BY id
  `);

  return rows.map((row) => ({
    ...mapTaskRow(row),
    deletedAt: row.deletedAt,
    syncState: row.syncState,
  }));
}

function sameSharedTaskItem(first: SharedTaskItem, second: SharedTaskItem) {
  return (
    first.id === second.id &&
    first.title === second.title &&
    first.notes === second.notes &&
    first.dueAt === second.dueAt &&
    first.remindAt === second.remindAt &&
    first.recurrenceUnit === second.recurrenceUnit &&
    first.recurrenceInterval === second.recurrenceInterval &&
    first.completedAt === second.completedAt &&
    first.lastCompletedAt === second.lastCompletedAt &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

export async function applySyncedTasks(
  db: SQLiteDatabase,
  snapshot: SyncableTaskItem[],
  tasks: SharedTaskItem[],
): Promise<boolean> {
  const snapshotById = new Map(snapshot.map((task) => [task.id, task]));

  await runSerializedTransaction(db, async () => {
    const currentTasks = await getSyncableTasks(db);
    const currentById = new Map(currentTasks.map((task) => [task.id, task]));

    for (const task of tasks) {
      const current = currentById.get(task.id);
      const previous = snapshotById.get(task.id);
      if (current && (!previous || !sameSharedTaskItem(current, previous))) {
        continue;
      }

      await db.runAsync(
        `INSERT INTO tasks (
           id,
           title,
           notes,
           due_at,
           remind_at,
           recurrence_unit,
           recurrence_interval,
           completed_at,
           last_completed_at,
           created_at,
           updated_at,
           deleted_at,
           sync_state
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           notes = excluded.notes,
           due_at = excluded.due_at,
           remind_at = excluded.remind_at,
           recurrence_unit = excluded.recurrence_unit,
           recurrence_interval = excluded.recurrence_interval,
           completed_at = excluded.completed_at,
           last_completed_at = excluded.last_completed_at,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           sync_state = 'synced'`,
        task.id,
        task.title,
        task.notes,
        task.dueAt,
        task.remindAt,
        task.recurrenceUnit,
        task.recurrenceInterval,
        task.completedAt,
        task.lastCompletedAt,
        task.createdAt,
        task.updatedAt,
        task.deletedAt,
      );
    }
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM tasks WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

async function getTaskById(db: SQLiteDatabase, taskId: string): Promise<TaskItem | null> {
  const row = await db.getFirstAsync<TaskRow>(
    `SELECT
       id,
       title,
       notes,
       due_at AS dueAt,
       remind_at AS remindAt,
       recurrence_unit AS recurrenceUnit,
       recurrence_interval AS recurrenceInterval,
       completed_at AS completedAt,
       last_completed_at AS lastCompletedAt,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM tasks
     WHERE id = ? AND deleted_at IS NULL`,
    taskId,
  );

  return row ? mapTaskRow(row) : null;
}

export async function createTask(db: SQLiteDatabase, input: TaskInput): Promise<TaskItem> {
  const normalized = normalizeTaskInput(input);
  const now = new Date().toISOString();
  const id = Crypto.randomUUID();

  await db.runAsync(
    `INSERT INTO tasks (
       id,
       title,
       notes,
       due_at,
       remind_at,
       recurrence_unit,
       recurrence_interval,
       completed_at,
       last_completed_at,
       created_at,
       updated_at,
       sync_state
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, 'pending')`,
    id,
    normalized.title,
    normalized.notes,
    normalized.dueAt,
    normalized.remindAt,
    normalized.recurrenceUnit,
    normalized.recurrenceInterval,
    now,
    now,
  );

  return {
    id,
    title: normalized.title,
    notes: normalized.notes,
    dueAt: normalized.dueAt,
    remindAt: normalized.remindAt,
    recurrenceUnit: normalized.recurrenceUnit,
    recurrenceInterval: normalized.recurrenceInterval,
    completedAt: null,
    lastCompletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateTask(
  db: SQLiteDatabase,
  taskId: string,
  input: TaskInput,
): Promise<TaskItem | null> {
  const normalized = normalizeTaskInput(input);
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE tasks
     SET
       title = ?,
       notes = ?,
       due_at = ?,
       remind_at = ?,
       recurrence_unit = ?,
       recurrence_interval = ?,
       updated_at = ?,
       sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    normalized.title,
    normalized.notes,
    normalized.dueAt,
    normalized.remindAt,
    normalized.recurrenceUnit,
    normalized.recurrenceInterval,
    now,
    taskId,
  );

  return getTaskById(db, taskId);
}

export async function toggleTaskCompletion(
  db: SQLiteDatabase,
  taskId: string,
  now = new Date(),
): Promise<ToggleTaskCompletionResult | null> {
  const existing = await getTaskById(db, taskId);
  if (!existing) {
    return null;
  }

  const nowIso = now.toISOString();
  if (existing.recurrenceUnit && existing.recurrenceInterval) {
    const previousState: PreviousTaskRecurrenceState = {
      dueAt: existing.dueAt,
      remindAt: existing.remindAt,
      lastCompletedAt: existing.lastCompletedAt,
    };
    const nextDates = advanceRecurringTaskDates({
      dueAt: existing.dueAt,
      remindAt: existing.remindAt,
      recurrenceUnit: existing.recurrenceUnit,
      recurrenceInterval: existing.recurrenceInterval,
      now,
    });

    await db.runAsync(
      `UPDATE tasks
       SET
         due_at = ?,
         remind_at = ?,
         last_completed_at = ?,
         completed_at = NULL,
         updated_at = ?,
         sync_state = 'pending'
       WHERE id = ? AND deleted_at IS NULL`,
      nextDates.dueAt,
      nextDates.remindAt,
      nowIso,
      nowIso,
      taskId,
    );

    const updated = await getTaskById(db, taskId);
    if (!updated) {
      return null;
    }

    return {
      task: updated,
      advancedRecurring: true,
      previousState,
    };
  }

  const nextCompletedAt = existing.completedAt ? null : nowIso;
  await db.runAsync(
    `UPDATE tasks
     SET
       completed_at = ?,
       updated_at = ?,
       sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    nextCompletedAt,
    nowIso,
    taskId,
  );

  const updated = await getTaskById(db, taskId);
  if (!updated) {
    return null;
  }

  return {
    task: updated,
    advancedRecurring: false,
    previousState: null,
  };
}

export async function restoreTaskRecurrenceState(
  db: SQLiteDatabase,
  taskId: string,
  previousState: PreviousTaskRecurrenceState,
): Promise<TaskItem | null> {
  const nowIso = new Date().toISOString();
  await db.runAsync(
    `UPDATE tasks
     SET
       due_at = ?,
       remind_at = ?,
       last_completed_at = ?,
       completed_at = NULL,
       updated_at = ?,
       sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    previousState.dueAt,
    previousState.remindAt,
    previousState.lastCompletedAt,
    nowIso,
    taskId,
  );

  return getTaskById(db, taskId);
}

export async function removeTask(db: SQLiteDatabase, taskId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE tasks
     SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    now,
    now,
    taskId,
  );
}
