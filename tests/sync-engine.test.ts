/// <reference types="node" />
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, test } from 'node:test';

import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
  parseSharedShoppingFile,
  resetDriveSyncCache,
  runDriveSync,
  setCachedDriveAccessToken,
  shoppingListContents,
  type ComputeHashFn,
  type DriveAccess,
  type HashAlgorithm,
} from '@/services/sync-engine';
import {
  addShoppingItem,
  applySyncedSnapshot,
  createExpense,
  createExpenseCategory,
  createShoppingList,
  createTask,
  getShoppingItems,
  getShoppingLists,
  getSyncLocalSnapshot,
  getTasks,
  saveDriveConnection,
  toggleTaskCompletion,
  updateShoppingList,
  upsertMonthlyBudget,
} from '@/storage/database';
import { createTestDatabase } from './helpers/mock-sqlite';

const computeNodeHash: ComputeHashFn = async (algorithm: HashAlgorithm, value: string) => {
  const nodeAlg = algorithm === 'SHA-256' ? 'sha256' : 'md5';
  return crypto.createHash(nodeAlg).update(value, 'utf8').digest('hex');
};

function md5(value: string): string {
  return crypto.createHash('md5').update(value, 'utf8').digest('hex');
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

interface RecordedRequest {
  method: string;
  url: string;
  authorization: string | null;
}

class MockDriveServer {
  version = 1;
  content: string;
  requests: RecordedRequest[] = [];
  force401Next = false;
  staleMediaOnce: string | null = null;
  onPatch?: (server: MockDriveServer, body: string) => void;
  onMediaRead?: (server: MockDriveServer) => Promise<void> | void;

  constructor(initialContent: string) {
    this.content = initialContent;
  }

  getFetch(): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      this.requests.push({
        method,
        url,
        authorization: headers.get('Authorization'),
      });

      if (this.force401Next) {
        this.force401Next = false;
        return new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'GET' && url.includes('alt=media')) {
        if (this.onMediaRead) {
          await this.onMediaRead(this);
        }
        const body = this.staleMediaOnce ?? this.content;
        this.staleMediaOnce = null;
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (method === 'GET' && url.includes('fields=')) {
        return new Response(
          JSON.stringify({
            version: String(this.version),
            md5Checksum: md5(this.content),
            sha256Checksum: sha256(this.content),
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      if (method === 'PATCH' && url.includes('uploadType=media')) {
        const body = typeof init?.body === 'string' ? init.body : '';
        this.version += 1;
        this.content = body;
        if (this.onPatch) {
          this.onPatch(this, body);
        }
        return new Response(
          JSON.stringify({
            version: String(this.version),
            md5Checksum: md5(this.content),
            sha256Checksum: sha256(this.content),
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
  }
}

function createAccess(accountEmail = 'partner@example.com', initialToken = 'token-1'): {
  access: DriveAccess;
  refreshCalls: string[];
} {
  const refreshCalls: string[] = [];
  let refreshCounter = 1;
  const access: DriveAccess = {
    accountEmail,
    accessToken: initialToken,
    refreshAccessToken: async (stale) => {
      refreshCalls.push(stale);
      refreshCounter += 1;
      return `token-${refreshCounter}`;
    },
  };
  return { access, refreshCalls };
}

afterEach(() => {
  resetDriveSyncCache();
});

test('no-op read fast path performs 1 metadata GET, 0 media downloads, and 0 SQLite writes', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const initialJson = shoppingListContents([
      {
        id: 'item-1',
        name: 'Mleko',
        listId: null,
        createdBy: 'Alex',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        boughtAt: null,
        deletedAt: null,
      },
    ]);
    const server = new MockDriveServer(initialJson);
    const { access } = createAccess('alex@example.com');
    const localDevice = { deviceId: 'dev-1', pushToken: null, language: 'sr' as const };

    const first = await runDriveSync(
      db,
      { localDevice },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );
    assert.ok(first);
    assert.equal(first.usedFastNoOp, false);
    assert.equal(first.itemCount, 1);

    server.requests.length = 0;
    testDb.resetRunCounter();

    const second = await runDriveSync(
      db,
      { localDevice },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(second);
    assert.equal(second.usedFastNoOp, true);
    assert.equal(second.didRemoteChange, false);
    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0]?.method, 'GET');
    assert.equal(server.requests[0]?.url.includes('alt=media'), false);
    assert.equal(testDb.runAsyncCalls, 0);
  } finally {
    testDb.close();
  }
});

test('local device pushToken or language change bypasses no-op and uploads updated devices', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const server = new MockDriveServer(shoppingListContents([]));
    const { access } = createAccess('alex@example.com');

    await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: 'ExponentPushToken[abc]', language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    server.requests.length = 0;
    const second = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: 'ExponentPushToken[abc]', language: 'en' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(second);
    assert.equal(second.usedFastNoOp, false);
    assert.equal(second.didRemoteChange, true);
    const parsed = JSON.parse(server.content) as { devices?: { language: string }[] };
    assert.equal(parsed.devices?.[0]?.language, 'en');
  } finally {
    testDb.close();
  }
});

test('normal write fast path syncs all 6 tables and skips verify read when version increments by 1', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const pharmacyList = await createShoppingList(db, { name: 'Apoteka', color: '#4D738A' });
    await addShoppingItem(db, 'Hleb');
    await addShoppingItem(db, 'Vitamin D', pharmacyList.id);
    await createTask(db, { title: 'Plati struju', remindAt: '2026-12-20T09:00:00.000Z' });
    const category = await createExpenseCategory(db, { name: 'Kafa', color: '#42674F' });
    await createExpense(db, {
      title: 'Espreso',
      amount: 320,
      categoryId: category.id,
      spentAt: '2026-12-10T10:00:00.000Z',
    });
    await upsertMonthlyBudget(db, '2026-12', null, 50000);

    const server = new MockDriveServer(shoppingListContents([]));
    const { access } = createAccess('alex@example.com');
    let reconciledTasks = 0;

    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
        onTasksChanged: () => {
          reconciledTasks += 1;
        },
      },
    );

    assert.ok(result);
    assert.equal(result.itemCount, 2);
    assert.equal(result.taskCount, 1);
    assert.equal(result.expenseCount, 1);
    assert.equal(result.didRemoteChange, true);
    assert.equal(reconciledTasks, 1);
    // 1 meta GET + 1 media GET + 1 PATCH = 3 requests (verify read skipped).
    assert.equal(server.requests.length, 3);
    assert.equal(server.requests.filter((r) => r.method === 'PATCH').length, 1);
    assert.equal(server.requests.filter((r) => r.method === 'GET').length, 2);

    const snapshot = await getSyncLocalSnapshot(db);
    assert.equal(snapshot.shoppingLists[0]?.syncState, 'synced');
    assert.equal(snapshot.items.every((item) => item.syncState === 'synced'), true);
    assert.equal(snapshot.tasks[0]?.syncState, 'synced');
    assert.equal(snapshot.expenses[0]?.syncState, 'synced');
    assert.equal(snapshot.expenseCategories[0]?.syncState, 'synced');
    assert.equal(snapshot.monthlyBudgets[0]?.syncState, 'synced');
  } finally {
    testDb.close();
  }
});

