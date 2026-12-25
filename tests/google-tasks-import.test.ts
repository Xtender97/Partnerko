/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  googleTasksRequest,
  GoogleTasksApiError,
  GoogleTasksAuthError,
  runGoogleTasksImport,
  type GoogleTasksAccess,
} from '@/services/google-tasks-engine';
import {
  addShoppingItem,
  createShoppingList,
  deleteGoogleTasksImportConfig,
  getGoogleTasksImportConfig,
  getImportedGoogleTaskIds,
  getShoppingItems,
  removeShoppingList,
  saveGoogleTasksImportConfig,
} from '@/storage/database';
import {
  DEFAULT_GOOGLE_TASKS_PREFIX,
  doesTaskListTitleMatchPrefix,
  extractShoppingBodyFromTaskTitle,
  formatGoogleTasksApiError,
  normalizeForPrefixMatch,
  parseGoogleTaskListsResponse,
  parseGoogleTasksListResponse,
  parsePrefixes,
  pruneImportedTaskIds,
  splitShoppingItems,
} from '@/utils/google-tasks-import';
import { DEFAULT_SHOPPING_LIST_ID } from '@/utils/shopping-list';
import { createTestDatabase } from './helpers/mock-sqlite';

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createFakeAccess(overrides?: Partial<GoogleTasksAccess>): GoogleTasksAccess {
  return {
    accountEmail: 'milan@example.com',
    accessToken: 'initial-token',
    refreshAccessToken: async () => 'refreshed-token',
    ...overrides,
  };
}

test('normalizeForPrefixMatch and parsePrefixes fold Serbian Cyrillic and diacritics', () => {
  assert.equal(normalizeForPrefixMatch('Партнерко'), 'partnerko');
  assert.equal(normalizeForPrefixMatch('Čokolada i Đevrek'), 'cokolada i djevrek');
  assert.equal(normalizeForPrefixMatch('Купити млеко'), 'kupiti mleko');

  assert.deepEqual(
    parsePrefixes('Partnerko, партнерко; kupiti\nbuy, Kupiti,  '),
    ['Partnerko', 'kupiti', 'buy'],
  );
});

