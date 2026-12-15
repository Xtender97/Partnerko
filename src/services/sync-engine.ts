import type { SQLiteDatabase } from 'expo-sqlite';

import type { Language } from '@/constants/translations';
import {
  applySyncedSnapshot,
  getDriveConnection,
  getSyncLocalSnapshot,
  getTasks,
  hasPendingLocalChanges,
  type DriveConnection,
  type SharedExpenseCategory,
  type SharedExpenseItem,
  type SharedMonthlyBudget,
  type SharedShoppingItem,
  type SharedShoppingList,
  type SharedTaskItem,
  type SyncableExpenseCategory,
  type SyncableExpenseItem,
  type SyncableMonthlyBudget,
  type SyncableShoppingItem,
  type SyncableShoppingList,
  type SyncableTaskItem,
  type TaskItem,
} from '@/storage/database';
import { normalizeAuthorName } from '@/utils/author';
import {
  DEFAULT_SHOPPING_LIST_ID,
  normalizeShoppingListColor,
  toStorageListId,
} from '@/utils/shopping-list';
import {
  CUSTOM_CATEGORY_COLORS,
  isValidMonthKey,
  roundRsdAmount,
  type ReceiptLineItem,
} from '@/utils/spending';
import { clampRecurrenceInterval } from '@/utils/tasks';

export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
export const SHARED_LIST_NAME = 'Partnerko shared shopping list';
export const DRIVE_TOKEN_TTL_MS = 45 * 60 * 1000;
const MAX_SYNC_ATTEMPTS = 5;
const DRIVE_META_FIELDS = encodeURIComponent('version,md5Checksum,sha256Checksum');

export interface DriveAccess {
  accessToken: string;
  accountEmail: string;
  refreshAccessToken: (staleAccessToken: string) => Promise<string>;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  capabilities?: {
    canEdit?: boolean;
    canShare?: boolean;
  };
}

export interface DriveFileVersionMeta {
  version: string | null;
  md5Checksum: string | null;
  sha256Checksum: string | null;
}

export interface SharedDeviceRegistration {
  deviceId: string;
  accountEmail: string;
  pushToken: string;
  language: Language;
  updatedAt: string;
}

export interface LocalDeviceRegistrationInput {
  deviceId: string;
  pushToken: string | null;
  language: Language;
}

export interface SharedShoppingFile {
  shoppingLists: SharedShoppingList[];
  items: SharedShoppingItem[];
  tasks: SharedTaskItem[];
  expenses: SharedExpenseItem[];
  expenseCategories: SharedExpenseCategory[];
  monthlyBudgets: SharedMonthlyBudget[];
  devices: SharedDeviceRegistration[];
}

export interface SyncResult {
  itemCount: number;
  taskCount: number;
  expenseCount: number;
  syncedAt: string;
  partnerDevices: SharedDeviceRegistration[];
  usedFastNoOp: boolean;
  didRemoteChange: boolean;
  tasksChanged: boolean;
}

export type HashAlgorithm = 'SHA-256' | 'MD5';
export type ComputeHashFn = (algorithm: HashAlgorithm, value: string) => Promise<string | null>;

export interface SyncEngineDependencies {
  fetchImpl?: typeof fetch;
  getDriveAccessForSync: (connection: DriveConnection) => Promise<DriveAccess>;
  computeHash?: ComputeHashFn;
  onTasksChanged?: (tasks: TaskItem[], language: Language) => void | Promise<void>;
  now?: () => number;
}

interface CachedDriveToken {
  accessToken: string;
  expiresAt: number;
}

interface CachedRemoteState {
  fileId: string;
  accountEmail: string;
  version: string;
  md5Checksum: string | null;
  sha256Checksum: string | null;
  file: SharedShoppingFile;
}

const tokenCacheByEmail = new Map<string, CachedDriveToken>();
let cachedRemoteState: CachedRemoteState | null = null;
let activeSyncChain: Promise<void> = Promise.resolve();

export function getCachedDriveAccessToken(
  accountEmail: string,
  now = Date.now(),
): string | null {
  const key = accountEmail.trim().toLowerCase();
  const entry = tokenCacheByEmail.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= now) {
    tokenCacheByEmail.delete(key);
    return null;
  }
  return entry.accessToken;
}

export function setCachedDriveAccessToken(
  accountEmail: string,
  accessToken: string,
  now = Date.now(),
): void {
  const key = accountEmail.trim().toLowerCase();
  if (!key || !accessToken) {
    return;
  }
  tokenCacheByEmail.set(key, {
    accessToken,
    expiresAt: now + DRIVE_TOKEN_TTL_MS,
  });
}

export function clearCachedDriveAccessToken(accountEmail?: string): void {
  if (!accountEmail) {
    tokenCacheByEmail.clear();
    return;
  }
  tokenCacheByEmail.delete(accountEmail.trim().toLowerCase());
}

export function resetDriveSyncCache(): void {
  tokenCacheByEmail.clear();
  cachedRemoteState = null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseDriveFile(value: unknown): DriveFile {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.mimeType !== 'string'
  ) {
    throw new Error('Google Drive returned incomplete file information.');
  }

  const capabilities = isRecord(value.capabilities)
    ? {
        canEdit: typeof value.capabilities.canEdit === 'boolean' ? value.capabilities.canEdit : undefined,
        canShare:
          typeof value.capabilities.canShare === 'boolean' ? value.capabilities.canShare : undefined,
      }
    : undefined;

  return {
    id: value.id,
    name: value.name,
    mimeType: value.mimeType,
    webViewLink: typeof value.webViewLink === 'string' ? value.webViewLink : undefined,
    capabilities,
  };
}