test('concurrent partner write triggers verify-read fallback, merges both writes, and converges', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    await addShoppingItem(db, 'Local Item');

    const partnerItem = {
      id: 'partner-item-1',
      name: 'Partner Item',
      listId: null,
      createdBy: 'Partner',
      createdAt: '2026-12-10T11:00:00.000Z',
      updatedAt: '2026-12-10T11:00:00.000Z',
      boughtAt: null,
      deletedAt: null,
    };

    const server = new MockDriveServer(shoppingListContents([]));
    let injectedConflict = false;
    server.onPatch = (srv) => {
      if (!injectedConflict) {
        injectedConflict = true;
        // Simulate a concurrent partner write right after Phone A's PATCH.
        srv.version += 1;
        srv.content = shoppingListContents([partnerItem]);
      }
    };

    const { access } = createAccess('alex@example.com');
    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(result);
    assert.equal(result.itemCount, 2);
    const localItems = await getShoppingItems(db);
    assert.deepEqual(
      localItems.map((item) => item.name).sort(),
      ['Local Item', 'Partner Item'],
    );
    const remoteParsed = JSON.parse(server.content) as { items: { name: string }[] };
    assert.deepEqual(
      remoteParsed.items.map((item) => item.name).sort(),
      ['Local Item', 'Partner Item'],
    );
  } finally {
    testDb.close();
  }
});