test('extractShoppingBodyFromTaskTitle supports prefix mode, trailing phrases, and Cyrillic', () => {
  assert.equal(
    extractShoppingBodyFromTaskTitle('Partnerko: milk and eggs', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'milk and eggs',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Buy bread and butter', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'bread and butter',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Kupiti mleko i čokoladu', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'mleko i čokoladu',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Партнерко: млеко и хлеб', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'млеко и хлеб',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Купити јаја', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'јаја',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle(
      'milk to my Partnerko list',
      'prefix',
      DEFAULT_GOOGLE_TASKS_PREFIX,
    ),
    'milk',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle(
      'mleko na Partnerko listu',
      'prefix',
      DEFAULT_GOOGLE_TASKS_PREFIX,
    ),
    'mleko',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Call dentist tomorrow', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    null,
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Partnerko:', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    null,
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Partnerko milk', 'prefix', '   ,  '),
    null,
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('• Milk and eggs', 'all', ''),
    'Milk and eggs',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Add Partnerko: Jaja', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'Jaja',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Dodaj Partnerko mleko', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'mleko',
  );
  assert.equal(
    extractShoppingBodyFromTaskTitle('Додај Партнерко јаја', 'prefix', DEFAULT_GOOGLE_TASKS_PREFIX),
    'јаја',
  );
  assert.equal(doesTaskListTitleMatchPrefix('Partnerko', DEFAULT_GOOGLE_TASKS_PREFIX), true);
  assert.equal(doesTaskListTitleMatchPrefix('Partnerko lista', DEFAULT_GOOGLE_TASKS_PREFIX), true);
  assert.equal(doesTaskListTitleMatchPrefix('Партнерко', DEFAULT_GOOGLE_TASKS_PREFIX), true);
  assert.equal(doesTaskListTitleMatchPrefix('My Tasks', DEFAULT_GOOGLE_TASKS_PREFIX), false);
});

test('splitShoppingItems handles conjunctions, punctuation, Cyrillic, words with i, acronyms, and 100-char cap', () => {
  assert.deepEqual(splitShoppingItems('milk, bread and eggs', true), ['Milk', 'Bread', 'Eggs']);
  assert.deepEqual(splitShoppingItems('mleko; hleb i jaja\nčokolada', true), [
    'Mleko',
    'Hleb',
    'Jaja',
    'Čokolada',
  ]);
  assert.deepEqual(splitShoppingItems('млеко и хлеб, јаја', true), ['Млеко', 'Хлеб', 'Јаја']);
  assert.deepEqual(splitShoppingItems('kiwi, пиво and indija', true), ['Kiwi', 'Пиво', 'Indija']);
  assert.deepEqual(splitShoppingItems('milk, Milk and MILK', true), ['Milk']);
  assert.deepEqual(splitShoppingItems('USB cable and LED bulb', true), ['USB cable', 'LED bulb']);
  assert.deepEqual(splitShoppingItems('milk, bread and eggs', false), ['Milk, bread and eggs']);

  const veryLong = 'a'.repeat(150);
  const [capped] = splitShoppingItems(veryLong, true);
  assert.equal(capped?.length, 100);
});

test('parseGoogleTasksListResponse filters completed, hidden, deleted, and blank tasks', () => {
  const parsed = parseGoogleTasksListResponse({
    nextPageToken: 'page-2',
    items: [
      { id: 't1', title: 'Partnerko milk', status: 'needsAction' },
      { id: 't2', title: 'Partnerko eggs', status: 'completed' },
      { id: 't3', title: 'Hidden task', status: 'needsAction', hidden: true },
      { id: 't4', title: 'Deleted task', status: 'needsAction', deleted: true },
      { id: 't5', title: '   ', status: 'needsAction' },
    ],
  });

  assert.equal(parsed.nextPageToken, 'page-2');
  assert.deepEqual(parsed.items, [
    { id: 't1', title: 'Partnerko milk', status: 'needsAction' },
  ]);

  assert.deepEqual(
    parseGoogleTaskListsResponse({
      items: [
        { id: 'list-1', title: 'My Tasks' },
        { id: 'list-2', title: 'Partnerko' },
        { id: '  ', title: 'Broken' },
      ],
    }),
    [
      { id: 'list-1', title: 'My Tasks' },
      { id: 'list-2', title: 'Partnerko' },
    ],
  );
});

test('formatGoogleTasksApiError explains disabled API and scope issues', () => {
  const disabledMsg = formatGoogleTasksApiError(403, {
    error: {
      message: 'Google Tasks API has not been used in project 123 before or it is disabled.',
      errors: [{ reason: 'accessNotConfigured' }],
    },
  });
  assert.match(disabledMsg, /Google Cloud Console/i);

  const scopeMsg = formatGoogleTasksApiError(403, {
    error: {
      message: 'Request had insufficient authentication scopes.',
      errors: [{ reason: 'insufficientPermissions' }],
    },
  });
  assert.match(scopeMsg, /Reconnect Google Tasks/i);
});

test('pruneImportedTaskIds keeps newest unique IDs up to max', () => {
  const pruned = pruneImportedTaskIds(
    [
      { taskId: 'a', importedAt: '2026-12-01T10:00:00.000Z' },
      { taskId: 'b', importedAt: '2026-12-02T10:00:00.000Z' },
      { taskId: 'a', importedAt: '2026-12-03T10:00:00.000Z' },
      { taskId: 'c', importedAt: '2026-12-04T10:00:00.000Z' },
    ],
    2,
  );

  assert.deepEqual(
    pruned.map((r) => r.taskId),
    ['c', 'a'],
  );
});

test('runGoogleTasksImport imports matching tasks, leaves personal tasks, and marks matches completed', async () => {
  const mockDb = await createTestDatabase();
  const db = mockDb.asSQLiteDatabase();
  try {
    const customList = await createShoppingList(db, { name: 'Market', color: '#42674F' });
    await addShoppingItem(db, 'Milk', customList.id); // Already open in target list

    await saveGoogleTasksImportConfig(db, {
      enabled: true,
      accountEmail: 'milan@example.com',
      filterMode: 'prefix',
      prefix: DEFAULT_GOOGLE_TASKS_PREFIX,
      targetListId: customList.id,
      splitMultiItems: true,
      lastImportedAt: null,
      lastImportedCount: 0,
    });

    const patchedUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === 'PATCH') {
        patchedUrls.push(url);
        assert.equal(init.body, JSON.stringify({ status: 'completed' }));
        return createJsonResponse({ id: 'ok', status: 'completed' });
      }
      if (url.includes('/users/@me/lists')) {
        return createJsonResponse({
          items: [
            { id: 'list-default', title: 'My Tasks' },
            { id: 'list-partnerko', title: 'Partnerko' },
          ],
        });
      }
      if (url.includes('/lists/list-partnerko/tasks')) {
        return createJsonResponse({
          items: [{ id: 't-list-item', title: 'Sapun', status: 'needsAction' }],
        });
      }
      return createJsonResponse({
        items: [
          { id: 't-match', title: 'Partnerko: milk, bread and eggs', status: 'needsAction' },
          { id: 't-personal', title: 'Book dentist appointment', status: 'needsAction' },
          { id: 't-sr', title: 'Купити кафу', status: 'needsAction' },
        ],
      });
    };

    const result = await runGoogleTasksImport(db, {
      defaultListName: 'Main list',
      now: () => new Date('2026-12-25T12:00:00.000Z'),
      getAccess: async () => createFakeAccess(),
      fetchImpl,
    });

    assert.ok(result);
    assert.equal(result.importedCount, 4); // Bread, Eggs, Кафу, Sapun (Milk was already open)
    assert.equal(result.matchedTasksCount, 3);
    assert.equal(result.completedTasksCount, 3);
    assert.equal(result.failedCompleteCount, 0);
    assert.equal(result.fetchedTasksCount, 4);
    assert.equal(result.skippedDuplicateCount, 1);
    assert.deepEqual(result.sampleUnmatchedTitles, ['Book dentist appointment']);
    assert.equal(result.targetListId, customList.id);
    assert.equal(result.notifyEvents.length, 4);
    assert.equal(result.notifyEvents[0]?.listName, 'Market');

    assert.equal(patchedUrls.length, 3);
    assert.ok(patchedUrls.some((u) => u.endsWith('/lists/list-default/tasks/t-match')));
    assert.ok(patchedUrls.some((u) => u.endsWith('/lists/list-default/tasks/t-sr')));
    assert.ok(patchedUrls.some((u) => u.endsWith('/lists/list-partnerko/tasks/t-list-item')));
    assert.ok(!patchedUrls.some((u) => u.endsWith('/t-personal')));

    const items = await getShoppingItems(db);
    assert.deepEqual(
      items.map((item) => item.name).sort(),
      ['Bread', 'Eggs', 'Milk', 'Sapun', 'Кафу'].sort(),
    );

    const savedConfig = await getGoogleTasksImportConfig(db);
    assert.equal(savedConfig?.lastImportedAt, '2026-12-25T12:00:00.000Z');
    assert.equal(savedConfig?.lastImportedCount, 4);

    await deleteGoogleTasksImportConfig(db);
    assert.equal(await getGoogleTasksImportConfig(db), null);
  } finally {
    mockDb.close();
  }
});

