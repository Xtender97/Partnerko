import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  clearIosDriveRefreshToken,
  getIosDriveRefreshToken,
  getIosGoogleClientId,
  pickSharedFileOnIos,
  refreshIosDriveAccessTokenForAccount,
  saveIosDriveRefreshToken,
} from '@/services/ios-drive-picker';
import { reconcileTaskReminders } from '@/services/notifications';
import { refreshIosDriveAccessToken } from '@/utils/ios-drive-picker';
import {
  clearCachedDriveAccessToken,
  DRIVE_API,
  DRIVE_UPLOAD_API,
  driveRequest,
  enqueueSerializedSync,
  getCachedDriveAccessToken,
  isRecord,
  parseDriveFile,
  resetDriveSyncCache,
  runDriveSync,
  setCachedDriveAccessToken,
  SHARED_LIST_NAME,
  type DriveAccess,
  type DriveFile,
  type HashAlgorithm,
  type LocalDeviceRegistrationInput,
  type SyncResult,
} from '@/services/sync-engine';
import type { DriveConnection } from '@/storage/database';

export type {
  LocalDeviceRegistrationInput,
  SharedDeviceRegistration,
  SyncResult,
} from '@/services/sync-engine';
export { resetDriveSyncCache } from '@/services/sync-engine';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const MULTIPART_BOUNDARY = 'partnerko_shared_list_boundary';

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

export async function getConfiguredGoogleSignin() {
  return getGoogleSignin();
}