test('parallel fields vs alt=media checksum mismatch forces safe verify-read fallback', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    await addShoppingItem(db, 'Kafa');
    const server = new MockDriveServer(shoppingListContents([]));
    server.version = 2;
    // Simulate stale alt=media body whose hash does not match version 2 metadata checksum.
    server.staleMediaOnce = shoppingListContents([
      {
        id: 'old-id',
        name: 'Stale',
        listId: null,
        createdBy: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        boughtAt: null,
        deletedAt: null,
      },
    ]);

    const { access } = createAccess('alex@example.com');
    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(result);
    // Verify-read fallback ran (more than 3 requests: initial 2 GET + 1 PATCH + verify 2 GET + retry).
    assert.ok(server.requests.length >= 5);
    const items = await getShoppingItems(db);
    assert.equal(items.some((item) => item.name === 'Kafa'), true);
  } finally {
    testDb.close();
  }
});

test('mid-sync local edit is preserved by snapshot guard and uploaded on retry', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const remoteOnlyItem = {
      id: 'remote-1',
      name: 'Remote First',
      listId: null,
      createdBy: 'Partner',
      createdAt: '2026-12-10T09:00:00.000Z',
      updatedAt: '2026-12-10T09:00:00.000Z',
      boughtAt: null,
      deletedAt: null,
    };
    const server = new MockDriveServer(shoppingListContents([remoteOnlyItem]));
    let addedMidFlight = false;
    server.onMediaRead = async () => {
      if (!addedMidFlight) {
        addedMidFlight = true;
        await addShoppingItem(db, 'Mid-Flight Local');
      }
    };

    const { access } = createAccess('alex@example.com');
    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(result);
    assert.equal(result.itemCount, 2);
    const items = await getShoppingItems(db);
    assert.deepEqual(
      items.map((item) => item.name).sort(),
      ['Mid-Flight Local', 'Remote First'],
    );
    const snapshot = await getSyncLocalSnapshot(db);
    assert.equal(snapshot.items.every((item) => item.syncState === 'synced'), true);
  } finally {
    testDb.close();
  }
});

test('OAuth token cache, 401 refresh in-place, and resetDriveSyncCache invalidation', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    setCachedDriveAccessToken('alex@example.com', 'stale-token', 1_000);
    assert.equal(getCachedDriveAccessToken('ALEX@example.com', 2_000), 'stale-token');

    const server = new MockDriveServer(shoppingListContents([]));
    server.force401Next = true;
    const { access, refreshCalls } = createAccess('alex@example.com', 'stale-token');

    await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
        now: () => 2_000,
      },
    );

    assert.equal(refreshCalls.length, 1);
    assert.equal(refreshCalls[0], 'stale-token');
    assert.equal(access.accessToken, 'token-2');
    assert.equal(getCachedDriveAccessToken('alex@example.com', 3_000), 'token-2');
    // Subsequent requests in the same sync used the refreshed token (no extra 401).
    assert.equal(server.requests.at(-1)?.authorization, 'Bearer token-2');

    clearCachedDriveAccessToken('alex@example.com');
    assert.equal(getCachedDriveAccessToken('alex@example.com', 3_000), null);

    // Warm remote version cache should also reset cleanly on disconnect/switch.
    resetDriveSyncCache();
    server.requests.length = 0;
    await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );
    assert.equal(server.requests.filter((r) => r.url.includes('alt=media')).length, 1);
  } finally {
    testDb.close();
  }
});

test('applySyncedSnapshot skips unchanged synced rows across 200+ seeded records', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    const initialItems = Array.from({ length: 100 }, (_, i) => ({
      id: `item-${String(i).padStart(3, '0')}`,
      name: `Item ${i}`,
      listId: null,
      createdBy: 'Alex',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      boughtAt: null,
      deletedAt: null,
    }));
    const initialTasks = Array.from({ length: 60 }, (_, i) => ({
      id: `task-${String(i).padStart(3, '0')}`,
      title: `Task ${i}`,
      notes: null,
      dueAt: null,
      remindAt: null,
      recurrenceUnit: null,
      recurrenceInterval: null,
      completedAt: null,
      lastCompletedAt: null,
      createdBy: 'Alex',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    }));
    const initialExpenses = Array.from({ length: 40 }, (_, i) => ({
      id: `exp-${String(i).padStart(3, '0')}`,
      title: `Expense ${i}`,
      amount: 100 + i,
      categoryId: 'groceries',
      spentAt: '2026-12-01T00:00:00.000Z',
      notes: null,
      receiptInvoiceNumber: null,
      receiptMerchant: null,
      receiptItems: null,
      createdBy: 'Alex',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    }));

    const seedSnapshot = await getSyncLocalSnapshot(db);
    await applySyncedSnapshot(db, seedSnapshot, {
      shoppingLists: [],
      items: initialItems,
      tasks: initialTasks,
      expenses: initialExpenses,
      expenseCategories: [],
      monthlyBudgets: [],
    });

    // Mark 1 row pending with identical fields, and modify 1 item remotely.
    await db.runAsync(
      "UPDATE shopping_items SET sync_state = 'pending' WHERE id = 'item-010'",
    );
    const snapshotBefore = await getSyncLocalSnapshot(db);
    testDb.resetRunCounter();

    const updatedItems = initialItems.map((item) =>
      item.id === 'item-050'
        ? { ...item, name: 'Item 50 Updated', updatedAt: '2026-12-02T00:00:00.000Z' }
        : item,
    );

    const applyResult = await applySyncedSnapshot(db, snapshotBefore, {
      shoppingLists: [],
      items: updatedItems,
      tasks: initialTasks,
      expenses: initialExpenses,
      expenseCategories: [],
      monthlyBudgets: [],
    });

    assert.equal(applyResult.hasPending, false);
    assert.equal(applyResult.tasksChanged, false);
    // Only 2 writes out of 200 rows: item-010 sync_state flip + item-050 update.
    assert.equal(applyResult.writesExecuted, 2);
    assert.equal(testDb.runAsyncCalls, 2);
  } finally {
    testDb.close();
  }
});