test('runGoogleTasksImport is idempotent when PATCH fails and retries completion without duplicating items', async () => {
  const mockDb = await createTestDatabase();
  const db = mockDb.asSQLiteDatabase();
  try {
    await saveGoogleTasksImportConfig(db, {
      enabled: true,
      accountEmail: 'milan@example.com',
      filterMode: 'all',
      prefix: DEFAULT_GOOGLE_TASKS_PREFIX,
      targetListId: DEFAULT_SHOPPING_LIST_ID,
      splitMultiItems: true,
      lastImportedAt: null,
      lastImportedCount: 0,
    });

    let patchAttempts = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      if (init?.method === 'PATCH') {
        patchAttempts += 1;
        if (patchAttempts === 1) {
          return createJsonResponse({ error: { message: 'Temporary error' } }, 503);
        }
        return createJsonResponse({ id: 't-1', status: 'completed' });
      }
      return createJsonResponse({
        items: [{ id: 't-1', title: 'Olive oil', status: 'needsAction' }],
      });
    };

    const first = await runGoogleTasksImport(db, {
      getAccess: async () => createFakeAccess(),
      fetchImpl,
    });
    assert.equal(first?.importedCount, 1);
    assert.equal(first?.failedCompleteCount, 1);
    assert.equal((await getImportedGoogleTaskIds(db)).length, 1);

    const second = await runGoogleTasksImport(db, {
      getAccess: async () => createFakeAccess(),
      fetchImpl,
    });
    assert.equal(second?.importedCount, 0);
    assert.equal(second?.completedTasksCount, 1);
    assert.equal(second?.failedCompleteCount, 0);
    assert.equal((await getShoppingItems(db)).length, 1);
  } finally {
    mockDb.close();
  }
});

