import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { deriveDisplayNameFromEmail, normalizeAuthorName } from '@/utils/author';
import {
  CUSTOM_CATEGORY_COLORS,
  isValidMonthKey,
  roundRsdAmount,
  type ReceiptLineItem,
} from '@/utils/spending';
import {
  DEFAULT_GOOGLE_TASKS_PREFIX,
  pruneImportedTaskIds,
  type GoogleTasksFilterMode,
  type GoogleTasksImportConfig,
  type ImportedGoogleTaskRecord,
} from '@/utils/google-tasks-import';
import {
  DEFAULT_SHOPPING_LIST_ID,
  MAX_SHOPPING_LIST_NAME_LENGTH,
  normalizeShoppingListColor,
  toStorageListId,
} from '@/utils/shopping-list';
import {
  advanceRecurringTaskDates,
  clampRecurrenceInterval,
  isRecurrenceUnit,
  type RecurrenceUnit,
} from '@/utils/tasks';

export interface ShoppingList {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedShoppingList extends ShoppingList {
  deletedAt: string | null;
}

export interface SyncableShoppingList extends SharedShoppingList {
  syncState: string;
}

export interface ShoppingListInput {
  name: string;
  color?: string | null;
}

export interface ShoppingItem {
  id: string;
  name: string;
  listId: string | null;
  createdBy: string | null;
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
  createdBy: string | null;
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

export interface ExpenseItem {
  id: string;
  title: string;
  amount: number;
  categoryId: string;
  spentAt: string;
  notes: string | null;
  receiptInvoiceNumber: string | null;
  receiptMerchant: string | null;
  receiptItems: ReceiptLineItem[] | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SharedExpenseItem extends ExpenseItem {
  deletedAt: string | null;
}

export interface SyncableExpenseItem extends SharedExpenseItem {
  syncState: string;
}

export interface ExpenseInput {
  title: string;
  amount: number;
  categoryId: string;
  spentAt: string;
  notes?: string | null;
  receiptInvoiceNumber?: string | null;
  receiptMerchant?: string | null;
  receiptItems?: ReceiptLineItem[] | null;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedExpenseCategory extends ExpenseCategory {
  deletedAt: string | null;
}

export interface SyncableExpenseCategory extends SharedExpenseCategory {
  syncState: string;
}

export interface MonthlyBudget {
  id: string;
  month: string;
  categoryId: string | null;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SharedMonthlyBudget extends MonthlyBudget {
  deletedAt: string | null;
}

export interface SyncableMonthlyBudget extends SharedMonthlyBudget {
  syncState: string;
}

interface ShoppingListRow {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

interface SyncableShoppingListRow extends ShoppingListRow {
  deletedAt: string | null;
  syncState: string;
}

interface ShoppingItemRow {
  id: string;
  name: string;
  listId: string | null;
  createdBy: string | null;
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
  createdBy: string | null;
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

  if (currentVersion < 3) {
    await db.execAsync(`
      PRAGMA journal_mode = 'wal';
      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        amount REAL NOT NULL,
        category_id TEXT NOT NULL,
        spent_at TEXT NOT NULL,
        notes TEXT,
        receipt_invoice_number TEXT,
        receipt_merchant TEXT,
        receipt_items_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS expenses_visible_order
        ON expenses (deleted_at, spent_at DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS expenses_receipt_invoice
        ON expenses (receipt_invoice_number);
      CREATE TABLE IF NOT EXISTS expense_categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE TABLE IF NOT EXISTS monthly_budgets (
        id TEXT PRIMARY KEY NOT NULL,
        month TEXT NOT NULL,
        category_id TEXT,
        amount REAL NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS monthly_budgets_visible_month
        ON monthly_budgets (deleted_at, month);
      PRAGMA user_version = 3;
    `);
  }

  if (currentVersion < 4) {
    await db.execAsync(`
      PRAGMA journal_mode = 'wal';
      ALTER TABLE shopping_items ADD COLUMN created_by TEXT;
      ALTER TABLE tasks ADD COLUMN created_by TEXT;
      ALTER TABLE expenses ADD COLUMN created_by TEXT;
      PRAGMA user_version = 4;
    `);
  }