test('legacy Drive JSON without shoppingLists or item.listId parses cleanly and syncs without rewriting remote', async () => {
  const legacyRaw = JSON.stringify({
    app: 'Partnerko',
    schemaVersion: 1,
    items: [
      {
        id: 'legacy-1',
        name: 'Hleb',
        createdBy: 'Ana',
        createdAt: '2026-12-01T08:00:00.000Z',
        updatedAt: '2026-12-01T08:00:00.000Z',
        boughtAt: null,
        deletedAt: null,
      },
    ],
  });

  const parsed = parseSharedShoppingFile(JSON.parse(legacyRaw));
  assert.deepEqual(parsed.shoppingLists, []);
  assert.equal(parsed.items[0]?.listId, null);

  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const server = new MockDriveServer(legacyRaw);
    const { access } = createAccess('alex@example.com');
    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(result);
    assert.equal(result.didRemoteChange, false);
    assert.equal(server.requests.filter((r) => r.method === 'PATCH').length, 0);

    const items = await getShoppingItems(db);
    assert.equal(items.length, 1);
    assert.equal(items[0]?.listId, null);
  } finally {
    testDb.close();
  }
});

test('syncs multiple shoppingLists with LWW conflict resolution and skips unchanged synced list rows', async () => {
  const testDb = await createTestDatabase();
  try {
    const db = testDb.asSQLiteDatabase();
    await saveDriveConnection(db, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/open?id=file-1',
    });

    const localList = await createShoppingList(db, { name: 'DM', color: '#7E6586' });
    await addShoppingItem(db, 'Šampon', localList.id);
    await updateShoppingList(db, 'default', { name: 'Prodavnica', color: '#42674F' });

    const remoteOlderDefault = {
      id: 'default',
      name: 'Stari naziv',
      color: '#B86E52',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    };
    const remoteCustomList = {
      id: 'list-ikea',
      name: 'IKEA',
      color: '#4D738A',
      createdAt: '2026-12-05T10:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
      deletedAt: null,
    };

    const server = new MockDriveServer(
      shoppingListContents(
        [
          {
            id: 'item-ikea-1',
            name: 'Sveće',
            listId: 'list-ikea',
            createdBy: 'Partner',
            createdAt: '2026-12-05T10:05:00.000Z',
            updatedAt: '2026-12-05T10:05:00.000Z',
            boughtAt: null,
            deletedAt: null,
          },
        ],
        [],
        [],
        [],
        [],
        [],
        [remoteOlderDefault, remoteCustomList],
      ),
    );

    const { access } = createAccess('alex@example.com');
    const result = await runDriveSync(
      db,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access,
        computeHash: computeNodeHash,
      },
    );

    assert.ok(result);
    assert.equal(result.itemCount, 2);
    assert.equal(result.didRemoteChange, true);

    const lists = await getShoppingLists(db);
    assert.equal(lists.length, 3);
    assert.equal(lists.find((l) => l.id === 'default')?.name, 'Prodavnica');
    assert.equal(lists.find((l) => l.id === 'list-ikea')?.name, 'IKEA');
    assert.equal(lists.find((l) => l.id === localList.id)?.name, 'DM');

    const items = await getShoppingItems(db);
    assert.equal(items.find((i) => i.name === 'Šampon')?.listId, localList.id);
    assert.equal(items.find((i) => i.name === 'Sveće')?.listId, 'list-ikea');

    // Verify applySyncedSnapshot skips unchanged synced shoppingLists rows.
    const snapshotBefore = await getSyncLocalSnapshot(db);
    testDb.resetRunCounter();
    const applyResult = await applySyncedSnapshot(db, snapshotBefore, {
      shoppingLists: snapshotBefore.shoppingLists.map(({ syncState: _s, ...rest }) => rest),
      items: snapshotBefore.items.map(({ syncState: _s, ...rest }) => rest),
      tasks: [],
      expenses: [],
      expenseCategories: [],
      monthlyBudgets: [],
    });
    assert.equal(applyResult.writesExecuted, 0);
    assert.equal(testDb.runAsyncCalls, 0);
  } finally {
    testDb.close();
  }
});

