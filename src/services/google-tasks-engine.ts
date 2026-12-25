import type { SQLiteDatabase } from 'expo-sqlite';

import {
  addShoppingItem,
  getGoogleTasksImportConfig,
  getImportedGoogleTaskIds,
  getShoppingItems,
  getShoppingLists,
  saveGoogleTasksImportConfig,
  saveImportedGoogleTaskIds,
} from '@/storage/database';
import {
  buildGoogleTasksListTasksEndpoint,
  doesTaskListTitleMatchPrefix,
  extractShoppingBodyFromTaskTitle,
  formatGoogleTasksApiError,
  GOOGLE_TASKS_DEFAULT_LIST_ENDPOINT,
  GOOGLE_TASKS_LISTS_ENDPOINT,
  parseGoogleTaskListsResponse,
  parseGoogleTasksListResponse,
  pruneImportedTaskIds,
  splitShoppingItems,
  type GoogleTasksFilterMode,
  type RemoteGoogleTask,
  type RemoteGoogleTaskList,
} from '@/utils/google-tasks-import';
import { resolveItemListId, resolveShoppingLists } from '@/utils/shopping-list';

export interface GoogleTasksAccess {
  accountEmail: string;
  accessToken: string;
  refreshAccessToken: (staleAccessToken: string) => Promise<string>;
}

export interface GoogleTasksNotifyEvent {
  type: 'added';
  itemName: string;
  listId: string;
  listName: string | null;
}

export interface GoogleTasksImportResult {
  importedCount: number;
  matchedTasksCount: number;
  completedTasksCount: number;
  failedCompleteCount: number;
  fetchedTasksCount: number;
  skippedDuplicateCount: number;
  sampleUnmatchedTitles: string[];
  notifyEvents: GoogleTasksNotifyEvent[];
  targetListId: string;
}

interface ScannedRemoteGoogleTask {
  listId: string;
  listTitle: string;
  task: RemoteGoogleTask;
}

export interface RunGoogleTasksImportOptions {
  defaultListName?: string;
  now?: () => Date;
  maxPages?: number;
  fetchImpl?: typeof fetch;
  getAccess: (expectedAccountEmail: string) => Promise<GoogleTasksAccess>;
}

export class GoogleTasksAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleTasksAuthError';
  }
}

export class GoogleTasksApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GoogleTasksApiError';
    this.status = status;
  }
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Executes an authenticated request against Google Tasks API with a single 401 refresh retry.
 */
export async function googleTasksRequest(
  access: GoogleTasksAccess,
  url: string,
  options?: {
    method?: 'GET' | 'PATCH';
    body?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<Response> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const method = options?.method ?? 'GET';

  const send = (token: string) => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return fetchFn(url, {
      method,
      headers,
      ...(options?.body !== undefined ? { body: options.body } : {}),
    });
  };

  let response = await send(access.accessToken);
  if (response.status === 401) {
    const staleToken = access.accessToken;
    const refreshedToken = await access.refreshAccessToken(staleToken);
    access.accessToken = refreshedToken;
    response = await send(refreshedToken);
  }

  if (!response.ok) {
    const payload = await readJsonSafely(response);
    const message = formatGoogleTasksApiError(response.status, payload);
    if (response.status === 401) {
      throw new GoogleTasksAuthError(message);
    }
    throw new GoogleTasksApiError(response.status, message);
  }

  return response;
}

async function fetchTaskListsToScan(
  access: GoogleTasksAccess,
  filterMode: GoogleTasksFilterMode,
  fetchImpl?: typeof fetch,
): Promise<RemoteGoogleTaskList[]> {
  if (filterMode === 'all') {
    return [{ id: '@default', title: 'My Tasks' }];
  }

  try {
    const response = await googleTasksRequest(
      access,
      `${GOOGLE_TASKS_LISTS_ENDPOINT}?maxResults=100`,
      { method: 'GET', fetchImpl },
    );
    const lists = parseGoogleTaskListsResponse(await readJsonSafely(response));
    if (lists.length > 0) {
      return lists;
    }
  } catch (error) {
    if (error instanceof GoogleTasksAuthError) {
      throw error;
    }
    // Fall back to @default when listing task lists fails for a non-auth reason.
  }

  return [{ id: '@default', title: 'My Tasks' }];
}

