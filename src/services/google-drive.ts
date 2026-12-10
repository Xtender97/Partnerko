import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Language } from '@/constants/translations';
import { reconcileTaskReminders } from '@/services/notifications';
import {
  applySyncedExpenseCategories,
  applySyncedExpenses,
  applySyncedMonthlyBudgets,
  applySyncedShoppingItems,
  applySyncedTasks,
  getDriveConnection,
  getSyncableExpenseCategories,
  getSyncableExpenses,
  getSyncableMonthlyBudgets,
  getSyncableShoppingItems,
  getSyncableTasks,
  getTasks,
  type DriveConnection,
  type SharedExpenseCategory,
  type SharedExpenseItem,
  type SharedMonthlyBudget,
  type SharedShoppingItem,
  type SharedTaskItem,
  type SyncableExpenseCategory,
  type SyncableExpenseItem,
  type SyncableMonthlyBudget,
  type SyncableShoppingItem,
  type SyncableTaskItem,
} from '@/storage/database';
import { normalizeAuthorName } from '@/utils/author';
import {
  CUSTOM_CATEGORY_COLORS,
  isValidMonthKey,
  roundRsdAmount,
  type ReceiptLineItem,
} from '@/utils/spending';
import { clampRecurrenceInterval } from '@/utils/tasks';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SHARED_LIST_NAME = 'Partnerko shared shopping list';
const MULTIPART_BOUNDARY = 'partnerko_shared_list_boundary';
const MAX_SYNC_ATTEMPTS = 5;

interface DriveAccess {
  accessToken: string;
  accountEmail: string;
  refreshAccessToken: (staleAccessToken: string) => Promise<string>;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  capabilities?: {
    canEdit?: boolean;
    canShare?: boolean;
  };
}

interface DrivePermission {
  id: string;
  emailAddress?: string;
  role: string;
  type: string;
}

let googleSignInConfigured = false;

export function isGoogleDriveConfigured() {
  if (Platform.OS === 'web' || !process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) {
    return false;
  }

  return Platform.OS !== 'ios' || Boolean(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID);
}

async function getGoogleSignin() {
  if (Platform.OS === 'web') {
    throw new Error('Google Drive sign-in is available in the mobile app development build.');
  }

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) {
    throw new Error('Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to .env.local before connecting Drive.');
  }

  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (Platform.OS === 'ios' && !iosClientId) {
    throw new Error('Add EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID to .env.local before connecting on iOS.');
  }

  const { GoogleOneTapSignIn } = await import('react-native-nitro-google-signin');
  if (!googleSignInConfigured) {
    GoogleOneTapSignIn.configure({
      webClientId,
      ...(Platform.OS === 'ios' && iosClientId ? { iosClientId } : {}),
      scopes: [DRIVE_SCOPE],
    });
    googleSignInConfigured = true;
  }

  return GoogleOneTapSignIn;
}

async function getDriveAccess(): Promise<DriveAccess> {
  const googleSignin = await getGoogleSignin();
  await googleSignin.checkPlayServices();
  let response = await googleSignin.signIn();
  if (response.type === 'noSavedCredentialFound') {
    response = await googleSignin.createAccount();
  }
  if (response.type === 'noSavedCredentialFound') {
    response = await googleSignin.presentExplicitSignIn();
  }
  if (response.type !== 'success' || !response.data) {
    throw new Error('Google sign-in was cancelled.');
  }

  const accountEmail = response.data.user.email;
  if (!accountEmail) {
    throw new Error('Google did not provide an account email.');
  }

  let accessToken: string;
  if (response.data.scopes.includes(DRIVE_SCOPE)) {
    const tokens = await googleSignin.getTokens();
    accessToken = tokens.accessToken;
  } else {
    const authorization = await googleSignin.requestScopes([DRIVE_SCOPE]);
    if (!authorization.accessToken) {
      throw new Error('Google Drive access was not granted.');
    }
    accessToken = authorization.accessToken;
  }

  return {
    accessToken,
    accountEmail,
    refreshAccessToken: async (staleAccessToken) => {
      await googleSignin.clearCachedAccessToken(staleAccessToken);
      const tokens = await googleSignin.getTokens();
      return tokens.accessToken;
    },
  };
}

