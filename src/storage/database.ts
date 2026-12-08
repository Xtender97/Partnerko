import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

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

export async function initializeDatabase(db: SQLiteDatabase) {
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if ((version?.user_version ?? 0) >= 1) {
    return;
  }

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

export async function applySyncedShoppingItems(
  db: SQLiteDatabase,
  snapshot: SyncableShoppingItem[],
  items: SharedShoppingItem[],
): Promise<boolean> {
  const snapshotById = new Map(snapshot.map((item) => [item.id, item]));

  await db.withTransactionAsync(async () => {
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
