/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addShoppingItem,
  createShoppingList,
  getSelectedShoppingListId,
  getShoppingItems,
  getShoppingLists,
  getSyncableShoppingItems,
  getSyncableShoppingLists,
  hasPendingLocalChanges,
  initializeDatabase,
  moveShoppingItemToList,
  removeShoppingList,
  saveSelectedShoppingListId,
  updateShoppingList,
} from '@/storage/database';
import {
  DEFAULT_SHOPPING_LIST_ID,
  resolveItemListId,
  resolveShoppingLists,
  SHOPPING_LIST_COLORS,
} from '@/utils/shopping-list';
import { createTestDatabase, MockSQLiteDatabase } from './helpers/mock-sqlite';

test('SQLite v4 to v5 migration preserves existing shopping items in the default list', async () => {
  const mockDb = new MockSQLiteDatabase();
  try {
    await mockDb.execAsync(`
      CREATE TABLE shopping_items (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        bought_at TEXT,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending',
        created_by TEXT
      );
      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      CREATE TABLE tasks (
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
        sync_state TEXT NOT NULL DEFAULT 'pending',
        created_by TEXT
      );
      CREATE TABLE expenses (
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
        sync_state TEXT NOT NULL DEFAULT 'pending',
        created_by TEXT
      );
      CREATE TABLE expense_categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      CREATE TABLE monthly_budgets (
        id TEXT PRIMARY KEY NOT NULL,
        month TEXT NOT NULL,
        category_id TEXT,
        amount REAL NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_state TEXT NOT NULL DEFAULT 'pending'
      );
      INSERT INTO shopping_items (id, name, created_at, updated_at, bought_at, deleted_at, sync_state, created_by)
      VALUES ('legacy-item', 'Mleko', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', NULL, NULL, 'synced', 'Ana');
      PRAGMA user_version = 4;
    `);

    const db = mockDb.asSQLiteDatabase();
    await initializeDatabase(db);

    const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    assert.equal(versionRow?.user_version, 5);

    const items = await getShoppingItems(db);
    assert.equal(items.length, 1);
    assert.equal(items[0]?.id, 'legacy-item');
    assert.equal(items[0]?.name, 'Mleko');
    assert.equal(items[0]?.listId, null);

    const lists = await getShoppingLists(db);
    assert.deepEqual(lists, []);
  } finally {
    mockDb.close();
  }
});

test('createShoppingList, updateShoppingList (custom and default), moveShoppingItemToList, and removeShoppingList', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();

    // Default list cannot be deleted.
    await assert.rejects(() => removeShoppingList(db, DEFAULT_SHOPPING_LIST_ID));

    // Create a custom list and check hasPendingLocalChanges.
    const pharmacy = await createShoppingList(db, { name: '  Apoteka  ', color: '#4D738A' });
    assert.equal(pharmacy.name, 'Apoteka');
    assert.equal(pharmacy.color, '#4D738A');
    assert.equal(await hasPendingLocalChanges(db), true);

    // Rename & recolor the default list (upserts 'default' row).
    const updatedDefault = await updateShoppingList(db, DEFAULT_SHOPPING_LIST_ID, {
      name: 'Supermarket',
      color: '#B86E52',
    });
    assert.equal(updatedDefault.id, DEFAULT_SHOPPING_LIST_ID);
    assert.equal(updatedDefault.name, 'Supermarket');
    assert.equal(updatedDefault.color, '#B86E52');

    // Update custom list.
    const renamedPharmacy = await updateShoppingList(db, pharmacy.id, {
      name: 'Benu Apoteka',
      color: 'invalid-color',
    });
    assert.equal(renamedPharmacy.name, 'Benu Apoteka');
    assert.equal(renamedPharmacy.color, SHOPPING_LIST_COLORS[0]);
    assert.equal(renamedPharmacy.createdAt, pharmacy.createdAt);

    // Add items to default and custom list, then move one between lists.
    await addShoppingItem(db, 'Hleb', DEFAULT_SHOPPING_LIST_ID);
    await addShoppingItem(db, 'Aspirin', pharmacy.id);

    let items = await getShoppingItems(db);
    const bread = items.find((item) => item.name === 'Hleb');
    const aspirin = items.find((item) => item.name === 'Aspirin');
    assert.ok(bread && aspirin);
    assert.equal(bread.listId, null);
    assert.equal(aspirin.listId, pharmacy.id);

    await moveShoppingItemToList(db, bread.id, pharmacy.id);
    items = await getShoppingItems(db);
    assert.equal(items.find((item) => item.id === bread.id)?.listId, pharmacy.id);

    // Deleting custom list soft-deletes both the list and its items.
    await removeShoppingList(db, pharmacy.id);
    const visibleLists = await getShoppingLists(db);
    assert.equal(visibleLists.some((list) => list.id === pharmacy.id), false);
    assert.equal(visibleLists.some((list) => list.id === DEFAULT_SHOPPING_LIST_ID), true);

    const visibleItems = await getShoppingItems(db);
    assert.equal(visibleItems.length, 0);

    const syncableLists = await getSyncableShoppingLists(db);
    const deletedListRow = syncableLists.find((list) => list.id === pharmacy.id);
    assert.ok(deletedListRow?.deletedAt);
    assert.equal(deletedListRow.syncState, 'pending');

    const syncableItems = await getSyncableShoppingItems(db);
    assert.equal(syncableItems.every((item) => item.deletedAt !== null), true);
  } finally {
    testDb.close();
  }
});