test('runGoogleTasksImport falls back to Main list when the target custom list was deleted', async () => {
  const mockDb = await createTestDatabase();
  const db = mockDb.asSQLiteDatabase();
  try {
    const customList = await createShoppingList(db, { name: 'Temp', color: '#42674F' });
    await removeShoppingList(db, customList.id);

    await saveGoogleTasksImportConfig(db, {
      enabled: true,
      accountEmail: 'milan@example.com',
      filterMode: 'all',
      prefix: DEFAULT_GOOGLE_TASKS_PREFIX,
      targetListId: customList.id,
      splitMultiItems: true,
      lastImportedAt: null,
      lastImportedCount: 0,
    });

    const result = await runGoogleTasksImport(db, {
      getAccess: async () => createFakeAccess(),
      fetchImpl: async (_input, init) => {
        if (init?.method === 'PATCH') {
          return createJsonResponse({ id: 't-fallback', status: 'completed' });
        }
        return createJsonResponse({
          items: [{ id: 't-fallback', title: 'Paper towels', status: 'needsAction' }],
        });
      },
    });

    assert.equal(result?.targetListId, DEFAULT_SHOPPING_LIST_ID);
    const items = await getShoppingItems(db);
    assert.equal(items.length, 1);
    assert.equal(items[0]?.listId, null);
  } finally {
    mockDb.close();
  }
});

test('googleTasksRequest refreshes once on 401 and throws GoogleTasksAuthError / GoogleTasksApiError cleanly', async () => {
  const seenTokens: string[] = [];
  const access = createFakeAccess({
    accessToken: 'stale-token',
    refreshAccessToken: async () => 'fresh-token',
  });

  const okResponse = await googleTasksRequest(
    access,
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    {
      fetchImpl: async (_input, init) => {
        const authHeader = new Headers(init?.headers).get('Authorization') ?? '';
        seenTokens.push(authHeader);
        if (authHeader === 'Bearer stale-token') {
          return createJsonResponse({ error: { message: 'Invalid Credentials' } }, 401);
        }
        return createJsonResponse({ items: [] });
      },
    },
  );
  assert.equal(okResponse.status, 200);
  assert.deepEqual(seenTokens, ['Bearer stale-token', 'Bearer fresh-token']);

  await assert.rejects(
    () =>
      googleTasksRequest(
        createFakeAccess(),
        'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
        {
          fetchImpl: async () =>
            createJsonResponse({ error: { message: 'Unauthorized' } }, 401),
        },
      ),
    GoogleTasksAuthError,
  );

  await assert.rejects(
    () =>
      googleTasksRequest(
        createFakeAccess(),
        'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
        {
          fetchImpl: async () =>
            createJsonResponse(
              {
                error: {
                  message: 'Google Tasks API has not been used in project before.',
                  errors: [{ reason: 'accessNotConfigured' }],
                },
              },
              403,
            ),
        },
      ),
    (error: unknown) =>
      error instanceof GoogleTasksApiError &&
      error.status === 403 &&
      /Google Cloud Console/i.test(error.message),
  );
});