test('daily and custom-day recurring tasks persist, advance on completion, and round-trip through Drive sync', async () => {
  const testDb1 = await createTestDatabase();
  const testDb2 = await createTestDatabase();
  try {
    const db1 = testDb1.asSQLiteDatabase();
    const db2 = testDb2.asSQLiteDatabase();
    await saveDriveConnection(db1, {
      fileId: 'file-1',
      accountEmail: 'alex@example.com',
      webViewLink: 'https://drive.google.com/file/d/file-1/view',
    });
    await saveDriveConnection(db2, {
      fileId: 'file-1',
      accountEmail: 'partner@example.com',
      webViewLink: 'https://drive.google.com/file/d/file-1/view',
    });

    const dailyTask = await createTask(db1, {
      title: 'Popij vitamine',
      dueAt: '2026-12-15T08:00:00.000Z',
      remindAt: '2026-12-15T08:00:00.000Z',
      recurrenceUnit: 'day',
      recurrenceInterval: 1,
    });
    const customDayTask = await createTask(db1, {
      title: 'Zalij cveće',
      dueAt: '2026-12-15T18:00:00.000Z',
      remindAt: '2026-12-15T17:45:00.000Z',
      recurrenceUnit: 'day',
      recurrenceInterval: 3,
    });

    assert.equal(dailyTask.recurrenceUnit, 'day');
    assert.equal(dailyTask.recurrenceInterval, 1);
    assert.equal(customDayTask.recurrenceUnit, 'day');
    assert.equal(customDayTask.recurrenceInterval, 3);

    const toggled = await toggleTaskCompletion(
      db1,
      dailyTask.id,
      new Date('2026-12-15T09:00:00.000Z'),
    );
    assert.ok(toggled);
    assert.equal(toggled.advancedRecurring, true);
    assert.equal(toggled.task.recurrenceUnit, 'day');
    assert.equal(toggled.task.recurrenceInterval, 1);
    assert.equal(toggled.task.dueAt, '2026-12-16T08:00:00.000Z');
    assert.equal(toggled.task.remindAt, '2026-12-16T08:00:00.000Z');

    const server = new MockDriveServer(shoppingListContents([], [], [], [], [], [], []));
    const { access: access1 } = createAccess('alex@example.com');
    const sync1 = await runDriveSync(
      db1,
      { localDevice: { deviceId: 'dev-1', pushToken: null, language: 'sr' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access1,
        computeHash: computeNodeHash,
      },
    );
    assert.ok(sync1);

    const parsedRemote = parseSharedShoppingFile(JSON.parse(server.content) as unknown);
    assert.equal(parsedRemote.tasks.length, 2);

    const { access: access2 } = createAccess('partner@example.com');
    const sync2 = await runDriveSync(
      db2,
      { localDevice: { deviceId: 'dev-2', pushToken: null, language: 'en' } },
      {
        fetchImpl: server.getFetch(),
        getDriveAccessForSync: async () => access2,
        computeHash: computeNodeHash,
      },
    );
    assert.ok(sync2);

    const db2Tasks = await getTasks(db2);
    const syncedDaily = db2Tasks.find((t) => t.id === dailyTask.id);
    const syncedCustom = db2Tasks.find((t) => t.id === customDayTask.id);
    assert.ok(syncedDaily);
    assert.equal(syncedDaily.recurrenceUnit, 'day');
    assert.equal(syncedDaily.recurrenceInterval, 1);
    assert.equal(syncedDaily.dueAt, '2026-12-16T08:00:00.000Z');
    assert.ok(syncedCustom);
    assert.equal(syncedCustom.recurrenceUnit, 'day');
    assert.equal(syncedCustom.recurrenceInterval, 3);
  } finally {
    testDb1.close();
    testDb2.close();
  }
});
