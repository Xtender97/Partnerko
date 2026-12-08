import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Language } from '@/constants/translations';
import {
  applySyncedShoppingItems,
  getDriveConnection,
  getSyncableShoppingItems,
  type DriveConnection,
  type SharedShoppingItem,
  type SyncableShoppingItem,
} from '@/storage/database';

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
  devices: SharedDeviceRegistration[];
}

function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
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
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      boughtAt: item.boughtAt,
      deletedAt: item.deletedAt ?? null,
    };
  });

  return {
    items,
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
    first.createdAt,
    first.boughtAt,
    first.deletedAt,
  ]);
  const secondValue = JSON.stringify([
    second.name,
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

function shoppingListContents(
  items: SharedShoppingItem[],
  devices: SharedDeviceRegistration[] = [],
) {
  const normalizedItems = items.map((item) => ({
    id: item.id,
    name: item.name,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    boughtAt: item.boughtAt,
    deletedAt: item.deletedAt,
  }));

  if (!devices.length) {
    return JSON.stringify({
      app: 'Partnerko',
      schemaVersion: 1,
      items: normalizedItems,
    });
  }

  const normalizedDevices = [...devices]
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

  return JSON.stringify({
    app: 'Partnerko',
    schemaVersion: 1,
    items: normalizedItems,
    devices: normalizedDevices,
  });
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
) {
  await driveRequest(
    access,
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media`,
    {
      method: 'PATCH',
      contentType: 'application/json; charset=UTF-8',
      body: shoppingListContents(items, devices),
    },
  );
}

export async function syncShoppingList(
  db: SQLiteDatabase,
  options?: { localDevice?: LocalDeviceRegistrationInput },
) {
  const connection = await getDriveConnection(db);
  if (!connection) {
    return null;
  }

  const access = await getDriveAccessForSync(connection);
  let snapshot = await getSyncableShoppingItems(db);

  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
    const remoteFile = await readSharedShoppingFile(access, connection.fileId);
    const mergedItems = mergeShoppingItems(
      snapshot.map(toSharedShoppingItem),
      remoteFile.items,
    );
    const mergedDevices = mergeSharedDevices(
      remoteFile.devices,
      options?.localDevice,
      connection.accountEmail,
    );
    let confirmedFile = remoteFile;

    if (
      shoppingListContents(mergedItems, mergedDevices) !==
      shoppingListContents(remoteFile.items, remoteFile.devices)
    ) {
      await writeSharedShoppingFile(access, connection.fileId, mergedItems, mergedDevices);
      confirmedFile = await readSharedShoppingFile(access, connection.fileId);
      if (
        shoppingListContents(mergedItems, mergedDevices) !==
        shoppingListContents(confirmedFile.items, confirmedFile.devices)
      ) {
        snapshot = await getSyncableShoppingItems(db);
        continue;
      }
    }

    const hasPendingChanges = await applySyncedShoppingItems(
      db,
      snapshot,
      confirmedFile.items,
    );
    if (!hasPendingChanges) {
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
        syncedAt: new Date().toISOString(),
        partnerDevices,
      };
    }

    snapshot = await getSyncableShoppingItems(db);
  }

  throw new Error(
    'The shared list changed repeatedly during sync. Your local changes are saved; try syncing again.',
  );
}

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
