import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getConfiguredGoogleSignin } from '@/services/google-drive';
import {
  GoogleTasksAuthError,
  runGoogleTasksImport,
  verifyGoogleTasksAccess,
  type GoogleTasksAccess,
  type GoogleTasksImportResult,
} from '@/services/google-tasks-engine';
import { GOOGLE_TASKS_SCOPE } from '@/utils/google-tasks-import';

export {
  GoogleTasksApiError,
  GoogleTasksAuthError,
  type GoogleTasksImportResult,
  type GoogleTasksNotifyEvent,
} from '@/services/google-tasks-engine';

let cachedTasksAccessToken: { accountEmail: string; token: string } | null = null;
let inFlightImport: Promise<GoogleTasksImportResult | null> | null = null;

function getCachedTasksToken(accountEmail: string): string | null {
  if (
    cachedTasksAccessToken &&
    cachedTasksAccessToken.accountEmail.toLowerCase() === accountEmail.toLowerCase()
  ) {
    return cachedTasksAccessToken.token;
  }
  return null;
}

function setCachedTasksToken(accountEmail: string, token: string): void {
  cachedTasksAccessToken = { accountEmail, token };
}

/**
 * Clears the in-memory cached Google Tasks access token.
 */
export function resetGoogleTasksTokenCache(): void {
  cachedTasksAccessToken = null;
}

/**
 * Incrementally requests the Google Tasks OAuth scope without altering Drive scopes,
 * and verifies that Google Tasks API is reachable for the signed-in account.
 */
export async function connectGoogleTasks(): Promise<{ accountEmail: string }> {
  const googleSignin = await getConfiguredGoogleSignin();
  await googleSignin.checkPlayServices();

  let currentUser = googleSignin.getCurrentUser();
  if (!currentUser) {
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
    currentUser = response.data;
  }

  const accountEmail = currentUser.user.email?.trim();
  if (!accountEmail) {
    throw new Error('Google did not provide an account email.');
  }

  const authorization = await googleSignin.requestScopes([GOOGLE_TASKS_SCOPE]);
  let accessToken = authorization.accessToken ?? null;
  if (!accessToken) {
    const tokens = await googleSignin.getTokens();
    accessToken = tokens.accessToken;
  }
  if (!accessToken) {
    throw new Error('Google Tasks access was not granted.');
  }

  const access: GoogleTasksAccess = {
    accountEmail,
    accessToken,
    refreshAccessToken: async (staleAccessToken) => {
      resetGoogleTasksTokenCache();
      await googleSignin.clearCachedAccessToken(staleAccessToken);
      const tokens = await googleSignin.getTokens();
      setCachedTasksToken(accountEmail, tokens.accessToken);
      return tokens.accessToken;
    },
  };

  await verifyGoogleTasksAccess(access);
  setCachedTasksToken(accountEmail, access.accessToken);

  return { accountEmail };
}

async function getGoogleTasksAccess(expectedEmail: string): Promise<GoogleTasksAccess> {
  const googleSignin = await getConfiguredGoogleSignin();
  let user = googleSignin.getCurrentUser();

  // Only attempt silent signIn() restore on iOS; Android's signIn() shows an interactive sheet.
  if (!user && Platform.OS === 'ios') {
    const restored = await googleSignin.signIn().catch(() => null);
    if (restored?.type === 'success' && restored.data) {
      user = restored.data;
    }
  }

  const userEmail = user?.user.email?.trim();
  if (!user || !userEmail) {
    throw new GoogleTasksAuthError(
      'Google Tasks sign-in expired. Reconnect Google Tasks in Settings.',
    );
  }

  if (userEmail.toLowerCase() !== expectedEmail.trim().toLowerCase()) {
    throw new GoogleTasksAuthError(
      `Sign in to ${expectedEmail} in Settings to continue importing from Google Tasks.`,
    );
  }

  if (!user.scopes.includes(GOOGLE_TASKS_SCOPE)) {
    throw new GoogleTasksAuthError(
      'Google Tasks permission is missing. Reconnect Google Tasks in Settings.',
    );
  }

  const cachedToken = getCachedTasksToken(userEmail);
  const accessToken = cachedToken ?? (await googleSignin.getTokens()).accessToken;
  if (!cachedToken) {
    setCachedTasksToken(userEmail, accessToken);
  }

  return {
    accountEmail: userEmail,
    accessToken,
    refreshAccessToken: async (staleAccessToken) => {
      resetGoogleTasksTokenCache();
      await googleSignin.clearCachedAccessToken(staleAccessToken);
      const refreshed = await googleSignin.getTokens();
      setCachedTasksToken(userEmail, refreshed.accessToken);
      return refreshed.accessToken;
    },
  };
}

/**
 * Serialized entry point to import matching open Google Tasks into Partnerko's shopping list.
 */
export async function importGoogleTasksIntoShoppingList(
  db: SQLiteDatabase,
  options?: { defaultListName?: string },
): Promise<GoogleTasksImportResult | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  if (inFlightImport) {
    return inFlightImport;
  }

  const run = runGoogleTasksImport(db, {
    defaultListName: options?.defaultListName,
    getAccess: getGoogleTasksAccess,
  });
  inFlightImport = run;

  try {
    return await run;
  } finally {
    if (inFlightImport === run) {
      inFlightImport = null;
    }
  }
}