test('hasPendingLocalChanges detects pending shopping_lists edits even with no item changes', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    assert.equal(await hasPendingLocalChanges(db), false);

    const created = await createShoppingList(db, { name: 'IKEA', color: '#42674F' });
    assert.equal(await hasPendingLocalChanges(db), true);

    await db.runAsync(
      "UPDATE shopping_lists SET sync_state = 'synced' WHERE id = ?",
      created.id,
    );
    assert.equal(await hasPendingLocalChanges(db), false);
  } finally {
    testDb.close();
  }
});

test('resolveShoppingLists orders default first then custom lists, and resolveItemListId falls back safely', async () => {
  const fallbackLists = resolveShoppingLists([], 'Glavna lista');
  assert.equal(fallbackLists.length, 1);
  assert.equal(fallbackLists[0]?.id, DEFAULT_SHOPPING_LIST_ID);
  assert.equal(fallbackLists[0]?.name, 'Glavna lista');
  assert.equal(fallbackLists[0]?.isDefault, true);
  assert.equal(fallbackLists[0]?.color, SHOPPING_LIST_COLORS[0]);

  const resolved = resolveShoppingLists(
    [
      {
        id: 'list-b',
        name: 'IKEA',
        color: '#4D738A',
        createdAt: '2026-12-02T10:00:00.000Z',
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: DEFAULT_SHOPPING_LIST_ID,
        name: 'Pijaca i market',
        color: '#B86E52',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-03T10:00:00.000Z',
      },
      {
        id: 'list-a',
        name: 'DM',
        color: '#7E6586',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
      },
    ],
    'Glavna lista',
  );

  assert.deepEqual(
    resolved.map((list) => list.id),
    [DEFAULT_SHOPPING_LIST_ID, 'list-a', 'list-b'],
  );
  assert.equal(resolved[0]?.name, 'Pijaca i market');
  assert.equal(resolved[0]?.isDefault, true);

  const activeIds = new Set(resolved.map((list) => list.id));
  assert.equal(resolveItemListId(null, activeIds), DEFAULT_SHOPPING_LIST_ID);
  assert.equal(resolveItemListId('list-a', activeIds), 'list-a');
  // Orphaned item whose list was deleted remotely falls back to default list.
  assert.equal(resolveItemListId('deleted-list-id', activeIds), DEFAULT_SHOPPING_LIST_ID);
});

test('selected shopping list ID persists locally in app_settings', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    assert.equal(await getSelectedShoppingListId(db), DEFAULT_SHOPPING_LIST_ID);

    await saveSelectedShoppingListId(db, 'list-dm');
    assert.equal(await getSelectedShoppingListId(db), 'list-dm');
  } finally {
    testDb.close();
  }
});