function parseDriveVersionMeta(value: unknown): DriveFileVersionMeta {
  if (!isRecord(value)) {
    return { version: null, md5Checksum: null, sha256Checksum: null };
  }

  const rawVersion = value.version;
  const version =
    typeof rawVersion === 'string' && rawVersion.trim()
      ? rawVersion.trim()
      : typeof rawVersion === 'number' && Number.isFinite(rawVersion)
        ? String(rawVersion)
        : null;

  return {
    version,
    md5Checksum:
      typeof value.md5Checksum === 'string' && value.md5Checksum.trim()
        ? value.md5Checksum.trim().toLowerCase()
        : null,
    sha256Checksum:
      typeof value.sha256Checksum === 'string' && value.sha256Checksum.trim()
        ? value.sha256Checksum.trim().toLowerCase()
        : null,
  };
}

function parseIntegerVersion(version: string | null): number | null {
  if (!version || !/^\d+$/.test(version)) {
    return null;
  }
  const parsed = Number(version);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export async function throwDriveError(response: Response): Promise<never> {
  const body = await response.text();
  let detail = '';

  if (body) {
    try {
      const payload: unknown = JSON.parse(body);
      if (isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string') {
        detail = payload.error.message;
      }
    } catch {
      detail = body.slice(0, 240);
    }
  }

  throw new Error(
    detail
      ? `Google Drive request failed (${response.status}): ${detail}`
      : `Google Drive request failed (${response.status}).`,
  );
}

export async function driveRequest(
  access: DriveAccess,
  url: string,
  options: { method?: string; contentType?: string; body?: string } = {},
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Response> {
  const send = () =>
    fetchImpl(url, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${access.accessToken}`,
        ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
      },
      ...(options.body ? { body: options.body } : {}),
    });

  let response = await send();
  if (response.status === 401) {
    const staleToken = access.accessToken;
    clearCachedDriveAccessToken(access.accountEmail);
    const refreshedToken = await access.refreshAccessToken(staleToken);
    access.accessToken = refreshedToken;
    setCachedDriveAccessToken(access.accountEmail, refreshedToken, now());
    response = await send();
  }

  if (!response.ok) {
    await throwDriveError(response);
  }

  return response;
}

function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isOptionalTimestamp(value: unknown): value is string | null | undefined {
  return value === null || value === undefined || isValidTimestamp(value);
}

function isOptionalAuthor(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}

function parseSharedTasks(value: unknown): SharedTaskItem[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an unsupported tasks format.');
  }

  const ids = new Set<string>();
  return value.map((task): SharedTaskItem => {
    if (
      !isRecord(task) ||
      typeof task.id !== 'string' ||
      !task.id ||
      typeof task.title !== 'string' ||
      !(task.notes === null || task.notes === undefined || typeof task.notes === 'string') ||
      !isOptionalTimestamp(task.dueAt) ||
      !isOptionalTimestamp(task.remindAt) ||
      !(
        task.recurrenceUnit === null ||
        task.recurrenceUnit === undefined ||
        task.recurrenceUnit === 'week' ||
        task.recurrenceUnit === 'month'
      ) ||
      !(
        task.recurrenceInterval === null ||
        task.recurrenceInterval === undefined ||
        (typeof task.recurrenceInterval === 'number' &&
          Number.isFinite(task.recurrenceInterval) &&
          task.recurrenceInterval >= 1)
      ) ||
      !isOptionalTimestamp(task.completedAt) ||
      !isOptionalTimestamp(task.lastCompletedAt) ||
      !isOptionalAuthor(task.createdBy) ||
      !isValidTimestamp(task.createdAt) ||
      !isValidTimestamp(task.updatedAt) ||
      !isOptionalTimestamp(task.deletedAt)
    ) {
      throw new Error('The shared Drive file contains an invalid task.');
    }
    if (ids.has(task.id)) {
      throw new Error('The shared Drive file contains duplicate tasks.');
    }
    ids.add(task.id);

    const recurrenceUnit =
      task.recurrenceUnit === 'week' || task.recurrenceUnit === 'month'
        ? task.recurrenceUnit
        : null;
    const recurrenceInterval = recurrenceUnit
      ? clampRecurrenceInterval(
          typeof task.recurrenceInterval === 'number' ? task.recurrenceInterval : 1,
        )
      : null;

    return {
      id: task.id,
      title: task.title,
      notes: task.notes ?? null,
      dueAt: task.dueAt ?? null,
      remindAt: task.remindAt ?? null,
      recurrenceUnit,
      recurrenceInterval,
      completedAt: task.completedAt ?? null,
      lastCompletedAt: task.lastCompletedAt ?? null,
      createdBy: normalizeAuthorName(typeof task.createdBy === 'string' ? task.createdBy : null),
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      deletedAt: task.deletedAt ?? null,
    };
  });
}

function parseSharedDevices(value: unknown): SharedDeviceRegistration[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const devices: SharedDeviceRegistration[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.deviceId === 'string' &&
      entry.deviceId.trim().length > 0 &&
      typeof entry.accountEmail === 'string' &&
      entry.accountEmail.trim().length > 0 &&
      typeof entry.pushToken === 'string' &&
      entry.pushToken.trim().length > 0 &&
      (entry.language === 'sr' || entry.language === 'en') &&
      isValidTimestamp(entry.updatedAt)
    ) {
      devices.push({
        deviceId: entry.deviceId,
        accountEmail: entry.accountEmail,
        pushToken: entry.pushToken,
        language: entry.language,
        updatedAt: entry.updatedAt,
      });
    }
  }
  return devices;
}

function parseReceiptLineItems(value: unknown): ReceiptLineItem[] | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an invalid receipt items list.');
  }

  const items: ReceiptLineItem[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.name !== 'string' ||
      !entry.name.trim() ||
      typeof entry.quantity !== 'number' ||
      !Number.isFinite(entry.quantity) ||
      entry.quantity <= 0 ||
      typeof entry.unitPrice !== 'number' ||
      !Number.isFinite(entry.unitPrice) ||
      typeof entry.totalPrice !== 'number' ||
      !Number.isFinite(entry.totalPrice) ||
      !(entry.gtin === null || entry.gtin === undefined || typeof entry.gtin === 'string')
    ) {
      throw new Error('The shared Drive file contains an invalid receipt line item.');
    }

    items.push({
      name: entry.name.trim(),
      quantity: entry.quantity,
      unitPrice: roundRsdAmount(entry.unitPrice),
      totalPrice: roundRsdAmount(entry.totalPrice),
      gtin: typeof entry.gtin === 'string' && entry.gtin.trim() ? entry.gtin.trim() : null,
    });
  }

  return items.length > 0 ? items : null;
}

function parseSharedExpenses(value: unknown): SharedExpenseItem[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an unsupported expenses format.');
  }

  const ids = new Set<string>();
  return value.map((expense): SharedExpenseItem => {
    if (
      !isRecord(expense) ||
      typeof expense.id !== 'string' ||
      !expense.id ||
      typeof expense.title !== 'string' ||
      typeof expense.amount !== 'number' ||
      !Number.isFinite(expense.amount) ||
      expense.amount <= 0 ||
      typeof expense.categoryId !== 'string' ||
      !expense.categoryId ||
      !isValidTimestamp(expense.spentAt) ||
      !(expense.notes === null || expense.notes === undefined || typeof expense.notes === 'string') ||
      !(
        expense.receiptInvoiceNumber === null ||
        expense.receiptInvoiceNumber === undefined ||
        typeof expense.receiptInvoiceNumber === 'string'
      ) ||
      !(
        expense.receiptMerchant === null ||
        expense.receiptMerchant === undefined ||
        typeof expense.receiptMerchant === 'string'
      ) ||
      !isOptionalAuthor(expense.createdBy) ||
      !isValidTimestamp(expense.createdAt) ||
      !isValidTimestamp(expense.updatedAt) ||
      !isOptionalTimestamp(expense.deletedAt)
    ) {
      throw new Error('The shared Drive file contains an invalid expense.');
    }
    if (ids.has(expense.id)) {
      throw new Error('The shared Drive file contains duplicate expenses.');
    }
    ids.add(expense.id);

    return {
      id: expense.id,
      title: expense.title,
      amount: roundRsdAmount(expense.amount),
      categoryId: expense.categoryId,
      spentAt: expense.spentAt,
      notes: expense.notes ?? null,
      receiptInvoiceNumber: expense.receiptInvoiceNumber ?? null,
      receiptMerchant: expense.receiptMerchant ?? null,
      receiptItems: parseReceiptLineItems(expense.receiptItems),
      createdBy: normalizeAuthorName(typeof expense.createdBy === 'string' ? expense.createdBy : null),
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
      deletedAt: expense.deletedAt ?? null,
    };
  });
}

function parseSharedExpenseCategories(value: unknown): SharedExpenseCategory[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an unsupported categories format.');
  }

  const ids = new Set<string>();
  return value.map((category): SharedExpenseCategory => {
    if (
      !isRecord(category) ||
      typeof category.id !== 'string' ||
      !category.id ||
      typeof category.name !== 'string' ||
      !category.name.trim() ||
      typeof category.color !== 'string' ||
      !isValidTimestamp(category.createdAt) ||
      !isValidTimestamp(category.updatedAt) ||
      !isOptionalTimestamp(category.deletedAt)
    ) {
      throw new Error('The shared Drive file contains an invalid expense category.');
    }
    if (ids.has(category.id)) {
      throw new Error('The shared Drive file contains duplicate expense categories.');
    }
    ids.add(category.id);

    return {
      id: category.id,
      name: category.name.trim(),
      color: CUSTOM_CATEGORY_COLORS.includes(category.color)
        ? category.color
        : CUSTOM_CATEGORY_COLORS[0],
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
      deletedAt: category.deletedAt ?? null,
    };
  });
}

function parseSharedMonthlyBudgets(value: unknown): SharedMonthlyBudget[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an unsupported budgets format.');
  }

  const ids = new Set<string>();
  return value.map((budget): SharedMonthlyBudget => {
    if (
      !isRecord(budget) ||
      typeof budget.id !== 'string' ||
      !budget.id ||
      typeof budget.month !== 'string' ||
      !isValidMonthKey(budget.month) ||
      !(
        budget.categoryId === null ||
        budget.categoryId === undefined ||
        typeof budget.categoryId === 'string'
      ) ||
      typeof budget.amount !== 'number' ||
      !Number.isFinite(budget.amount) ||
      budget.amount <= 0 ||
      !isValidTimestamp(budget.createdAt) ||
      !isValidTimestamp(budget.updatedAt) ||
      !isOptionalTimestamp(budget.deletedAt)
    ) {
      throw new Error('The shared Drive file contains an invalid monthly budget.');
    }
    if (ids.has(budget.id)) {
      throw new Error('The shared Drive file contains duplicate monthly budgets.');
    }
    ids.add(budget.id);

    return {
      id: budget.id,
      month: budget.month,
      categoryId: budget.categoryId ?? null,
      amount: roundRsdAmount(budget.amount),
      createdAt: budget.createdAt,
      updatedAt: budget.updatedAt,
      deletedAt: budget.deletedAt ?? null,
    };
  });
}

function parseSharedShoppingLists(value: unknown): SharedShoppingList[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('The shared Drive file contains an unsupported shopping-lists format.');
  }

  const ids = new Set<string>();
  return value.map((list): SharedShoppingList => {
    if (
      !isRecord(list) ||
      typeof list.id !== 'string' ||
      !list.id.trim() ||
      typeof list.name !== 'string' ||
      !list.name.trim() ||
      !(list.color === null || list.color === undefined || typeof list.color === 'string') ||
      !isValidTimestamp(list.createdAt) ||
      !isValidTimestamp(list.updatedAt) ||
      !isOptionalTimestamp(list.deletedAt)
    ) {
      throw new Error('The shared Drive file contains an invalid shopping list.');
    }

    const id = list.id.trim();
    if (ids.has(id)) {
      throw new Error('The shared Drive file contains duplicate shopping lists.');
    }
    ids.add(id);

    return {
      id,
      name: list.name.trim(),
      color: normalizeShoppingListColor(typeof list.color === 'string' ? list.color : null),
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      deletedAt: id === DEFAULT_SHOPPING_LIST_ID ? null : (list.deletedAt ?? null),
    };
  });
}

export function parseSharedShoppingFile(value: unknown): SharedShoppingFile {
  if (
    !isRecord(value) ||
    value.app !== 'Partnerko' ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.items)
  ) {
    throw new Error('The shared Drive file contains an unsupported shopping-list format.');
  }

  const ids = new Set<string>();
  const items = value.items.map((item): SharedShoppingItem => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      !(item.listId === undefined || item.listId === null || typeof item.listId === 'string') ||
      !isOptionalAuthor(item.createdBy) ||
      !isValidTimestamp(item.createdAt) ||
      !isValidTimestamp(item.updatedAt) ||
      !(item.boughtAt === null || isValidTimestamp(item.boughtAt)) ||
      !(item.deletedAt === null || item.deletedAt === undefined || isValidTimestamp(item.deletedAt))
    ) {
      throw new Error('The shared Drive file contains an invalid shopping item.');
    }
    if (ids.has(item.id)) {
      throw new Error('The shared Drive file contains duplicate shopping items.');
    }
    ids.add(item.id);

    return {
      id: item.id,
      name: item.name,
      listId: toStorageListId(typeof item.listId === 'string' ? item.listId : null),
      createdBy: normalizeAuthorName(typeof item.createdBy === 'string' ? item.createdBy : null),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      boughtAt: item.boughtAt,
      deletedAt: item.deletedAt ?? null,
    };
  });

  return {
    shoppingLists: parseSharedShoppingLists(value.shoppingLists),
    items,
    tasks: parseSharedTasks(value.tasks),
    expenses: parseSharedExpenses(value.expenses),
    expenseCategories: parseSharedExpenseCategories(value.expenseCategories),
    monthlyBudgets: parseSharedMonthlyBudgets(value.monthlyBudgets),
    devices: parseSharedDevices(value.devices),
  };
}

function mergeSharedDevices(
  remoteDevices: SharedDeviceRegistration[],
  localDevice: LocalDeviceRegistrationInput | undefined,
  accountEmail: string,
  nowMs: number,
): SharedDeviceRegistration[] {
  const devicesById = new Map<string, SharedDeviceRegistration>();
  for (const device of remoteDevices) {
    const existing = devicesById.get(device.deviceId);
    if (!existing || Date.parse(device.updatedAt) > Date.parse(existing.updatedAt)) {
      devicesById.set(device.deviceId, device);
    }
  }

  if (localDevice?.pushToken) {
    const existing = devicesById.get(localDevice.deviceId);
    const unchanged =
      existing &&
      existing.accountEmail === accountEmail &&
      existing.pushToken === localDevice.pushToken &&
      existing.language === localDevice.language;

    if (!unchanged) {
      devicesById.set(localDevice.deviceId, {
        deviceId: localDevice.deviceId,
        accountEmail,
        pushToken: localDevice.pushToken,
        language: localDevice.language,
        updatedAt: new Date(nowMs).toISOString(),
      });
    }
  }

  return [...devicesById.values()].sort((first, second) =>
    first.deviceId < second.deviceId ? -1 : first.deviceId > second.deviceId ? 1 : 0,
  );
}

function needsDeviceRegistrationUpdate(
  remoteDevices: SharedDeviceRegistration[],
  localDevice: LocalDeviceRegistrationInput | undefined,
  accountEmail: string,
): boolean {
  if (!localDevice?.pushToken) {
    return false;
  }
  const existing = remoteDevices.find((device) => device.deviceId === localDevice.deviceId);
  return !(
    existing &&
    existing.accountEmail === accountEmail &&
    existing.pushToken === localDevice.pushToken &&
    existing.language === localDevice.language
  );
}

function toSharedShoppingList(list: SyncableShoppingList): SharedShoppingList {
  return {
    id: list.id,
    name: list.name,
    color: normalizeShoppingListColor(list.color),
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
    deletedAt: list.id === DEFAULT_SHOPPING_LIST_ID ? null : list.deletedAt,
  };
}

function chooseNewerShoppingList(
  first: SharedShoppingList,
  second: SharedShoppingList,
): SharedShoppingList {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([first.name, first.color, first.createdAt, first.deletedAt]);
  const secondValue = JSON.stringify([
    second.name,
    second.color,
    second.createdAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeShoppingLists(
  first: SharedShoppingList[],
  second: SharedShoppingList[],
): SharedShoppingList[] {
  const listsById = new Map<string, SharedShoppingList>();
  for (const list of [...first, ...second]) {
    const normalized: SharedShoppingList = {
      ...list,
      color: normalizeShoppingListColor(list.color),
      deletedAt: list.id === DEFAULT_SHOPPING_LIST_ID ? null : list.deletedAt,
    };
    const existing = listsById.get(normalized.id);
    listsById.set(
      normalized.id,
      existing ? chooseNewerShoppingList(existing, normalized) : normalized,
    );
  }

  return [...listsById.values()].sort((firstList, secondList) =>
    firstList.id < secondList.id ? -1 : firstList.id > secondList.id ? 1 : 0,
  );
}

function toSharedShoppingItem(item: SyncableShoppingItem): SharedShoppingItem {
  return {
    id: item.id,
    name: item.name,
    listId: toStorageListId(item.listId),
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    boughtAt: item.boughtAt,
    deletedAt: item.deletedAt,
  };
}

function chooseNewerShoppingItem(
  first: SharedShoppingItem,
  second: SharedShoppingItem,
): SharedShoppingItem {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([
    first.name,
    first.listId,
    first.createdBy,
    first.createdAt,
    first.boughtAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.name,
    second.listId,
    second.createdBy,
    second.createdAt,
    second.boughtAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeShoppingItems(
  first: SharedShoppingItem[],
  second: SharedShoppingItem[],
): SharedShoppingItem[] {
  const itemsById = new Map<string, SharedShoppingItem>();
  for (const item of [...first, ...second]) {
    const existing = itemsById.get(item.id);
    itemsById.set(
      item.id,
      existing ? chooseNewerShoppingItem(existing, item) : item,
    );
  }

  return [...itemsById.values()].sort((firstItem, secondItem) =>
    firstItem.id < secondItem.id ? -1 : firstItem.id > secondItem.id ? 1 : 0,
  );
}

function toSharedTaskItem(task: SyncableTaskItem): SharedTaskItem {
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    dueAt: task.dueAt,
    remindAt: task.remindAt,
    recurrenceUnit: task.recurrenceUnit,
    recurrenceInterval: task.recurrenceInterval,
    completedAt: task.completedAt,
    lastCompletedAt: task.lastCompletedAt,
    createdBy: task.createdBy,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    deletedAt: task.deletedAt,
  };
}

function chooseNewerTaskItem(first: SharedTaskItem, second: SharedTaskItem): SharedTaskItem {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([
    first.title,
    first.notes,
    first.dueAt,
    first.remindAt,
    first.recurrenceUnit,
    first.recurrenceInterval,
    first.completedAt,
    first.lastCompletedAt,
    first.createdBy,
    first.createdAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.title,
    second.notes,
    second.dueAt,
    second.remindAt,
    second.recurrenceUnit,
    second.recurrenceInterval,
    second.completedAt,
    second.lastCompletedAt,
    second.createdBy,
    second.createdAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeTaskItems(
  first: SharedTaskItem[],
  second: SharedTaskItem[],
): SharedTaskItem[] {
  const tasksById = new Map<string, SharedTaskItem>();
  for (const task of [...first, ...second]) {
    const existing = tasksById.get(task.id);
    tasksById.set(task.id, existing ? chooseNewerTaskItem(existing, task) : task);
  }

  return [...tasksById.values()].sort((firstTask, secondTask) =>
    firstTask.id < secondTask.id ? -1 : firstTask.id > secondTask.id ? 1 : 0,
  );
}

function toSharedExpenseItem(expense: SyncableExpenseItem): SharedExpenseItem {
  return {
    id: expense.id,
    title: expense.title,
    amount: expense.amount,
    categoryId: expense.categoryId,
    spentAt: expense.spentAt,
    notes: expense.notes,
    receiptInvoiceNumber: expense.receiptInvoiceNumber,
    receiptMerchant: expense.receiptMerchant,
    receiptItems: expense.receiptItems,
    createdBy: expense.createdBy,
    createdAt: expense.createdAt,
    updatedAt: expense.updatedAt,
    deletedAt: expense.deletedAt,
  };
}

function chooseNewerExpenseItem(
  first: SharedExpenseItem,
  second: SharedExpenseItem,
): SharedExpenseItem {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([
    first.title,
    first.amount,
    first.categoryId,
    first.spentAt,
    first.notes,
    first.receiptInvoiceNumber,
    first.receiptMerchant,
    first.receiptItems,
    first.createdBy,
    first.createdAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.title,
    second.amount,
    second.categoryId,
    second.spentAt,
    second.notes,
    second.receiptInvoiceNumber,
    second.receiptMerchant,
    second.receiptItems,
    second.createdBy,
    second.createdAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeExpenseItems(
  first: SharedExpenseItem[],
  second: SharedExpenseItem[],
): SharedExpenseItem[] {
  const expensesById = new Map<string, SharedExpenseItem>();
  for (const expense of [...first, ...second]) {
    const existing = expensesById.get(expense.id);
    expensesById.set(
      expense.id,
      existing ? chooseNewerExpenseItem(existing, expense) : expense,
    );
  }

  return [...expensesById.values()].sort((firstItem, secondItem) =>
    firstItem.id < secondItem.id ? -1 : firstItem.id > secondItem.id ? 1 : 0,
  );
}

function toSharedExpenseCategory(category: SyncableExpenseCategory): SharedExpenseCategory {
  return {
    id: category.id,
    name: category.name,
    color: category.color,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
    deletedAt: category.deletedAt,
  };
}

function chooseNewerExpenseCategory(
  first: SharedExpenseCategory,
  second: SharedExpenseCategory,
): SharedExpenseCategory {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([first.name, first.color, first.createdAt, first.deletedAt]);
  const secondValue = JSON.stringify([
    second.name,
    second.color,
    second.createdAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeExpenseCategories(
  first: SharedExpenseCategory[],
  second: SharedExpenseCategory[],
): SharedExpenseCategory[] {
  const categoriesById = new Map<string, SharedExpenseCategory>();
  for (const category of [...first, ...second]) {
    const existing = categoriesById.get(category.id);
    categoriesById.set(
      category.id,
      existing ? chooseNewerExpenseCategory(existing, category) : category,
    );
  }

  return [...categoriesById.values()].sort((firstItem, secondItem) =>
    firstItem.id < secondItem.id ? -1 : firstItem.id > secondItem.id ? 1 : 0,
  );
}

function toSharedMonthlyBudget(budget: SyncableMonthlyBudget): SharedMonthlyBudget {
  return {
    id: budget.id,
    month: budget.month,
    categoryId: budget.categoryId,
    amount: budget.amount,
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
    deletedAt: budget.deletedAt,
  };
}

function chooseNewerMonthlyBudget(
  first: SharedMonthlyBudget,
  second: SharedMonthlyBudget,
): SharedMonthlyBudget {
  const firstTime = Date.parse(first.updatedAt);
  const secondTime = Date.parse(second.updatedAt);
  if (firstTime !== secondTime) {
    return firstTime > secondTime ? first : second;
  }
  if (Boolean(first.deletedAt) !== Boolean(second.deletedAt)) {
    return first.deletedAt ? first : second;
  }

  const firstValue = JSON.stringify([
    first.month,
    first.categoryId,
    first.amount,
    first.createdAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.month,
    second.categoryId,
    second.amount,
    second.createdAt,
    second.deletedAt,
  ]);
  return firstValue >= secondValue ? first : second;
}

function mergeMonthlyBudgets(
  first: SharedMonthlyBudget[],
  second: SharedMonthlyBudget[],
): SharedMonthlyBudget[] {
  const budgetsById = new Map<string, SharedMonthlyBudget>();
  for (const budget of [...first, ...second]) {
    const existing = budgetsById.get(budget.id);
    budgetsById.set(
      budget.id,
      existing ? chooseNewerMonthlyBudget(existing, budget) : budget,
    );
  }

  return [...budgetsById.values()].sort((firstItem, secondItem) =>
    firstItem.id < secondItem.id ? -1 : firstItem.id > secondItem.id ? 1 : 0,
  );
}

export function shoppingListContents(
  items: SharedShoppingItem[],
  devices: SharedDeviceRegistration[] = [],
  tasks: SharedTaskItem[] = [],
  expenses: SharedExpenseItem[] = [],
  expenseCategories: SharedExpenseCategory[] = [],
  monthlyBudgets: SharedMonthlyBudget[] = [],
  shoppingLists: SharedShoppingList[] = [],
): string {
  const normalizedItems = items.map((item) => {
    const normalizedListId = toStorageListId(item.listId);
    return {
      id: item.id,
      name: item.name,
      ...(normalizedListId ? { listId: normalizedListId } : {}),
      createdBy: item.createdBy,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      boughtAt: item.boughtAt,
      deletedAt: item.deletedAt,
    };
  });

  const payload: {
    app: 'Partnerko';
    schemaVersion: 1;
    shoppingLists?: SharedShoppingList[];
    items: (Omit<SharedShoppingItem, 'listId'> & { listId?: string })[];
    tasks?: SharedTaskItem[];
    expenses?: SharedExpenseItem[];
    expenseCategories?: SharedExpenseCategory[];
    monthlyBudgets?: SharedMonthlyBudget[];
    devices?: SharedDeviceRegistration[];
  } = {
    app: 'Partnerko',
    schemaVersion: 1,
    items: normalizedItems,
  };

  if (shoppingLists.length > 0) {
    payload.shoppingLists = shoppingLists.map((list) => ({
      id: list.id,
      name: list.name,
      color: normalizeShoppingListColor(list.color),
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      deletedAt: list.id === DEFAULT_SHOPPING_LIST_ID ? null : list.deletedAt,
    }));
  }

  if (tasks.length > 0) {
    payload.tasks = tasks.map((task) => ({
      id: task.id,
      title: task.title,
      notes: task.notes,
      dueAt: task.dueAt,
      remindAt: task.remindAt,
      recurrenceUnit: task.recurrenceUnit,
      recurrenceInterval: task.recurrenceInterval,
      completedAt: task.completedAt,
      lastCompletedAt: task.lastCompletedAt,
      createdBy: task.createdBy,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      deletedAt: task.deletedAt,
    }));
  }

  if (expenses.length > 0) {
    payload.expenses = expenses.map((expense) => ({
      id: expense.id,
      title: expense.title,
      amount: roundRsdAmount(expense.amount),
      categoryId: expense.categoryId,
      spentAt: expense.spentAt,
      notes: expense.notes,
      receiptInvoiceNumber: expense.receiptInvoiceNumber,
      receiptMerchant: expense.receiptMerchant,
      receiptItems: expense.receiptItems,
      createdBy: expense.createdBy,
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
      deletedAt: expense.deletedAt,
    }));
  }

  if (expenseCategories.length > 0) {
    payload.expenseCategories = expenseCategories.map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
      deletedAt: category.deletedAt,
    }));
  }

  if (monthlyBudgets.length > 0) {
    payload.monthlyBudgets = monthlyBudgets.map((budget) => ({
      id: budget.id,
      month: budget.month,
      categoryId: budget.categoryId,
      amount: roundRsdAmount(budget.amount),
      createdAt: budget.createdAt,
      updatedAt: budget.updatedAt,
      deletedAt: budget.deletedAt,
    }));
  }

  if (devices.length > 0) {
    payload.devices = [...devices]
      .sort((first, second) =>
        first.deviceId < second.deviceId ? -1 : first.deviceId > second.deviceId ? 1 : 0,
      )
      .map((device) => ({
        deviceId: device.deviceId,
        accountEmail: device.accountEmail,
        pushToken: device.pushToken,
        language: device.language,
        updatedAt: device.updatedAt,
      }));
  }

  return JSON.stringify(payload);
}

function serializeSharedShoppingFile(file: SharedShoppingFile): string {
  return shoppingListContents(
    file.items,
    file.devices,
    file.tasks,
    file.expenses,
    file.expenseCategories,
    file.monthlyBudgets,
    file.shoppingLists,
  );
}

function hasAnyChecksum(meta: DriveFileVersionMeta): boolean {
  return Boolean(meta.sha256Checksum || meta.md5Checksum);
}

function metaMatchesCached(
  cached: CachedRemoteState,
  meta: DriveFileVersionMeta,
): boolean {
  if (!meta.version || meta.version !== cached.version) {
    return false;
  }

  let compared = 0;
  if (cached.sha256Checksum || meta.sha256Checksum) {
    if (cached.sha256Checksum !== meta.sha256Checksum) {
      return false;
    }
    compared += 1;
  }
  if (cached.md5Checksum || meta.md5Checksum) {
    if (cached.md5Checksum !== meta.md5Checksum) {
      return false;
    }
    compared += 1;
  }

  return compared > 0;
}

async function matchesMetaChecksum(
  rawText: string,
  meta: DriveFileVersionMeta,
  computeHash?: ComputeHashFn,
): Promise<boolean> {
  if (!computeHash) {
    return false;
  }

  if (meta.sha256Checksum) {
    const digest = await computeHash('SHA-256', rawText).catch(() => null);
    return Boolean(digest && digest.toLowerCase() === meta.sha256Checksum);
  }
  if (meta.md5Checksum) {
    const digest = await computeHash('MD5', rawText).catch(() => null);
    return Boolean(digest && digest.toLowerCase() === meta.md5Checksum);
  }
  return false;
}

async function fetchDriveVersionMeta(
  access: DriveAccess,
  fileId: string,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<DriveFileVersionMeta> {
  const response = await driveRequest(
    access,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${DRIVE_META_FIELDS}`,
    {},
    fetchImpl,
    now,
  );
  return parseDriveVersionMeta(await response.json());
}

async function readRemoteFileWithMeta(
  access: DriveAccess,
  fileId: string,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<{
  file: SharedShoppingFile;
  rawText: string;
  meta: DriveFileVersionMeta;
}> {
  const [meta, mediaResponse] = await Promise.all([
    fetchDriveVersionMeta(access, fileId, fetchImpl, now),
    driveRequest(
      access,
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
      {},
      fetchImpl,
      now,
    ),
  ]);

  const rawText = await mediaResponse.text();
  let contents: unknown;
  try {
    contents = JSON.parse(rawText);
  } catch {
    throw new Error('The shared Drive file is not valid JSON.');
  }

  return {
    file: parseSharedShoppingFile(contents),
    rawText,
    meta,
  };
}

async function writeSharedShoppingPayload(
  access: DriveAccess,
  fileId: string,
  payload: string,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<DriveFileVersionMeta> {
  const response = await driveRequest(
    access,
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${DRIVE_META_FIELDS}`,
    {
      method: 'PATCH',
      contentType: 'application/json; charset=UTF-8',
      body: payload,
    },
    fetchImpl,
    now,
  );

  try {
    return parseDriveVersionMeta(await response.json());
  } catch {
    return { version: null, md5Checksum: null, sha256Checksum: null };
  }
}

function getPartnerDevices(
  devices: SharedDeviceRegistration[],
  localDevice: LocalDeviceRegistrationInput | undefined,
): SharedDeviceRegistration[] {
  const localDeviceId = localDevice?.deviceId;
  const localPushToken = localDevice?.pushToken;
  return devices.filter(
    (device) =>
      device.deviceId !== localDeviceId &&
      Boolean(device.pushToken) &&
      device.pushToken !== localPushToken,
  );
}

function updateCachedRemoteState(
  fileId: string,
  accountEmail: string,
  meta: DriveFileVersionMeta,
  file: SharedShoppingFile,
): void {
  if (meta.version && hasAnyChecksum(meta)) {
    cachedRemoteState = {
      fileId,
      accountEmail: accountEmail.trim().toLowerCase(),
      version: meta.version,
      md5Checksum: meta.md5Checksum,
      sha256Checksum: meta.sha256Checksum,
      file,
    };
  } else {
    cachedRemoteState = null;
  }
}

export async function runDriveSync(
  db: SQLiteDatabase,
  options: { localDevice?: LocalDeviceRegistrationInput } | undefined,
  deps: SyncEngineDependencies,
): Promise<SyncResult | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const connection = await getDriveConnection(db);
  if (!connection) {
    cachedRemoteState = null;
    return null;
  }

  const normalizedAccountEmail = connection.accountEmail.trim().toLowerCase();
  if (
    cachedRemoteState &&
    (cachedRemoteState.fileId !== connection.fileId ||
      cachedRemoteState.accountEmail !== normalizedAccountEmail)
  ) {
    cachedRemoteState = null;
  }

  const access = await deps.getDriveAccessForSync(connection);
  const hadMatchingCache = Boolean(cachedRemoteState);

  if (
    cachedRemoteState &&
    !(await hasPendingLocalChanges(db)) &&
    !needsDeviceRegistrationUpdate(
      cachedRemoteState.file.devices,
      options?.localDevice,
      connection.accountEmail,
    )
  ) {
    const currentMeta = await fetchDriveVersionMeta(access, connection.fileId, fetchImpl, now);
    if (metaMatchesCached(cachedRemoteState, currentMeta)) {
      return {
        itemCount: cachedRemoteState.file.items.filter((item) => !item.deletedAt).length,
        taskCount: cachedRemoteState.file.tasks.filter((task) => !task.deletedAt).length,
        expenseCount: cachedRemoteState.file.expenses.filter((expense) => !expense.deletedAt).length,
        syncedAt: new Date(now()).toISOString(),
        partnerDevices: getPartnerDevices(cachedRemoteState.file.devices, options?.localDevice),
        usedFastNoOp: true,
        didRemoteChange: false,
        tasksChanged: false,
      };
    }
  }

  let snapshot = await getSyncLocalSnapshot(db);
  let didRemoteChange = false;

  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
    const remoteRead = await readRemoteFileWithMeta(access, connection.fileId, fetchImpl, now);
    const remoteFile = remoteRead.file;

    const mergedShoppingLists = mergeShoppingLists(
      snapshot.shoppingLists.map(toSharedShoppingList),
      remoteFile.shoppingLists,
    );
    const mergedItems = mergeShoppingItems(
      snapshot.items.map(toSharedShoppingItem),
      remoteFile.items,
    );
    const mergedTasks = mergeTaskItems(
      snapshot.tasks.map(toSharedTaskItem),
      remoteFile.tasks,
    );
    const mergedExpenses = mergeExpenseItems(
      snapshot.expenses.map(toSharedExpenseItem),
      remoteFile.expenses,
    );
    const mergedCategories = mergeExpenseCategories(
      snapshot.expenseCategories.map(toSharedExpenseCategory),
      remoteFile.expenseCategories,
    );
    const mergedBudgets = mergeMonthlyBudgets(
      snapshot.monthlyBudgets.map(toSharedMonthlyBudget),
      remoteFile.monthlyBudgets,
    );
    const mergedDevices = mergeSharedDevices(
      remoteFile.devices,
      options?.localDevice,
      connection.accountEmail,
      now(),
    );

    const mergedFile: SharedShoppingFile = {
      shoppingLists: mergedShoppingLists,
      items: mergedItems,
      tasks: mergedTasks,
      expenses: mergedExpenses,
      expenseCategories: mergedCategories,
      monthlyBudgets: mergedBudgets,
      devices: mergedDevices,
    };

    const mergedPayload = serializeSharedShoppingFile(mergedFile);
    const remotePayload = serializeSharedShoppingFile(remoteFile);

    let confirmedFile = remoteFile;
    let confirmedMeta = remoteRead.meta;

    if (mergedPayload !== remotePayload) {
      didRemoteChange = true;
      const afterMeta = await writeSharedShoppingPayload(
        access,
        connection.fileId,
        mergedPayload,
        fetchImpl,
        now,
      );

      const beforeVersion = parseIntegerVersion(remoteRead.meta.version);
      const afterVersion = parseIntegerVersion(afterMeta.version);
      const versionIncrementedCleanly =
        beforeVersion !== null &&
        afterVersion !== null &&
        afterVersion === beforeVersion + 1;

      const canSkipVerifyRead =
        versionIncrementedCleanly &&
        (await matchesMetaChecksum(remoteRead.rawText, remoteRead.meta, deps.computeHash)) &&
        (await matchesMetaChecksum(mergedPayload, afterMeta, deps.computeHash));

      if (canSkipVerifyRead) {
        confirmedFile = mergedFile;
        confirmedMeta = afterMeta;
      } else {
        const verifiedRead = await readRemoteFileWithMeta(
          access,
          connection.fileId,
          fetchImpl,
          now,
        );
        if (mergedPayload !== serializeSharedShoppingFile(verifiedRead.file)) {
          snapshot = await getSyncLocalSnapshot(db);
          continue;
        }
        confirmedFile = verifiedRead.file;
        confirmedMeta = verifiedRead.meta;
      }
    }

    const applyResult = await applySyncedSnapshot(db, snapshot, {
      shoppingLists: confirmedFile.shoppingLists,
      items: confirmedFile.items,
      tasks: confirmedFile.tasks,
      expenses: confirmedFile.expenses,
      expenseCategories: confirmedFile.expenseCategories,
      monthlyBudgets: confirmedFile.monthlyBudgets,
    });

    if (!applyResult.hasPending) {
      updateCachedRemoteState(
        connection.fileId,
        connection.accountEmail,
        confirmedMeta,
        confirmedFile,
      );

      if ((applyResult.tasksChanged || !hadMatchingCache) && deps.onTasksChanged) {
        const currentTasks = await getTasks(db);
        void deps.onTasksChanged(currentTasks, options?.localDevice?.language ?? 'sr');
      }

      return {
        itemCount: confirmedFile.items.filter((item) => !item.deletedAt).length,
        taskCount: confirmedFile.tasks.filter((task) => !task.deletedAt).length,
        expenseCount: confirmedFile.expenses.filter((expense) => !expense.deletedAt).length,
        syncedAt: new Date(now()).toISOString(),
        partnerDevices: getPartnerDevices(confirmedFile.devices, options?.localDevice),
        usedFastNoOp: false,
        didRemoteChange,
        tasksChanged: applyResult.tasksChanged,
      };
    }

    snapshot = await getSyncLocalSnapshot(db);
  }

  throw new Error(
    'The shared list changed repeatedly during sync. Your local changes are saved; try syncing again.',
  );
}

export function enqueueSerializedSync<T>(task: () => Promise<T>): Promise<T> {
  const run = activeSyncChain.then(task);
  activeSyncChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