async function fetchOpenTasksForList(
  access: GoogleTasksAccess,
  list: RemoteGoogleTaskList,
  maxPages: number,
  fetchImpl?: typeof fetch,
): Promise<ScannedRemoteGoogleTask[]> {
  const tasks: ScannedRemoteGoogleTask[] = [];
  const endpoint = buildGoogleTasksListTasksEndpoint(list.id);
  let pageToken: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      showCompleted: 'false',
      showHidden: 'false',
      maxResults: '100',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const response = await googleTasksRequest(
      access,
      `${endpoint}?${params.toString()}`,
      { method: 'GET', fetchImpl },
    );
    const parsed = parseGoogleTasksListResponse(await readJsonSafely(response));
    for (const task of parsed.items) {
      tasks.push({ listId: list.id, listTitle: list.title, task });
    }

    if (!parsed.nextPageToken) {
      break;
    }
    pageToken = parsed.nextPageToken;
  }

  return tasks;
}

async function fetchOpenTasksToImport(
  access: GoogleTasksAccess,
  filterMode: GoogleTasksFilterMode,
  maxPages: number,
  fetchImpl?: typeof fetch,
): Promise<ScannedRemoteGoogleTask[]> {
  const lists = await fetchTaskListsToScan(access, filterMode, fetchImpl);
  const allTasks: ScannedRemoteGoogleTask[] = [];
  for (const list of lists) {
    const listTasks = await fetchOpenTasksForList(access, list, maxPages, fetchImpl);
    allTasks.push(...listTasks);
  }
  return allTasks;
}

/**
 * Verifies Google Tasks API access and scope with a minimal list query.
 */
export async function verifyGoogleTasksAccess(
  access: GoogleTasksAccess,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const params = new URLSearchParams({
    maxResults: '1',
    showCompleted: 'false',
    showHidden: 'false',
  });
  await googleTasksRequest(access, `${GOOGLE_TASKS_DEFAULT_LIST_ENDPOINT}?${params.toString()}`, {
    method: 'GET',
    fetchImpl,
  });
}

/**
 * Imports matching open Google Tasks from @default into Partnerko's shopping list and marks them completed.
 */