export function isGoogleSignInConfigured() {
  return isGoogleDriveConfigured();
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
      clearCachedDriveAccessToken(accountEmail);
      const googleDrivePicker = await getAndroidDrivePicker();
      await googleDrivePicker.clearAccessToken(staleAccessToken);
      const refreshedToken = await googleDrivePicker.getAccessToken(accountEmail);
      setCachedDriveAccessToken(accountEmail, refreshedToken);
      return refreshedToken;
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

function createIosPickerDriveAccess(
  accountEmail: string,
  accessToken: string,
  initialRefreshToken?: string,
): DriveAccess {
  let activeRefreshToken = initialRefreshToken;

  return {
    accountEmail,
    accessToken,
    refreshAccessToken: async () => {
      clearCachedDriveAccessToken(accountEmail);
      const fromKeychain = await refreshIosDriveAccessTokenForAccount(accountEmail);
      let refreshedToken = fromKeychain;

      if (!refreshedToken) {
        if (!activeRefreshToken) {
          throw new Error(
            'Google Drive authorization expired. Reconnect Drive from Settings to resume syncing.',
          );
        }
        const refreshed = await refreshIosDriveAccessToken({
          iosClientId: getIosGoogleClientId(),
          refreshToken: activeRefreshToken,
        });
        if (refreshed.refreshToken) {
          activeRefreshToken = refreshed.refreshToken;
        }
        refreshedToken = refreshed.accessToken;
      }

      setCachedDriveAccessToken(accountEmail, refreshedToken);
      return refreshedToken;
    },
  };
}

async function getIosPickerDriveAccessIfStored(accountEmail: string): Promise<DriveAccess | null> {
  const hasIosPickerToken = Boolean(await getIosDriveRefreshToken(accountEmail));
  if (!hasIosPickerToken) {
    return null;
  }

  const cachedToken = getCachedDriveAccessToken(accountEmail);
  if (cachedToken) {
    return createIosPickerDriveAccess(accountEmail, cachedToken);
  }

  const accessToken = await refreshIosDriveAccessTokenForAccount(accountEmail);
  if (!accessToken) {
    throw new Error('Google Drive authorization expired. Reconnect Drive from Settings to resume syncing.');
  }
  setCachedDriveAccessToken(accountEmail, accessToken);
  return createIosPickerDriveAccess(accountEmail, accessToken);
}

async function getDriveAccessForSync(connection: DriveConnection): Promise<DriveAccess> {
  if (Platform.OS === 'android') {
    const cachedToken = getCachedDriveAccessToken(connection.accountEmail);
    if (cachedToken) {
      return createAndroidDriveAccess(connection.accountEmail, cachedToken);
    }

    const googleDrivePicker = await getAndroidDrivePicker();
    const accessToken = await googleDrivePicker.getAccessToken(connection.accountEmail);
    setCachedDriveAccessToken(connection.accountEmail, accessToken);
    return createAndroidDriveAccess(connection.accountEmail, accessToken);
  }

  if (Platform.OS === 'ios') {
    const iosPickerAccess = await getIosPickerDriveAccessIfStored(connection.accountEmail);
    if (iosPickerAccess) {
      return iosPickerAccess;
    }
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

  const userEmail = user.user.email;
  const cachedToken = getCachedDriveAccessToken(userEmail);
  const accessToken = cachedToken ?? (await googleSignin.getTokens()).accessToken;
  if (!cachedToken) {
    setCachedDriveAccessToken(userEmail, accessToken);
  }

  return {
    accessToken,
    accountEmail: userEmail,
    refreshAccessToken: async (staleAccessToken) => {
      clearCachedDriveAccessToken(userEmail);
      await googleSignin.clearCachedAccessToken(staleAccessToken);
      const refreshedTokens = await googleSignin.getTokens();
      setCachedDriveAccessToken(userEmail, refreshedTokens.accessToken);
      return refreshedTokens.accessToken;
    },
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
  resetDriveSyncCache();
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
  resetDriveSyncCache();
  const access = await getDriveAccess();
  const fileId = getFileId(input);
  const file = await getSharedListFile(access, fileId);
  return toConnection(file, access.accountEmail);
}

export async function joinSharedShoppingListFromDrivePicker(): Promise<DriveConnection> {
  if (Platform.OS === 'android') {
    resetDriveSyncCache();
    const accountEmail = await getSelectedGoogleAccountEmail();
    const googleDrivePicker = await getAndroidDrivePicker();
    const selectedFile = await googleDrivePicker.pickSharedFile(accountEmail);
    const pickerAccess = createAndroidDriveAccess(accountEmail, selectedFile.accessToken);
    const file = await getSharedListFile(pickerAccess, selectedFile.fileId);
    setCachedDriveAccessToken(accountEmail, pickerAccess.accessToken);
    return toConnection(file, accountEmail);
  }

  if (Platform.OS === 'ios') {
    resetDriveSyncCache();
    const picked = await pickSharedFileOnIos();
    const pickerAccess = createIosPickerDriveAccess(
      picked.accountEmail,
      picked.accessToken,
      picked.refreshToken,
    );
    const file = await getSharedListFile(pickerAccess, picked.fileId);
    await saveIosDriveRefreshToken(picked.accountEmail, picked.refreshToken);
    setCachedDriveAccessToken(picked.accountEmail, pickerAccess.accessToken);
    return toConnection(file, picked.accountEmail);
  }

  throw new Error('Google Drive file selection is available on Android and iOS only.');
}

async function computeDigestHash(algorithm: HashAlgorithm, value: string): Promise<string | null> {
  try {
    const cryptoAlgorithm =
      algorithm === 'SHA-256'
        ? Crypto.CryptoDigestAlgorithm.SHA256
        : Crypto.CryptoDigestAlgorithm.MD5;
    const digest = await Crypto.digestStringAsync(cryptoAlgorithm, value, {
      encoding: Crypto.CryptoEncoding.HEX,
    });
    return digest.toLowerCase();
  } catch {
    return null;
  }
}

export async function syncShoppingList(
  db: SQLiteDatabase,
  options?: { localDevice?: LocalDeviceRegistrationInput },
): Promise<SyncResult | null> {
  return enqueueSerializedSync(() =>
    runDriveSync(db, options, {
      getDriveAccessForSync,
      computeHash: computeDigestHash,
      onTasksChanged: (tasks, language) => {
        void reconcileTaskReminders(tasks, language);
      },
    }),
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

export async function shareSharedShoppingList(
  fileId: string,
  partnerEmail: string,
  accountEmail?: string,
) {
  const iosPickerAccess =
    Platform.OS === 'ios' && accountEmail
      ? await getIosPickerDriveAccessIfStored(accountEmail)
      : null;
  const access = iosPickerAccess ?? (await getDriveAccess());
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

export async function signOutFromGoogleDrive(accountEmail?: string) {
  resetDriveSyncCache();
  if (Platform.OS === 'web') {
    return;
  }
  if (Platform.OS === 'ios' && accountEmail) {
    await clearIosDriveRefreshToken(accountEmail, { revoke: true }).catch(() => {});
  }
  const { GoogleOneTapSignIn: googleSignin } = await import('react-native-nitro-google-signin');
  await googleSignin.signOut();
}