  if (currentVersion < 5) {
    await db.execAsync(`
      PRAGMA journal_mode = 'wal';
      CREATE TABLE IF NOT EXISTS shopping_lists (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE INDEX IF NOT EXISTS shopping_lists_visible_order
        ON shopping_lists (deleted_at, created_at, id);
      ALTER TABLE shopping_items ADD COLUMN list_id TEXT;
      CREATE INDEX IF NOT EXISTS shopping_items_list_order
        ON shopping_items (list_id, deleted_at, bought_at, created_at);
      PRAGMA user_version = 5;
    `);
  }
}

export async function getShoppingLists(db: SQLiteDatabase): Promise<ShoppingList[]> {
  const rows = await db.getAllAsync<ShoppingListRow>(`
    SELECT
      id,
      name,
      color,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM shopping_lists
    WHERE deleted_at IS NULL
    ORDER BY created_at ASC, id ASC
  `);

  return rows.map((row) => ({
    ...row,
    color: normalizeShoppingListColor(row.color),
  }));
}

export async function getSyncableShoppingLists(
  db: SQLiteDatabase,
): Promise<SyncableShoppingList[]> {
  const rows = await db.getAllAsync<SyncableShoppingListRow>(`
    SELECT
      id,
      name,
      color,
      created_at AS createdAt,
      updated_at AS updatedAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM shopping_lists
    ORDER BY id
  `);

  return rows.map((row) => ({
    ...row,
    color: normalizeShoppingListColor(row.color),
  }));
}

function normalizeShoppingListInput(input: ShoppingListInput): {
  name: string;
  color: string;
} {
  const name = input.name.trim().slice(0, MAX_SHOPPING_LIST_NAME_LENGTH).trim();
  if (!name) {
    throw new Error('Shopping list name cannot be empty.');
  }

  return {
    name,
    color: normalizeShoppingListColor(input.color),
  };
}

export async function createShoppingList(
  db: SQLiteDatabase,
  input: ShoppingListInput,
): Promise<ShoppingList> {
  const { name, color } = normalizeShoppingListInput(input);
  const id = Crypto.randomUUID();
  const now = new Date().toISOString();

  await db.runAsync(
    `INSERT INTO shopping_lists (id, name, color, created_at, updated_at, deleted_at, sync_state)
     VALUES (?, ?, ?, ?, ?, NULL, 'pending')`,
    id,
    name,
    color,
    now,
    now,
  );

  return {
    id,
    name,
    color,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateShoppingList(
  db: SQLiteDatabase,
  listId: string,
  input: ShoppingListInput,
): Promise<ShoppingList> {
  const { name, color } = normalizeShoppingListInput(input);
  const now = new Date().toISOString();

  if (listId === DEFAULT_SHOPPING_LIST_ID) {
    const existing = await db.getFirstAsync<ShoppingListRow>(
      `SELECT
         id,
         name,
         color,
         created_at AS createdAt,
         updated_at AS updatedAt
       FROM shopping_lists
       WHERE id = ?`,
      DEFAULT_SHOPPING_LIST_ID,
    );

    await db.runAsync(
      `INSERT INTO shopping_lists (id, name, color, created_at, updated_at, deleted_at, sync_state)
       VALUES (?, ?, ?, ?, ?, NULL, 'pending')
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         color = excluded.color,
         updated_at = excluded.updated_at,
         deleted_at = NULL,
         sync_state = 'pending'`,
      DEFAULT_SHOPPING_LIST_ID,
      name,
      color,
      now,
      now,
    );

    return {
      id: DEFAULT_SHOPPING_LIST_ID,
      name,
      color,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  }

  const existing = await db.getFirstAsync<ShoppingListRow>(
    `SELECT
       id,
       name,
       color,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM shopping_lists
     WHERE id = ? AND deleted_at IS NULL`,
    listId,
  );
  if (!existing) {
    throw new Error('Shopping list not found.');
  }

  await db.runAsync(
    `UPDATE shopping_lists
     SET name = ?, color = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    name,
    color,
    now,
    listId,
  );

  return {
    id: listId,
    name,
    color,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export async function removeShoppingList(db: SQLiteDatabase, listId: string): Promise<void> {
  if (listId === DEFAULT_SHOPPING_LIST_ID) {
    throw new Error('The main shopping list cannot be deleted.');
  }

  await runSerializedTransaction(db, async () => {
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE shopping_lists
       SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
       WHERE id = ? AND deleted_at IS NULL`,
      now,
      now,
      listId,
    );
    await db.runAsync(
      `UPDATE shopping_items
       SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
       WHERE list_id = ? AND deleted_at IS NULL`,
      now,
      now,
      listId,
    );
  });
}

function sameSharedShoppingList(first: SharedShoppingList, second: SharedShoppingList) {
  return (
    first.id === second.id &&
    first.name === second.name &&
    first.color === second.color &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

async function applyShoppingListsInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableShoppingList[],
  lists: SharedShoppingList[],
): Promise<number> {
  const snapshotById = new Map(snapshot.map((list) => [list.id, list]));
  const currentLists = await getSyncableShoppingLists(db);
  const currentById = new Map(currentLists.map((list) => [list.id, list]));
  let writes = 0;

  for (const list of lists) {
    const normalizedList: SharedShoppingList = {
      ...list,
      color: normalizeShoppingListColor(list.color),
      deletedAt: list.id === DEFAULT_SHOPPING_LIST_ID ? null : list.deletedAt,
    };

    const current = currentById.get(normalizedList.id);
    const previous = snapshotById.get(normalizedList.id);
    if (current && (!previous || !sameSharedShoppingList(current, previous))) {
      continue;
    }

    if (current && sameSharedShoppingList(current, normalizedList)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync(
        "UPDATE shopping_lists SET sync_state = 'synced' WHERE id = ?",
        normalizedList.id,
      );
      writes += 1;
      continue;
    }

    await db.runAsync(
      `INSERT INTO shopping_lists (
         id, name, color, created_at, updated_at, deleted_at, sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         color = excluded.color,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         sync_state = 'synced'`,
      normalizedList.id,
      normalizedList.name,
      normalizedList.color,
      normalizedList.createdAt,
      normalizedList.updatedAt,
      normalizedList.deletedAt,
    );
    writes += 1;
  }

  return writes;
}

export async function getShoppingItems(db: SQLiteDatabase): Promise<ShoppingItem[]> {
  const rows = await db.getAllAsync<ShoppingItemRow>(`
    SELECT
      id,
      name,
      list_id AS listId,
      created_by AS createdBy,
      created_at AS createdAt,
      updated_at AS updatedAt,
      bought_at AS boughtAt
    FROM shopping_items
    WHERE deleted_at IS NULL
    ORDER BY bought_at IS NOT NULL, created_at DESC
  `);

  return rows.map((row) => ({
    ...row,
    listId: toStorageListId(row.listId),
    createdBy: row.createdBy ?? null,
  }));
}

export async function getSyncableShoppingItems(
  db: SQLiteDatabase,
): Promise<SyncableShoppingItem[]> {
  const rows = await db.getAllAsync<SyncableShoppingItemRow>(`
    SELECT
      id,
      name,
      list_id AS listId,
      created_by AS createdBy,
      created_at AS createdAt,
      updated_at AS updatedAt,
      bought_at AS boughtAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM shopping_items
    ORDER BY id
  `);

  return rows.map((row) => ({
    ...row,
    listId: toStorageListId(row.listId),
    createdBy: row.createdBy ?? null,
  }));
}

function sameSharedShoppingItem(
  first: SharedShoppingItem,
  second: SharedShoppingItem,
) {
  return (
    first.id === second.id &&
    first.name === second.name &&
    first.listId === second.listId &&
    first.createdBy === second.createdBy &&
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

export interface SyncLocalSnapshot {
  shoppingLists: SyncableShoppingList[];
  items: SyncableShoppingItem[];
  tasks: SyncableTaskItem[];
  expenses: SyncableExpenseItem[];
  expenseCategories: SyncableExpenseCategory[];
  monthlyBudgets: SyncableMonthlyBudget[];
}

export interface SharedSyncPayload {
  shoppingLists: SharedShoppingList[];
  items: SharedShoppingItem[];
  tasks: SharedTaskItem[];
  expenses: SharedExpenseItem[];
  expenseCategories: SharedExpenseCategory[];
  monthlyBudgets: SharedMonthlyBudget[];
}

export interface ApplySyncedSnapshotResult {
  hasPending: boolean;
  tasksChanged: boolean;
  writesExecuted: number;
}

export async function hasPendingLocalChanges(db: SQLiteDatabase): Promise<boolean> {
  const row = await db.getFirstAsync<{ hasPending: number }>(`
    SELECT EXISTS (
      SELECT 1 FROM shopping_lists WHERE sync_state = 'pending'
      UNION ALL
      SELECT 1 FROM shopping_items WHERE sync_state = 'pending'
      UNION ALL
      SELECT 1 FROM tasks WHERE sync_state = 'pending'
      UNION ALL
      SELECT 1 FROM expenses WHERE sync_state = 'pending'
      UNION ALL
      SELECT 1 FROM expense_categories WHERE sync_state = 'pending'
      UNION ALL
      SELECT 1 FROM monthly_budgets WHERE sync_state = 'pending'
    ) AS hasPending
  `);
  return Boolean(row?.hasPending);
}

export async function getSyncLocalSnapshot(db: SQLiteDatabase): Promise<SyncLocalSnapshot> {
  const [shoppingLists, items, tasks, expenses, expenseCategories, monthlyBudgets] =
    await Promise.all([
      getSyncableShoppingLists(db),
      getSyncableShoppingItems(db),
      getSyncableTasks(db),
      getSyncableExpenses(db),
      getSyncableExpenseCategories(db),
      getSyncableMonthlyBudgets(db),
    ]);
  return { shoppingLists, items, tasks, expenses, expenseCategories, monthlyBudgets };
}

async function applyShoppingItemsInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableShoppingItem[],
  items: SharedShoppingItem[],
): Promise<number> {
  const snapshotById = new Map(snapshot.map((item) => [item.id, item]));
  const currentItems = await getSyncableShoppingItems(db);
  const currentById = new Map(currentItems.map((item) => [item.id, item]));
  let writes = 0;

  for (const item of items) {
    const current = currentById.get(item.id);
    const previous = snapshotById.get(item.id);
    if (current && (!previous || !sameSharedShoppingItem(current, previous))) {
      continue;
    }

    if (current && sameSharedShoppingItem(current, item)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync(
        "UPDATE shopping_items SET sync_state = 'synced' WHERE id = ?",
        item.id,
      );
      writes += 1;
      continue;
    }

    await db.runAsync(
      `INSERT INTO shopping_items (
         id, name, list_id, created_by, created_at, updated_at, bought_at, deleted_at, sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         list_id = excluded.list_id,
         created_by = excluded.created_by,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         bought_at = excluded.bought_at,
         deleted_at = excluded.deleted_at,
         sync_state = 'synced'`,
      item.id,
      item.name,
      toStorageListId(item.listId),
      item.createdBy,
      item.createdAt,
      item.updatedAt,
      item.boughtAt,
      item.deletedAt,
    );
    writes += 1;
  }

  return writes;
}

export async function applySyncedShoppingItems(
  db: SQLiteDatabase,
  snapshot: SyncableShoppingItem[],
  items: SharedShoppingItem[],
): Promise<boolean> {
  await runSerializedTransaction(db, async () => {
    await applyShoppingItemsInTransaction(db, snapshot, items);
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM shopping_items WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

export async function addShoppingItem(
  db: SQLiteDatabase,
  itemName: string,
  listId?: string | null,
) {
  const name = itemName.trim();
  if (!name) {
    throw new Error('Shopping item name cannot be empty.');
  }

  const [createdBy, now] = [await getCurrentAuthorName(db), new Date().toISOString()];
  await db.runAsync(
    `INSERT INTO shopping_items (id, name, list_id, created_by, created_at, updated_at, sync_state)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    Crypto.randomUUID(),
    name,
    toStorageListId(listId),
    createdBy,
    now,
    now,
  );
}

export async function moveShoppingItemToList(
  db: SQLiteDatabase,
  itemId: string,
  targetListId: string | null,
) {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE shopping_items
     SET list_id = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    toStorageListId(targetListId),
    now,
    itemId,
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

export const GOOGLE_TASKS_IMPORT_SETTING_KEY = 'google_tasks_import';
export const GOOGLE_TASKS_IMPORTED_IDS_SETTING_KEY = 'google_tasks_imported_ids';

export async function getGoogleTasksImportConfig(
  db: SQLiteDatabase,
): Promise<GoogleTasksImportConfig | null> {
  const setting = await getSetting(db, GOOGLE_TASKS_IMPORT_SETTING_KEY);
  if (!setting) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(setting.value);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }

    const record = value as Record<string, unknown>;
    const accountEmail =
      typeof record.accountEmail === 'string' ? record.accountEmail.trim() : '';
    if (!accountEmail) {
      return null;
    }

    const filterMode: GoogleTasksFilterMode =
      record.filterMode === 'all' ? 'all' : 'prefix';
    const prefix =
      typeof record.prefix === 'string' ? record.prefix : DEFAULT_GOOGLE_TASKS_PREFIX;
    const targetListId =
      typeof record.targetListId === 'string' && record.targetListId.trim()
        ? record.targetListId.trim()
        : DEFAULT_SHOPPING_LIST_ID;
    const splitMultiItems =
      typeof record.splitMultiItems === 'boolean' ? record.splitMultiItems : true;
    const lastImportedAt =
      typeof record.lastImportedAt === 'string' && record.lastImportedAt.trim()
        ? record.lastImportedAt.trim()
        : null;
    const lastImportedCount =
      typeof record.lastImportedCount === 'number' &&
      Number.isFinite(record.lastImportedCount) &&
      record.lastImportedCount >= 0
        ? Math.floor(record.lastImportedCount)
        : 0;

    return {
      enabled: record.enabled === true,
      accountEmail,
      filterMode,
      prefix,
      targetListId,
      splitMultiItems,
      lastImportedAt,
      lastImportedCount,
    };
  } catch {
    return null;
  }
}

export async function saveGoogleTasksImportConfig(
  db: SQLiteDatabase,
  config: GoogleTasksImportConfig,
): Promise<void> {
  await setSetting(db, GOOGLE_TASKS_IMPORT_SETTING_KEY, JSON.stringify(config));
}

export async function deleteGoogleTasksImportConfig(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM app_settings WHERE key = ?', GOOGLE_TASKS_IMPORT_SETTING_KEY);
}

export async function getImportedGoogleTaskIds(
  db: SQLiteDatabase,
): Promise<ImportedGoogleTaskRecord[]> {
  const setting = await getSetting(db, GOOGLE_TASKS_IMPORTED_IDS_SETTING_KEY);
  if (!setting) {
    return [];
  }

  try {
    const value: unknown = JSON.parse(setting.value);
    if (!Array.isArray(value)) {
      return [];
    }

    const records: ImportedGoogleTaskRecord[] = [];
    for (const entry of value) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        continue;
      }
      const record = entry as Record<string, unknown>;
      const taskId = typeof record.taskId === 'string' ? record.taskId.trim() : '';
      const importedAt =
        typeof record.importedAt === 'string' ? record.importedAt.trim() : '';
      if (!taskId || !importedAt) {
        continue;
      }
      records.push({ taskId, importedAt });
    }

    return pruneImportedTaskIds(records);
  } catch {
    return [];
  }
}

export async function saveImportedGoogleTaskIds(
  db: SQLiteDatabase,
  records: ImportedGoogleTaskRecord[],
): Promise<void> {
  const pruned = pruneImportedTaskIds(records);
  await setSetting(db, GOOGLE_TASKS_IMPORTED_IDS_SETTING_KEY, JSON.stringify(pruned));
}

export const SELECTED_SHOPPING_LIST_SETTING_KEY = 'selected_shopping_list_id';

export async function getSelectedShoppingListId(db: SQLiteDatabase): Promise<string> {
  const setting = await getSetting(db, SELECTED_SHOPPING_LIST_SETTING_KEY);
  const trimmed = setting?.value.trim();
  return trimmed || DEFAULT_SHOPPING_LIST_ID;
}

export async function saveSelectedShoppingListId(
  db: SQLiteDatabase,
  listId: string,
): Promise<void> {
  const trimmed = listId.trim() || DEFAULT_SHOPPING_LIST_ID;
  await setSetting(db, SELECTED_SHOPPING_LIST_SETTING_KEY, trimmed);
}

export const PROFILE_NAME_SETTING_KEY = 'profile_name';

export async function getProfileName(db: SQLiteDatabase): Promise<string | null> {
  const setting = await getSetting(db, PROFILE_NAME_SETTING_KEY);
  return normalizeAuthorName(setting?.value ?? null);
}

export async function saveProfileName(
  db: SQLiteDatabase,
  name: string,
): Promise<string | null> {
  const normalized = normalizeAuthorName(name);
  if (!normalized) {
    await db.runAsync('DELETE FROM app_settings WHERE key = ?', PROFILE_NAME_SETTING_KEY);
    return null;
  }

  await setSetting(db, PROFILE_NAME_SETTING_KEY, normalized);
  return normalized;
}

export async function getCurrentAuthorName(db: SQLiteDatabase): Promise<string | null> {
  const profileName = await getProfileName(db);
  if (profileName) {
    return profileName;
  }

  try {
    const connection = await getDriveConnection(db);
    if (connection?.accountEmail) {
      return deriveDisplayNameFromEmail(connection.accountEmail);
    }
  } catch {
    // Fall back cleanly if the Drive connection setting is malformed.
  }

  return null;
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
  return isRecurrenceUnit(value) ? value : null;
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
    createdBy: row.createdBy ?? null,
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
  const recurrenceUnit = normalizeRecurrenceUnit(input.recurrenceUnit ?? null);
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
      created_by AS createdBy,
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
      created_by AS createdBy,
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
    first.createdBy === second.createdBy &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

async function applyTasksInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableTaskItem[],
  tasks: SharedTaskItem[],
): Promise<{ writes: number; tasksChanged: boolean }> {
  const snapshotById = new Map(snapshot.map((task) => [task.id, task]));
  const currentTasks = await getSyncableTasks(db);
  const currentById = new Map(currentTasks.map((task) => [task.id, task]));
  let writes = 0;
  let tasksChanged = false;

  for (const task of tasks) {
    const current = currentById.get(task.id);
    const previous = snapshotById.get(task.id);
    if (current && (!previous || !sameSharedTaskItem(current, previous))) {
      continue;
    }

    if (current && sameSharedTaskItem(current, task)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync("UPDATE tasks SET sync_state = 'synced' WHERE id = ?", task.id);
      writes += 1;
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
         created_by,
         created_at,
         updated_at,
         deleted_at,
         sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         notes = excluded.notes,
         due_at = excluded.due_at,
         remind_at = excluded.remind_at,
         recurrence_unit = excluded.recurrence_unit,
         recurrence_interval = excluded.recurrence_interval,
         completed_at = excluded.completed_at,
         last_completed_at = excluded.last_completed_at,
         created_by = excluded.created_by,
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
      task.createdBy,
      task.createdAt,
      task.updatedAt,
      task.deletedAt,
    );
    writes += 1;
    tasksChanged = true;
  }

  return { writes, tasksChanged };
}

export async function applySyncedTasks(
  db: SQLiteDatabase,
  snapshot: SyncableTaskItem[],
  tasks: SharedTaskItem[],
): Promise<boolean> {
  await runSerializedTransaction(db, async () => {
    await applyTasksInTransaction(db, snapshot, tasks);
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
       created_by AS createdBy,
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
  const createdBy = await getCurrentAuthorName(db);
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
       created_by,
       created_at,
       updated_at,
       sync_state
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'pending')`,
    id,
    normalized.title,
    normalized.notes,
    normalized.dueAt,
    normalized.remindAt,
    normalized.recurrenceUnit,
    normalized.recurrenceInterval,
    createdBy,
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
    createdBy,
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

interface ExpenseRow {
  id: string;
  title: string;
  amount: number;
  categoryId: string;
  spentAt: string;
  notes: string | null;
  receiptInvoiceNumber: string | null;
  receiptMerchant: string | null;
  receiptItemsJson: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SyncableExpenseRow extends ExpenseRow {
  deletedAt: string | null;
  syncState: string;
}

interface ExpenseCategoryRow {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

interface SyncableExpenseCategoryRow extends ExpenseCategoryRow {
  deletedAt: string | null;
  syncState: string;
}

interface MonthlyBudgetRow {
  id: string;
  month: string;
  categoryId: string | null;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

interface SyncableMonthlyBudgetRow extends MonthlyBudgetRow {
  deletedAt: string | null;
  syncState: string;
}

function sanitizeReceiptItems(items: ReceiptLineItem[] | null | undefined): ReceiptLineItem[] | null {
  if (!items || items.length === 0) {
    return null;
  }

  const sanitized: ReceiptLineItem[] = [];
  for (const item of items) {
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (
      !name ||
      typeof item.quantity !== 'number' ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      typeof item.unitPrice !== 'number' ||
      !Number.isFinite(item.unitPrice) ||
      typeof item.totalPrice !== 'number' ||
      !Number.isFinite(item.totalPrice)
    ) {
      continue;
    }

    sanitized.push({
      name,
      quantity: item.quantity,
      unitPrice: roundRsdAmount(item.unitPrice),
      totalPrice: roundRsdAmount(item.totalPrice),
      gtin: typeof item.gtin === 'string' && item.gtin.trim() ? item.gtin.trim() : null,
    });
  }

  return sanitized.length > 0 ? sanitized : null;
}

function parseReceiptItemsJson(raw: string | null): ReceiptLineItem[] | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    return sanitizeReceiptItems(parsed as ReceiptLineItem[]);
  } catch {
    return null;
  }
}

function mapExpenseRow(row: ExpenseRow): ExpenseItem {
  return {
    id: row.id,
    title: row.title,
    amount: roundRsdAmount(row.amount),
    categoryId: row.categoryId,
    spentAt: row.spentAt,
    notes: row.notes,
    receiptInvoiceNumber: row.receiptInvoiceNumber,
    receiptMerchant: row.receiptMerchant,
    receiptItems: parseReceiptItemsJson(row.receiptItemsJson),
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeExpenseInput(input: ExpenseInput) {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Expense title cannot be empty.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Expense amount must be greater than zero.');
  }
  const categoryId = input.categoryId.trim();
  if (!categoryId) {
    throw new Error('Expense category is required.');
  }
  const parsedSpentMs = Date.parse(input.spentAt);
  if (!Number.isFinite(parsedSpentMs)) {
    throw new Error('Expense date is invalid.');
  }

  const trimmedNotes = input.notes?.trim() ?? '';
  const trimmedInvoice = input.receiptInvoiceNumber?.trim() ?? '';
  const trimmedMerchant = input.receiptMerchant?.trim() ?? '';
  const receiptItems = sanitizeReceiptItems(input.receiptItems);

  return {
    title,
    amount: roundRsdAmount(input.amount),
    categoryId,
    spentAt: new Date(parsedSpentMs).toISOString(),
    notes: trimmedNotes.length > 0 ? trimmedNotes : null,
    receiptInvoiceNumber: trimmedInvoice.length > 0 ? trimmedInvoice : null,
    receiptMerchant: trimmedMerchant.length > 0 ? trimmedMerchant : null,
    receiptItems,
  };
}

export async function getExpenses(db: SQLiteDatabase): Promise<ExpenseItem[]> {
  const rows = await db.getAllAsync<ExpenseRow>(`
    SELECT
      id,
      title,
      amount,
      category_id AS categoryId,
      spent_at AS spentAt,
      notes,
      receipt_invoice_number AS receiptInvoiceNumber,
      receipt_merchant AS receiptMerchant,
      receipt_items_json AS receiptItemsJson,
      created_by AS createdBy,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM expenses
    WHERE deleted_at IS NULL
    ORDER BY spent_at DESC, created_at DESC
  `);

  return rows.map(mapExpenseRow);
}

export async function getSyncableExpenses(db: SQLiteDatabase): Promise<SyncableExpenseItem[]> {
  const rows = await db.getAllAsync<SyncableExpenseRow>(`
    SELECT
      id,
      title,
      amount,
      category_id AS categoryId,
      spent_at AS spentAt,
      notes,
      receipt_invoice_number AS receiptInvoiceNumber,
      receipt_merchant AS receiptMerchant,
      receipt_items_json AS receiptItemsJson,
      created_by AS createdBy,
      created_at AS createdAt,
      updated_at AS updatedAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM expenses
    ORDER BY id
  `);

  return rows.map((row) => ({
    ...mapExpenseRow(row),
    deletedAt: row.deletedAt,
    syncState: row.syncState,
  }));
}

async function getExpenseById(db: SQLiteDatabase, expenseId: string): Promise<ExpenseItem | null> {
  const row = await db.getFirstAsync<ExpenseRow>(
    `SELECT
       id,
       title,
       amount,
       category_id AS categoryId,
       spent_at AS spentAt,
       notes,
       receipt_invoice_number AS receiptInvoiceNumber,
       receipt_merchant AS receiptMerchant,
       receipt_items_json AS receiptItemsJson,
       created_by AS createdBy,
       created_at AS createdAt,
       updated_at AS updatedAt
     FROM expenses
     WHERE id = ? AND deleted_at IS NULL`,
    expenseId,
  );

  return row ? mapExpenseRow(row) : null;
}

export async function hasExpenseWithInvoiceNumber(
  db: SQLiteDatabase,
  invoiceNumber: string,
): Promise<boolean> {
  const trimmed = invoiceNumber.trim();
  if (!trimmed) {
    return false;
  }

  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM expenses
     WHERE deleted_at IS NULL AND receipt_invoice_number = ?`,
    trimmed,
  );
  return (row?.count ?? 0) > 0;
}

export async function createExpense(
  db: SQLiteDatabase,
  input: ExpenseInput,
): Promise<ExpenseItem> {
  const normalized = normalizeExpenseInput(input);
  const createdBy = await getCurrentAuthorName(db);
  const now = new Date().toISOString();
  const id = Crypto.randomUUID();
  const receiptItemsJson = normalized.receiptItems
    ? JSON.stringify(normalized.receiptItems)
    : null;

  await db.runAsync(
    `INSERT INTO expenses (
       id,
       title,
       amount,
       category_id,
       spent_at,
       notes,
       receipt_invoice_number,
       receipt_merchant,
       receipt_items_json,
       created_by,
       created_at,
       updated_at,
       sync_state
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    id,
    normalized.title,
    normalized.amount,
    normalized.categoryId,
    normalized.spentAt,
    normalized.notes,
    normalized.receiptInvoiceNumber,
    normalized.receiptMerchant,
    receiptItemsJson,
    createdBy,
    now,
    now,
  );

  return {
    id,
    title: normalized.title,
    amount: normalized.amount,
    categoryId: normalized.categoryId,
    spentAt: normalized.spentAt,
    notes: normalized.notes,
    receiptInvoiceNumber: normalized.receiptInvoiceNumber,
    receiptMerchant: normalized.receiptMerchant,
    receiptItems: normalized.receiptItems,
    createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createExpensesBatch(
  db: SQLiteDatabase,
  inputs: ExpenseInput[],
): Promise<ExpenseItem[]> {
  if (inputs.length === 0) {
    return [];
  }

  const normalizedList = inputs.map(normalizeExpenseInput);
  const createdBy = await getCurrentAuthorName(db);
  const created: ExpenseItem[] = [];

  await runSerializedTransaction(db, async () => {
    const baseMs = Date.now();
    for (let index = 0; index < normalizedList.length; index += 1) {
      const normalized = normalizedList[index];
      const timestamp = new Date(baseMs + index).toISOString();
      const id = Crypto.randomUUID();
      const receiptItemsJson = normalized.receiptItems
        ? JSON.stringify(normalized.receiptItems)
        : null;

      await db.runAsync(
        `INSERT INTO expenses (
           id,
           title,
           amount,
           category_id,
           spent_at,
           notes,
           receipt_invoice_number,
           receipt_merchant,
           receipt_items_json,
           created_by,
           created_at,
           updated_at,
           sync_state
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        id,
        normalized.title,
        normalized.amount,
        normalized.categoryId,
        normalized.spentAt,
        normalized.notes,
        normalized.receiptInvoiceNumber,
        normalized.receiptMerchant,
        receiptItemsJson,
        createdBy,
        timestamp,
        timestamp,
      );

      created.push({
        id,
        title: normalized.title,
        amount: normalized.amount,
        categoryId: normalized.categoryId,
        spentAt: normalized.spentAt,
        notes: normalized.notes,
        receiptInvoiceNumber: normalized.receiptInvoiceNumber,
        receiptMerchant: normalized.receiptMerchant,
        receiptItems: normalized.receiptItems,
        createdBy,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
  });

  return created;
}

export async function updateExpense(
  db: SQLiteDatabase,
  expenseId: string,
  input: ExpenseInput,
): Promise<ExpenseItem | null> {
  const normalized = normalizeExpenseInput(input);
  const now = new Date().toISOString();
  const receiptItemsJson = normalized.receiptItems
    ? JSON.stringify(normalized.receiptItems)
    : null;

  await db.runAsync(
    `UPDATE expenses
     SET
       title = ?,
       amount = ?,
       category_id = ?,
       spent_at = ?,
       notes = ?,
       receipt_invoice_number = ?,
       receipt_merchant = ?,
       receipt_items_json = ?,
       updated_at = ?,
       sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    normalized.title,
    normalized.amount,
    normalized.categoryId,
    normalized.spentAt,
    normalized.notes,
    normalized.receiptInvoiceNumber,
    normalized.receiptMerchant,
    receiptItemsJson,
    now,
    expenseId,
  );

  return getExpenseById(db, expenseId);
}

export async function removeExpense(db: SQLiteDatabase, expenseId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE expenses
     SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    now,
    now,
    expenseId,
  );
}

function sameSharedExpenseItem(first: SharedExpenseItem, second: SharedExpenseItem) {
  return (
    first.id === second.id &&
    first.title === second.title &&
    first.amount === second.amount &&
    first.categoryId === second.categoryId &&
    first.spentAt === second.spentAt &&
    first.notes === second.notes &&
    first.receiptInvoiceNumber === second.receiptInvoiceNumber &&
    first.receiptMerchant === second.receiptMerchant &&
    JSON.stringify(first.receiptItems) === JSON.stringify(second.receiptItems) &&
    first.createdBy === second.createdBy &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

async function applyExpensesInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableExpenseItem[],
  expenses: SharedExpenseItem[],
): Promise<number> {
  const snapshotById = new Map(snapshot.map((expense) => [expense.id, expense]));
  const currentExpenses = await getSyncableExpenses(db);
  const currentById = new Map(currentExpenses.map((expense) => [expense.id, expense]));
  let writes = 0;

  for (const expense of expenses) {
    const current = currentById.get(expense.id);
    const previous = snapshotById.get(expense.id);
    if (current && (!previous || !sameSharedExpenseItem(current, previous))) {
      continue;
    }

    if (current && sameSharedExpenseItem(current, expense)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync("UPDATE expenses SET sync_state = 'synced' WHERE id = ?", expense.id);
      writes += 1;
      continue;
    }

    const receiptItemsJson = expense.receiptItems
      ? JSON.stringify(expense.receiptItems)
      : null;

    await db.runAsync(
      `INSERT INTO expenses (
         id,
         title,
         amount,
         category_id,
         spent_at,
         notes,
         receipt_invoice_number,
         receipt_merchant,
         receipt_items_json,
         created_by,
         created_at,
         updated_at,
         deleted_at,
         sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         amount = excluded.amount,
         category_id = excluded.category_id,
         spent_at = excluded.spent_at,
         notes = excluded.notes,
         receipt_invoice_number = excluded.receipt_invoice_number,
         receipt_merchant = excluded.receipt_merchant,
         receipt_items_json = excluded.receipt_items_json,
         created_by = excluded.created_by,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         sync_state = 'synced'`,
      expense.id,
      expense.title,
      roundRsdAmount(expense.amount),
      expense.categoryId,
      expense.spentAt,
      expense.notes,
      expense.receiptInvoiceNumber,
      expense.receiptMerchant,
      receiptItemsJson,
      expense.createdBy,
      expense.createdAt,
      expense.updatedAt,
      expense.deletedAt,
    );
    writes += 1;
  }

  return writes;
}

export async function applySyncedExpenses(
  db: SQLiteDatabase,
  snapshot: SyncableExpenseItem[],
  expenses: SharedExpenseItem[],
): Promise<boolean> {
  await runSerializedTransaction(db, async () => {
    await applyExpensesInTransaction(db, snapshot, expenses);
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM expenses WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

export async function getExpenseCategories(db: SQLiteDatabase): Promise<ExpenseCategory[]> {
  return db.getAllAsync<ExpenseCategoryRow>(`
    SELECT
      id,
      name,
      color,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM expense_categories
    WHERE deleted_at IS NULL
    ORDER BY name COLLATE NOCASE ASC
  `);
}

export async function getSyncableExpenseCategories(
  db: SQLiteDatabase,
): Promise<SyncableExpenseCategory[]> {
  return db.getAllAsync<SyncableExpenseCategoryRow>(`
    SELECT
      id,
      name,
      color,
      created_at AS createdAt,
      updated_at AS updatedAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM expense_categories
    ORDER BY id
  `);
}

export async function createExpenseCategory(
  db: SQLiteDatabase,
  input: { name: string; color: string },
): Promise<ExpenseCategory> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Category name cannot be empty.');
  }

  const color = CUSTOM_CATEGORY_COLORS.includes(input.color)
    ? input.color
    : CUSTOM_CATEGORY_COLORS[0];
  const now = new Date().toISOString();
  const id = `custom-${Crypto.randomUUID()}`;

  await db.runAsync(
    `INSERT INTO expense_categories (id, name, color, created_at, updated_at, sync_state)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    id,
    name,
    color,
    now,
    now,
  );

  return { id, name, color, createdAt: now, updatedAt: now };
}

export async function removeExpenseCategory(
  db: SQLiteDatabase,
  categoryId: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE expense_categories
     SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    now,
    now,
    categoryId,
  );
}

function sameSharedExpenseCategory(
  first: SharedExpenseCategory,
  second: SharedExpenseCategory,
) {
  return (
    first.id === second.id &&
    first.name === second.name &&
    first.color === second.color &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

async function applyExpenseCategoriesInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableExpenseCategory[],
  categories: SharedExpenseCategory[],
): Promise<number> {
  const snapshotById = new Map(snapshot.map((category) => [category.id, category]));
  const currentCategories = await getSyncableExpenseCategories(db);
  const currentById = new Map(currentCategories.map((category) => [category.id, category]));
  let writes = 0;

  for (const category of categories) {
    const current = currentById.get(category.id);
    const previous = snapshotById.get(category.id);
    if (current && (!previous || !sameSharedExpenseCategory(current, previous))) {
      continue;
    }

    if (current && sameSharedExpenseCategory(current, category)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync(
        "UPDATE expense_categories SET sync_state = 'synced' WHERE id = ?",
        category.id,
      );
      writes += 1;
      continue;
    }

    await db.runAsync(
      `INSERT INTO expense_categories (
         id, name, color, created_at, updated_at, deleted_at, sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         color = excluded.color,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         sync_state = 'synced'`,
      category.id,
      category.name,
      category.color,
      category.createdAt,
      category.updatedAt,
      category.deletedAt,
    );
    writes += 1;
  }

  return writes;
}

export async function applySyncedExpenseCategories(
  db: SQLiteDatabase,
  snapshot: SyncableExpenseCategory[],
  categories: SharedExpenseCategory[],
): Promise<boolean> {
  await runSerializedTransaction(db, async () => {
    await applyExpenseCategoriesInTransaction(db, snapshot, categories);
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM expense_categories WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

export function monthlyBudgetId(month: string, categoryId: string | null): string {
  return `${month}::${categoryId ?? 'total'}`;
}

export async function getMonthlyBudgets(
  db: SQLiteDatabase,
  month?: string,
): Promise<MonthlyBudget[]> {
  if (month) {
    const rows = await db.getAllAsync<MonthlyBudgetRow>(
      `SELECT
         id,
         month,
         category_id AS categoryId,
         amount,
         created_at AS createdAt,
         updated_at AS updatedAt
       FROM monthly_budgets
       WHERE deleted_at IS NULL AND month = ?
       ORDER BY category_id IS NOT NULL, category_id ASC`,
      month,
    );
    return rows.map((row) => ({ ...row, amount: roundRsdAmount(row.amount) }));
  }

  const rows = await db.getAllAsync<MonthlyBudgetRow>(`
    SELECT
      id,
      month,
      category_id AS categoryId,
      amount,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM monthly_budgets
    WHERE deleted_at IS NULL
    ORDER BY month DESC, category_id IS NOT NULL, category_id ASC
  `);
  return rows.map((row) => ({ ...row, amount: roundRsdAmount(row.amount) }));
}

export async function getSyncableMonthlyBudgets(
  db: SQLiteDatabase,
): Promise<SyncableMonthlyBudget[]> {
  const rows = await db.getAllAsync<SyncableMonthlyBudgetRow>(`
    SELECT
      id,
      month,
      category_id AS categoryId,
      amount,
      created_at AS createdAt,
      updated_at AS updatedAt,
      deleted_at AS deletedAt,
      sync_state AS syncState
    FROM monthly_budgets
    ORDER BY id
  `);
  return rows.map((row) => ({ ...row, amount: roundRsdAmount(row.amount) }));
}

export async function upsertMonthlyBudget(
  db: SQLiteDatabase,
  month: string,
  categoryId: string | null,
  amount: number,
): Promise<MonthlyBudget> {
  if (!isValidMonthKey(month)) {
    throw new Error('Budget month must use YYYY-MM format.');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Budget amount must be greater than zero.');
  }

  const normalizedCategoryId = categoryId?.trim() || null;
  const roundedAmount = roundRsdAmount(amount);
  const id = monthlyBudgetId(month, normalizedCategoryId);
  const now = new Date().toISOString();

  await db.runAsync(
    `INSERT INTO monthly_budgets (
       id, month, category_id, amount, created_at, updated_at, deleted_at, sync_state
     )
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'pending')
     ON CONFLICT(id) DO UPDATE SET
       amount = excluded.amount,
       updated_at = excluded.updated_at,
       deleted_at = NULL,
       sync_state = 'pending'`,
    id,
    month,
    normalizedCategoryId,
    roundedAmount,
    now,
    now,
  );

  return {
    id,
    month,
    categoryId: normalizedCategoryId,
    amount: roundedAmount,
    createdAt: now,
    updatedAt: now,
  };
}

export async function removeMonthlyBudget(
  db: SQLiteDatabase,
  month: string,
  categoryId: string | null,
): Promise<void> {
  const id = monthlyBudgetId(month, categoryId?.trim() || null);
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE monthly_budgets
     SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
     WHERE id = ? AND deleted_at IS NULL`,
    now,
    now,
    id,
  );
}

export async function saveMonthlyBudgetsForMonth(
  db: SQLiteDatabase,
  month: string,
  entries: { categoryId: string | null; amount: number | null }[],
): Promise<void> {
  if (!isValidMonthKey(month)) {
    throw new Error('Budget month must use YYYY-MM format.');
  }

  await runSerializedTransaction(db, async () => {
    const now = new Date().toISOString();
    for (const entry of entries) {
      const normalizedCategoryId = entry.categoryId?.trim() || null;
      const id = monthlyBudgetId(month, normalizedCategoryId);
      if (entry.amount === null) {
        await db.runAsync(
          `UPDATE monthly_budgets
           SET deleted_at = ?, updated_at = ?, sync_state = 'pending'
           WHERE id = ? AND deleted_at IS NULL`,
          now,
          now,
          id,
        );
      } else {
        if (!Number.isFinite(entry.amount) || entry.amount <= 0) {
          throw new Error('Budget amount must be greater than zero.');
        }
        const roundedAmount = roundRsdAmount(entry.amount);
        await db.runAsync(
          `INSERT INTO monthly_budgets (
             id, month, category_id, amount, created_at, updated_at, deleted_at, sync_state
           )
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'pending')
           ON CONFLICT(id) DO UPDATE SET
             amount = excluded.amount,
             updated_at = excluded.updated_at,
             deleted_at = NULL,
             sync_state = 'pending'`,
          id,
          month,
          normalizedCategoryId,
          roundedAmount,
          now,
          now,
        );
      }
    }
  });
}

function sameSharedMonthlyBudget(first: SharedMonthlyBudget, second: SharedMonthlyBudget) {
  return (
    first.id === second.id &&
    first.month === second.month &&
    first.categoryId === second.categoryId &&
    first.amount === second.amount &&
    first.createdAt === second.createdAt &&
    first.updatedAt === second.updatedAt &&
    first.deletedAt === second.deletedAt
  );
}

async function applyMonthlyBudgetsInTransaction(
  db: SQLiteDatabase,
  snapshot: SyncableMonthlyBudget[],
  budgets: SharedMonthlyBudget[],
): Promise<number> {
  const snapshotById = new Map(snapshot.map((budget) => [budget.id, budget]));
  const currentBudgets = await getSyncableMonthlyBudgets(db);
  const currentById = new Map(currentBudgets.map((budget) => [budget.id, budget]));
  let writes = 0;

  for (const budget of budgets) {
    const current = currentById.get(budget.id);
    const previous = snapshotById.get(budget.id);
    if (current && (!previous || !sameSharedMonthlyBudget(current, previous))) {
      continue;
    }

    if (current && sameSharedMonthlyBudget(current, budget)) {
      if (current.syncState === 'synced') {
        continue;
      }
      await db.runAsync(
        "UPDATE monthly_budgets SET sync_state = 'synced' WHERE id = ?",
        budget.id,
      );
      writes += 1;
      continue;
    }

    await db.runAsync(
      `INSERT INTO monthly_budgets (
         id, month, category_id, amount, created_at, updated_at, deleted_at, sync_state
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 'synced')
       ON CONFLICT(id) DO UPDATE SET
         month = excluded.month,
         category_id = excluded.category_id,
         amount = excluded.amount,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         sync_state = 'synced'`,
      budget.id,
      budget.month,
      budget.categoryId,
      roundRsdAmount(budget.amount),
      budget.createdAt,
      budget.updatedAt,
      budget.deletedAt,
    );
    writes += 1;
  }

  return writes;
}

export async function applySyncedMonthlyBudgets(
  db: SQLiteDatabase,
  snapshot: SyncableMonthlyBudget[],
  budgets: SharedMonthlyBudget[],
): Promise<boolean> {
  await runSerializedTransaction(db, async () => {
    await applyMonthlyBudgetsInTransaction(db, snapshot, budgets);
  });

  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM monthly_budgets WHERE sync_state = 'pending'",
  );
  return (pending?.count ?? 0) > 0;
}

export async function applySyncedSnapshot(
  db: SQLiteDatabase,
  snapshot: SyncLocalSnapshot,
  incoming: SharedSyncPayload,
): Promise<ApplySyncedSnapshotResult> {
  let writesExecuted = 0;
  let tasksChanged = false;

  await runSerializedTransaction(db, async () => {
    writesExecuted += await applyShoppingListsInTransaction(
      db,
      snapshot.shoppingLists,
      incoming.shoppingLists,
    );
    writesExecuted += await applyShoppingItemsInTransaction(db, snapshot.items, incoming.items);
    const taskResult = await applyTasksInTransaction(db, snapshot.tasks, incoming.tasks);
    writesExecuted += taskResult.writes;
    tasksChanged = taskResult.tasksChanged;
    writesExecuted += await applyExpensesInTransaction(db, snapshot.expenses, incoming.expenses);
    writesExecuted += await applyExpenseCategoriesInTransaction(
      db,
      snapshot.expenseCategories,
      incoming.expenseCategories,
    );
    writesExecuted += await applyMonthlyBudgetsInTransaction(
      db,
      snapshot.monthlyBudgets,
      incoming.monthlyBudgets,
    );
  });

  const hasPending = await hasPendingLocalChanges(db);
  return { hasPending, tasksChanged, writesExecuted };
}