export async function runGoogleTasksImport(
  db: SQLiteDatabase,
  options: RunGoogleTasksImportOptions,
): Promise<GoogleTasksImportResult | null> {
  const config = await getGoogleTasksImportConfig(db);
  if (!config || !config.enabled) {
    return null;
  }

  const nowDate = (options.now ?? (() => new Date()))();
  const nowIso = nowDate.toISOString();
  const defaultListName = options.defaultListName ?? 'Main list';
  const maxPages = options.maxPages ?? 5;

  const access = await options.getAccess(config.accountEmail);
  const [shoppingLists, existingItems, remoteTasks, initialImportedRecords] = await Promise.all([
    getShoppingLists(db),
    getShoppingItems(db),
    fetchOpenTasksToImport(access, config.filterMode, maxPages, options.fetchImpl),
    getImportedGoogleTaskIds(db),
  ]);

  const resolvedLists = resolveShoppingLists(shoppingLists, defaultListName);
  const activeListIds = new Set(resolvedLists.map((list) => list.id));
  const effectiveTargetListId = resolveItemListId(config.targetListId, activeListIds);
  const effectiveTargetList =
    resolvedLists.find((list) => list.id === effectiveTargetListId) ?? resolvedLists[0];
  const hasMultipleLists = resolvedLists.length > 1;

  const openNamesInTargetList = new Set<string>();
  for (const item of existingItems) {
    if (item.boughtAt) {
      continue;
    }
    if (resolveItemListId(item.listId, activeListIds) !== effectiveTargetListId) {
      continue;
    }
    const normalized = item.name.trim().toLocaleLowerCase();
    if (normalized) {
      openNamesInTargetList.add(normalized);
    }
  }

  const importedRecords = [...initialImportedRecords];
  const importedTaskIds = new Set(importedRecords.map((record) => record.taskId));
  const notifyEvents: GoogleTasksNotifyEvent[] = [];

  let importedCount = 0;
  let matchedTasksCount = 0;
  let completedTasksCount = 0;
  let failedCompleteCount = 0;
  let skippedDuplicateCount = 0;
  const sampleUnmatchedTitles: string[] = [];
  const seenUnmatchedTitles = new Set<string>();
  const listTitleMatchCache = new Map<string, boolean>();

  for (const { listId, listTitle, task } of remoteTasks) {
    const alreadyImported = importedTaskIds.has(task.id);

    if (!alreadyImported) {
      let effectiveFilterMode = config.filterMode;
      if (config.filterMode === 'prefix') {
        let isMatchingList = listTitleMatchCache.get(listTitle);
        if (isMatchingList === undefined) {
          isMatchingList = doesTaskListTitleMatchPrefix(listTitle, config.prefix);
          listTitleMatchCache.set(listTitle, isMatchingList);
        }
        if (isMatchingList) {
          effectiveFilterMode = 'all';
        }
      }

      const body = extractShoppingBodyFromTaskTitle(
        task.title,
        effectiveFilterMode,
        config.prefix,
      );
      if (body === null) {
        const trimmedTitle = task.title.trim();
        const normTitle = trimmedTitle.toLocaleLowerCase();
        if (trimmedTitle && !seenUnmatchedTitles.has(normTitle) && sampleUnmatchedTitles.length < 2) {
          seenUnmatchedTitles.add(normTitle);
          sampleUnmatchedTitles.push(trimmedTitle);
        }
        continue;
      }

      const parsedItems = splitShoppingItems(body, config.splitMultiItems);
      if (parsedItems.length === 0) {
        continue;
      }

      matchedTasksCount += 1;

      for (const name of parsedItems) {
        const key = name.trim().toLocaleLowerCase();
        if (!key) {
          continue;
        }
        if (openNamesInTargetList.has(key)) {
          skippedDuplicateCount += 1;
          continue;
        }
        await addShoppingItem(db, name, effectiveTargetListId);
        openNamesInTargetList.add(key);
        importedCount += 1;
        notifyEvents.push({
          type: 'added',
          itemName: name,
          listId: effectiveTargetListId,
          listName: hasMultipleLists ? effectiveTargetList.name : null,
        });
      }

      // Persist imported task ID before PATCH so a completion failure never causes duplicate imports.
      importedTaskIds.add(task.id);
      importedRecords.push({ taskId: task.id, importedAt: nowIso });
      await saveImportedGoogleTaskIds(db, pruneImportedTaskIds(importedRecords));
    }

    try {
      await googleTasksRequest(
        access,
        `${buildGoogleTasksListTasksEndpoint(listId)}/${encodeURIComponent(task.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'completed' }),
          fetchImpl: options.fetchImpl,
        },
      );
      completedTasksCount += 1;
    } catch {
      failedCompleteCount += 1;
    }
  }

  await saveGoogleTasksImportConfig(db, {
    ...config,
    lastImportedAt: nowIso,
    lastImportedCount: importedCount,
  });

  return {
    importedCount,
    matchedTasksCount,
    completedTasksCount,
    failedCompleteCount,
    fetchedTasksCount: remoteTasks.length,
    skippedDuplicateCount,
    sampleUnmatchedTitles,
    notifyEvents,
    targetListId: effectiveTargetListId,
  };
}
