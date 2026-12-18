import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

import {
  assertSinglePickedFileId,
  base64ToBase64Url,
  buildIosPickerAuthUrl,
  buildIosPickerRedirectUri,
  buildIosRefreshTokenStorageKey,
  bytesToBase64Url,
  deriveIosReversedClientIdScheme,
  exchangeIosPickerAuthCode,
  fetchDriveAccountEmail,
  IOS_GOOGLE_REVOKE_ENDPOINT,
  IosDriveAuthRevokedError,
  parseIosPickerCallbackUrl,
  refreshIosDriveAccessToken,
} from '@/utils/ios-drive-picker';

export interface PickedIosDriveFile {
  fileId: string;
  accountEmail: string;
  accessToken: string;
  refreshToken: string;
}

/**
 * Reads and validates the configured iOS Google OAuth client ID.
 */
export function getIosGoogleClientId(): string {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? '';
  if (!iosClientId) {
    throw new Error('Add EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID to .env.local before connecting on iOS.');
  }
  deriveIosReversedClientIdScheme(iosClientId);
  return iosClientId;
}

async function getRefreshTokenKey(accountEmail: string): Promise<string> {
  const normalizedEmail = accountEmail.trim().toLowerCase();
  if (!normalizedEmail.includes('@')) {
    throw new Error('The selected Google account email is invalid.');
  }
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    normalizedEmail,
    { encoding: Crypto.CryptoEncoding.HEX },
  );
  return buildIosRefreshTokenStorageKey(digest);
}

/**
 * Persists the iOS Picker OAuth refresh token in the iOS Keychain for a pinned Google account.
 */
export async function saveIosDriveRefreshToken(
  accountEmail: string,
  refreshToken: string,
): Promise<void> {
  const key = await getRefreshTokenKey(accountEmail);
  await SecureStore.setItemAsync(key, refreshToken, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
}

/**
 * Reads the stored iOS Picker OAuth refresh token for a pinned Google account.
 */
export async function getIosDriveRefreshToken(accountEmail: string): Promise<string | null> {
  const key = await getRefreshTokenKey(accountEmail);
  return SecureStore.getItemAsync(key);
}

/**
 * Deletes the stored iOS refresh token from Keychain and optionally revokes it with Google.
 */
export async function clearIosDriveRefreshToken(
  accountEmail: string,
  options?: { revoke?: boolean },
): Promise<void> {
  const key = await getRefreshTokenKey(accountEmail);
  const existingToken = await SecureStore.getItemAsync(key);
  await SecureStore.deleteItemAsync(key);

  if (options?.revoke && existingToken) {
    try {
      await fetch(IOS_GOOGLE_REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: existingToken }).toString(),
      });
    } catch {
      // Best-effort revocation; local Keychain token is already removed.
    }
  }
}

/**
 * Launches Google's ASWebAuthenticationSession Picker flow (trigger_onepick=true, drive.file only).
 */
export async function pickSharedFileOnIos(): Promise<PickedIosDriveFile> {
  const iosClientId = getIosGoogleClientId();
  const redirectUri = buildIosPickerRedirectUri(iosClientId);

  const verifierBytes = await Crypto.getRandomBytesAsync(32);
  const codeVerifier = bytesToBase64Url(verifierBytes);
  const challengeBase64 = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    codeVerifier,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  const codeChallenge = base64ToBase64Url(challengeBase64);
  const state = bytesToBase64Url(await Crypto.getRandomBytesAsync(24));

  const authUrl = buildIosPickerAuthUrl({
    iosClientId,
    redirectUri,
    codeChallenge,
    state,
  });

  const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
  if (result.type !== 'success' || !result.url) {
    throw new Error('Google Drive authorization was cancelled.');
  }

  const callback = parseIosPickerCallbackUrl(result.url, state);
  const tokenResult = await exchangeIosPickerAuthCode({
    iosClientId,
    redirectUri,
    code: callback.code,
    codeVerifier,
  });

  const pickedIds =
    callback.pickedFileIds.length > 0 ? callback.pickedFileIds : tokenResult.pickedFileIds;
  const fileId = assertSinglePickedFileId(pickedIds);
  const accountEmail = await fetchDriveAccountEmail(tokenResult.accessToken);
  const refreshToken = tokenResult.refreshToken ?? (await getIosDriveRefreshToken(accountEmail));

  if (!refreshToken) {
    throw new Error('Google did not return an offline Drive token. Try choosing the file again.');
  }

  return {
    fileId,
    accountEmail,
    accessToken: tokenResult.accessToken,
    refreshToken,
  };
}

/**
 * Refreshes an access token for an account joined via the iOS Picker, or returns null if absent.
 */
export async function refreshIosDriveAccessTokenForAccount(
  accountEmail: string,
): Promise<string | null> {
  const refreshToken = await getIosDriveRefreshToken(accountEmail);
  if (!refreshToken) {
    return null;
  }

  const iosClientId = getIosGoogleClientId();
  try {
    const refreshed = await refreshIosDriveAccessToken({
      iosClientId,
      refreshToken,
    });
    if (refreshed.refreshToken) {
      await saveIosDriveRefreshToken(accountEmail, refreshed.refreshToken);
    }
    return refreshed.accessToken;
  } catch (error) {
    if (error instanceof IosDriveAuthRevokedError) {
      await clearIosDriveRefreshToken(accountEmail).catch(() => {});
    }
    throw error;
  }
}