async function getAndroidDrivePicker() {
  if (Platform.OS !== 'android') {
    throw new Error('Google Drive file selection is currently available on Android only.');
  }

  const { default: googleDrivePicker } = await import(
    '../../modules/google-drive-picker/src'
  );
  return googleDrivePicker;
}

function createAndroidDriveAccess(accountEmail: string, accessToken: string): DriveAccess {
  return {
    accountEmail,
    accessToken,
    refreshAccessToken: async (staleAccessToken) => {
      const googleDrivePicker = await getAndroidDrivePicker();
      await googleDrivePicker.clearAccessToken(staleAccessToken);
      return googleDrivePicker.getAccessToken(accountEmail);
    },
  };
}

async function getSelectedGoogleAccountEmail(): Promise<string> {
  const googleSignin = await getGoogleSignin();
  await googleSignin.checkPlayServices();

  const response = await googleSignin.presentExplicitSignIn();
  if (response.type !== 'success' || !response.data) {
    throw new Error('Google account selection was cancelled.');
  }

  const accountEmail = response.data.user.email;
  if (!accountEmail) {
    throw new Error('Google did not provide an account email.');
  }

  return accountEmail;
}

async function getDriveAccessForSync(connection: DriveConnection): Promise<DriveAccess> {
  if (Platform.OS === 'android') {
    const googleDrivePicker = await getAndroidDrivePicker();
    const accessToken = await googleDrivePicker.getAccessToken(connection.accountEmail);
    return createAndroidDriveAccess(connection.accountEmail, accessToken);
  }

  const googleSignin = await getGoogleSignin();
  const user = googleSignin.getCurrentUser();
  if (!user?.user.email) {
    throw new Error('Google sign-in expired. Reconnect Drive from Settings to resume syncing.');
  }
  if (user.user.email.toLowerCase() !== connection.accountEmail.toLowerCase()) {
    throw new Error(
      `Sign in to ${connection.accountEmail} in Settings to resume syncing this shared list.`,
    );
  }
  if (!user.scopes.includes(DRIVE_SCOPE)) {
    throw new Error('Google Drive access is missing. Reconnect Drive from Settings to resume syncing.');
  }

  const tokens = await googleSignin.getTokens();
  return {
    accessToken: tokens.accessToken,
    accountEmail: user.user.email,
    refreshAccessToken: async (staleAccessToken) => {
      await googleSignin.clearCachedAccessToken(staleAccessToken);
      const refreshedTokens = await googleSignin.getTokens();
      return refreshedTokens.accessToken;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseDriveFile(value: unknown): DriveFile {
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

function parsePermissions(value: unknown): DrivePermission[] {
  if (!isRecord(value) || !Array.isArray(value.permissions)) {
    throw new Error('Google Drive returned invalid sharing information.');
  }

  return value.permissions.map((permission) => {
    if (
      !isRecord(permission) ||
      typeof permission.id !== 'string' ||
      typeof permission.role !== 'string' ||
      typeof permission.type !== 'string'
    ) {
      throw new Error('Google Drive returned an invalid sharing permission.');
    }

    return {
      id: permission.id,
      emailAddress:
        typeof permission.emailAddress === 'string' ? permission.emailAddress : undefined,
      role: permission.role,
      type: permission.type,
    };
  });
}

async function throwDriveError(response: Response): Promise<never> {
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

async function driveRequest(
  access: DriveAccess,
  url: string,
  options: { method?: string; contentType?: string; body?: string } = {},
) {
  let accessToken = access.accessToken;
  const send = () =>
    fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
      },
      ...(options.body ? { body: options.body } : {}),
    });

  let response = await send();
  if (response.status === 401) {
    accessToken = await access.refreshAccessToken(accessToken);
    response = await send();
  }

  if (!response.ok) {
    await throwDriveError(response);
  }

  return response;
}

function driveFileLink(file: DriveFile) {
  return file.webViewLink ?? `https://drive.google.com/open?id=${encodeURIComponent(file.id)}`;
}

function toConnection(file: DriveFile, accountEmail: string): DriveConnection {
  return {
    fileId: file.id,
    accountEmail,
    webViewLink: driveFileLink(file),
  };
}

export async function createSharedShoppingList(): Promise<DriveConnection> {
  const access = await getDriveAccess();
  const metadata = JSON.stringify({ name: SHARED_LIST_NAME, mimeType: 'application/json' });
  const contents = JSON.stringify({ app: 'Partnerko', schemaVersion: 1, items: [] });
  const body = [
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    contents,
    `--${MULTIPART_BOUNDARY}--`,
    '',
  ].join('\r\n');

  const response = await driveRequest(
    access,
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id%2Cname%2CmimeType%2CwebViewLink`,
    {
      method: 'POST',
      contentType: `multipart/related; boundary=${MULTIPART_BOUNDARY}`,
      body,
    },
  );

  return toConnection(parseDriveFile(await response.json()), access.accountEmail);
}

function getFileId(input: string) {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Enter a Google Drive file link or file ID.');
  }

  let fileId = trimmed;
  if (trimmed.includes('://')) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error('Enter a valid Google Drive link or file ID.');
    }

    if (url.hostname !== 'drive.google.com' && url.hostname !== 'docs.google.com') {
      throw new Error('Use a Google Drive sharing link.');
    }

    fileId =
      url.searchParams.get('id') ??
      url.pathname.match(/\/(?:file|document|spreadsheets|presentation)\/d\/([^/]+)/)?.[1] ??
      '';
  }

  if (!/^[A-Za-z0-9_-]+$/.test(fileId)) {
    throw new Error('The Google Drive link does not contain a valid file ID.');
  }

  return fileId;
}

async function getSharedListFile(access: DriveAccess, fileId: string) {
  const fields = encodeURIComponent('id,name,mimeType,webViewLink,capabilities(canEdit,canShare)');
  const response = await driveRequest(
    access,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${fields}`,
  );
  const file = parseDriveFile(await response.json());

  if (file.name !== SHARED_LIST_NAME || file.mimeType !== 'application/json') {
    throw new Error('This is not a Partnerko shared shopping list file.');
  }
  if (file.capabilities?.canEdit !== true) {
    throw new Error('This Google account does not have edit access to the shared list.');
  }

  return file;
}

export async function joinSharedShoppingList(input: string): Promise<DriveConnection> {
  const access = await getDriveAccess();
  const fileId = getFileId(input);
  const file = await getSharedListFile(access, fileId);
  return toConnection(file, access.accountEmail);
}

export async function joinSharedShoppingListFromDrivePicker(): Promise<DriveConnection> {
  if (Platform.OS !== 'android') {
    throw new Error('Google Drive file selection is currently available on Android only.');
  }

  const accountEmail = await getSelectedGoogleAccountEmail();
  const googleDrivePicker = await getAndroidDrivePicker();
  const selectedFile = await googleDrivePicker.pickSharedFile(accountEmail);
  const pickerAccess = createAndroidDriveAccess(accountEmail, selectedFile.accessToken);
  const file = await getSharedListFile(pickerAccess, selectedFile.fileId);
  return toConnection(file, accountEmail);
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

interface SharedShoppingFile {
  items: SharedShoppingItem[];
  tasks: SharedTaskItem[];
  expenses: SharedExpenseItem[];
  expenseCategories: SharedExpenseCategory[];
  monthlyBudgets: SharedMonthlyBudget[];
  devices: SharedDeviceRegistration[];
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

function parseSharedShoppingFile(value: unknown): SharedShoppingFile {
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
      createdBy: normalizeAuthorName(typeof item.createdBy === 'string' ? item.createdBy : null),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      boughtAt: item.boughtAt,
      deletedAt: item.deletedAt ?? null,
    };
  });

  return {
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
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return [...devicesById.values()].sort((first, second) =>
    first.deviceId < second.deviceId ? -1 : first.deviceId > second.deviceId ? 1 : 0,
  );
}

function toSharedShoppingItem(item: SyncableShoppingItem): SharedShoppingItem {
  return {
    id: item.id,
    name: item.name,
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
    first.createdBy,
    first.createdAt,
    first.boughtAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.name,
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

function shoppingListContents(
  items: SharedShoppingItem[],
  devices: SharedDeviceRegistration[] = [],
  tasks: SharedTaskItem[] = [],
  expenses: SharedExpenseItem[] = [],
  expenseCategories: SharedExpenseCategory[] = [],
  monthlyBudgets: SharedMonthlyBudget[] = [],
) {
  const normalizedItems = items.map((item) => ({
    id: item.id,
    name: item.name,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    boughtAt: item.boughtAt,
    deletedAt: item.deletedAt,
  }));

  const payload: {
    app: 'Partnerko';
    schemaVersion: 1;
    items: SharedShoppingItem[];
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

async function readSharedShoppingFile(
  access: DriveAccess,
  fileId: string,
): Promise<SharedShoppingFile> {
  await getSharedListFile(access, fileId);
  const response = await driveRequest(
    access,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
  );

  let contents: unknown;
  try {
    contents = await response.json();
  } catch {
    throw new Error('The shared Drive file is not valid JSON.');
  }

  return parseSharedShoppingFile(contents);
}

async function writeSharedShoppingFile(
  access: DriveAccess,
  fileId: string,
  items: SharedShoppingItem[],
  devices: SharedDeviceRegistration[],
  tasks: SharedTaskItem[],
  expenses: SharedExpenseItem[],
  expenseCategories: SharedExpenseCategory[],
  monthlyBudgets: SharedMonthlyBudget[],
) {
  await driveRequest(
    access,
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media`,
    {
      method: 'PATCH',
      contentType: 'application/json; charset=UTF-8',
      body: shoppingListContents(
        items,
        devices,
        tasks,
        expenses,
        expenseCategories,
        monthlyBudgets,
      ),
    },
  );
}

let activeSyncChain: Promise<void> = Promise.resolve();

export async function syncShoppingList(
  db: SQLiteDatabase,
  options?: { localDevice?: LocalDeviceRegistrationInput },
) {
  const run = activeSyncChain.then(() => runSyncShoppingList(db, options));
  activeSyncChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function runSyncShoppingList(
  db: SQLiteDatabase,
  options?: { localDevice?: LocalDeviceRegistrationInput },
) {
  const connection = await getDriveConnection(db);
  if (!connection) {
    return null;
  }

  const access = await getDriveAccessForSync(connection);
  let itemsSnapshot = await getSyncableShoppingItems(db);
  let tasksSnapshot = await getSyncableTasks(db);
  let expensesSnapshot = await getSyncableExpenses(db);
  let categoriesSnapshot = await getSyncableExpenseCategories(db);
  let budgetsSnapshot = await getSyncableMonthlyBudgets(db);

  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
    const remoteFile = await readSharedShoppingFile(access, connection.fileId);
    const mergedItems = mergeShoppingItems(
      itemsSnapshot.map(toSharedShoppingItem),
      remoteFile.items,
    );
    const mergedTasks = mergeTaskItems(
      tasksSnapshot.map(toSharedTaskItem),
      remoteFile.tasks,
    );
    const mergedExpenses = mergeExpenseItems(
      expensesSnapshot.map(toSharedExpenseItem),
      remoteFile.expenses,
    );
    const mergedCategories = mergeExpenseCategories(
      categoriesSnapshot.map(toSharedExpenseCategory),
      remoteFile.expenseCategories,
    );
    const mergedBudgets = mergeMonthlyBudgets(
      budgetsSnapshot.map(toSharedMonthlyBudget),
      remoteFile.monthlyBudgets,
    );
    const mergedDevices = mergeSharedDevices(
      remoteFile.devices,
      options?.localDevice,
      connection.accountEmail,
    );
    let confirmedFile = remoteFile;

    const mergedPayload = shoppingListContents(
      mergedItems,
      mergedDevices,
      mergedTasks,
      mergedExpenses,
      mergedCategories,
      mergedBudgets,
    );
    const remotePayload = shoppingListContents(
      remoteFile.items,
      remoteFile.devices,
      remoteFile.tasks,
      remoteFile.expenses,
      remoteFile.expenseCategories,
      remoteFile.monthlyBudgets,
    );

    if (mergedPayload !== remotePayload) {
      await writeSharedShoppingFile(
        access,
        connection.fileId,
        mergedItems,
        mergedDevices,
        mergedTasks,
        mergedExpenses,
        mergedCategories,
        mergedBudgets,
      );
      confirmedFile = await readSharedShoppingFile(access, connection.fileId);
      if (
        mergedPayload !==
        shoppingListContents(
          confirmedFile.items,
          confirmedFile.devices,
          confirmedFile.tasks,
          confirmedFile.expenses,
          confirmedFile.expenseCategories,
          confirmedFile.monthlyBudgets,
        )
      ) {
        itemsSnapshot = await getSyncableShoppingItems(db);
        tasksSnapshot = await getSyncableTasks(db);
        expensesSnapshot = await getSyncableExpenses(db);
        categoriesSnapshot = await getSyncableExpenseCategories(db);
        budgetsSnapshot = await getSyncableMonthlyBudgets(db);
        continue;
      }
    }

    const hasPendingItems = await applySyncedShoppingItems(
      db,
      itemsSnapshot,
      confirmedFile.items,
    );
    const hasPendingTasks = await applySyncedTasks(
      db,
      tasksSnapshot,
      confirmedFile.tasks,
    );
    const hasPendingExpenses = await applySyncedExpenses(
      db,
      expensesSnapshot,
      confirmedFile.expenses,
    );
    const hasPendingCategories = await applySyncedExpenseCategories(
      db,
      categoriesSnapshot,
      confirmedFile.expenseCategories,
    );
    const hasPendingBudgets = await applySyncedMonthlyBudgets(
      db,
      budgetsSnapshot,
      confirmedFile.monthlyBudgets,
    );
    if (
      !hasPendingItems &&
      !hasPendingTasks &&
      !hasPendingExpenses &&
      !hasPendingCategories &&
      !hasPendingBudgets
    ) {
      const currentTasks = await getTasks(db);
      void reconcileTaskReminders(
        currentTasks,
        options?.localDevice?.language ?? 'sr',
      );

      const localDeviceId = options?.localDevice?.deviceId;
      const localPushToken = options?.localDevice?.pushToken;
      const partnerDevices = confirmedFile.devices.filter(
        (device) =>
          device.deviceId !== localDeviceId &&
          Boolean(device.pushToken) &&
          device.pushToken !== localPushToken,
      );
      return {
        itemCount: confirmedFile.items.filter((item) => !item.deletedAt).length,
        taskCount: confirmedFile.tasks.filter((task) => !task.deletedAt).length,
        expenseCount: confirmedFile.expenses.filter((expense) => !expense.deletedAt).length,
        syncedAt: new Date().toISOString(),
        partnerDevices,
      };
    }

    itemsSnapshot = await getSyncableShoppingItems(db);
    tasksSnapshot = await getSyncableTasks(db);
    expensesSnapshot = await getSyncableExpenses(db);
    categoriesSnapshot = await getSyncableExpenseCategories(db);
    budgetsSnapshot = await getSyncableMonthlyBudgets(db);
  }

  throw new Error(
    'The shared list changed repeatedly during sync. Your local changes are saved; try syncing again.',
  );
}

export const syncSharedData = syncShoppingList;

function validateEmail(email: string) {
  const normalized = email.trim();
  const atIndex = normalized.indexOf('@');
  if (
    atIndex <= 0 ||
    atIndex !== normalized.lastIndexOf('@') ||
    !normalized.slice(atIndex + 1).includes('.') ||
    /\s/.test(normalized)
  ) {
    throw new Error('Enter a valid Google account email address.');
  }
  return normalized;
}

export async function shareSharedShoppingList(fileId: string, partnerEmail: string) {
  const access = await getDriveAccess();
  const email = validateEmail(partnerEmail);
  if (email.toLowerCase() === access.accountEmail.toLowerCase()) {
    throw new Error('Enter your partner’s Google account email, not your own.');
  }

  const file = await getSharedListFile(access, fileId);
  if (file.capabilities?.canShare !== true) {
    throw new Error('This Google account cannot share the selected file.');
  }

  const fields = encodeURIComponent('permissions(id,emailAddress,role,type)');
  const permissionsResponse = await driveRequest(
    access,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?fields=${fields}`,
  );
  const permissions = parsePermissions(await permissionsResponse.json());
  const existing = permissions.find(
    (permission) =>
      permission.type === 'user' && permission.emailAddress?.toLowerCase() === email.toLowerCase(),
  );

  if (existing?.role === 'writer') {
    return;
  }

  if (existing) {
    await driveRequest(
      access,
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(existing.id)}`,
      {
        method: 'PATCH',
        contentType: 'application/json',
        body: JSON.stringify({ role: 'writer' }),
      },
    );
    return;
  }

  await driveRequest(
    access,
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true`,
    {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: email }),
    },
  );
}

export async function signOutFromGoogleDrive() {
  if (Platform.OS === 'web') {
    return;
  }
  const { GoogleOneTapSignIn: googleSignin } = await import('react-native-nitro-google-signin');
  await googleSignin.signOut();
}
