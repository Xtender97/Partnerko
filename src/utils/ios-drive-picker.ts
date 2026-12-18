export const IOS_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const IOS_GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const IOS_GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const IOS_GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const IOS_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)';

const GOOGLE_IOS_CLIENT_SUFFIX = '.apps.googleusercontent.com';
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export class IosDriveAuthRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IosDriveAuthRevokedError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Derives the reversed-client-ID URL scheme required by Google OAuth on iOS.
 */
export function deriveIosReversedClientIdScheme(iosClientId: string): string {
  const trimmed = iosClientId.trim();
  if (!trimmed.endsWith(GOOGLE_IOS_CLIENT_SUFFIX)) {
    throw new Error('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is not a valid Google OAuth client ID.');
  }

  const prefix = trimmed.slice(0, -GOOGLE_IOS_CLIENT_SUFFIX.length).trim();
  if (!prefix || /\s/.test(prefix)) {
    throw new Error('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is not a valid Google OAuth client ID.');
  }

  return `com.googleusercontent.apps.${prefix}`;
}

/**
 * Builds the custom-scheme redirect URI registered in Info.plist for iOS Google OAuth.
 */
export function buildIosPickerRedirectUri(iosClientId: string): string {
  return `${deriveIosReversedClientIdScheme(iosClientId)}:/oauth2redirect/google`;
}

/**
 * Encodes raw bytes as unpadded RFC 4648 base64url without relying on Node Buffer or btoa.
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;

    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(triplet >>> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(triplet >>> 12) & 0x3f];
    if (hasB1) {
      out += BASE64URL_ALPHABET[(triplet >>> 6) & 0x3f];
    }
    if (hasB2) {
      out += BASE64URL_ALPHABET[triplet & 0x3f];
    }
  }
  return out;
}

/**
 * Converts standard base64 output (e.g. from expo-crypto) into unpadded base64url.
 */
export function base64ToBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Builds Google's OAuth 2.0 authorization URL with trigger_onepick=true and strict drive.file scope.
 */
export function buildIosPickerAuthUrl(params: {
  iosClientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
}): string {
  const search = new URLSearchParams({
    client_id: params.iosClientId.trim(),
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: IOS_DRIVE_FILE_SCOPE,
    prompt: 'select_account consent',
    trigger_onepick: 'true',
    include_granted_scopes: 'false',
    access_type: 'offline',
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
    state: params.state,
  });

  return `${IOS_GOOGLE_AUTH_ENDPOINT}?${search.toString()}`;
}

/**
 * Normalizes comma-separated or array-valued picked_file_ids while preserving selection order.
 */
export function parsePickedFileIds(raw: unknown): string[] {
  const parts: string[] = [];
  if (typeof raw === 'string') {
    parts.push(...raw.split(','));
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        parts.push(...item.split(','));
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/**
 * Ensures the user picked exactly one file in Google Picker, matching Android validation copy.
 */
export function assertSinglePickedFileId(pickedFileIds: string[]): string {
  if (pickedFileIds.length === 0) {
    throw new Error('No file was selected in Google Drive.');
  }
  if (pickedFileIds.length > 1) {
    throw new Error('Select one Partnerko shared list at a time.');
  }
  return pickedFileIds[0]!;
}

/**
 * Parses and validates the OAuth redirect callback URL returned to ASWebAuthenticationSession.
 */
export function parseIosPickerCallbackUrl(
  callbackUrl: string,
  expectedState: string,
): { code: string; pickedFileIds: string[]; scope: string | null } {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    throw new Error('Google Drive returned an invalid authorization response.');
  }

  const error = parsed.searchParams.get('error');
  if (error) {
    if (error === 'access_denied') {
      throw new Error('Google Drive authorization was cancelled.');
    }
    const description = parsed.searchParams.get('error_description')?.trim();
    throw new Error(
      description
        ? `Google Drive authorization failed (${error}): ${description}`
        : `Google Drive authorization failed (${error}).`,
    );
  }

  const state = parsed.searchParams.get('state');
  if (!state || state !== expectedState) {
    throw new Error('Google Drive authorization state did not match. Try again.');
  }

  const code = parsed.searchParams.get('code')?.trim() ?? '';
  if (!code) {
    throw new Error('Google Drive did not return an authorization code.');
  }

  const scope = parsed.searchParams.get('scope')?.trim() || null;
  const pickedFileIds = parsePickedFileIds(parsed.searchParams.getAll('picked_file_ids'));

  return { code, pickedFileIds, scope };
}

async function readJsonPayload(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const data: unknown = await response.json();
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

function formatTokenEndpointError(
  status: number,
  payload: Record<string, unknown> | null,
  fallbackMessage: string,
): string {
  const errorCode = typeof payload?.error === 'string' ? payload.error.trim() : '';
  const errorDescription =
    typeof payload?.error_description === 'string' ? payload.error_description.trim() : '';

  if (errorDescription && errorCode) {
    return `${fallbackMessage} (${errorCode}: ${errorDescription})`;
  }
  if (errorDescription) {
    return `${fallbackMessage} (${errorDescription})`;
  }
  if (errorCode) {
    return `${fallbackMessage} (${errorCode})`;
  }
  return `${fallbackMessage} (HTTP ${status}).`;
}

/**
 * Exchanges the PKCE authorization code from Google's mobile Picker flow for Drive tokens.
 */
export async function exchangeIosPickerAuthCode(params: {
  iosClientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  scope: string | null;
  pickedFileIds: string[];
}> {
  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    client_id: params.iosClientId.trim(),
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });

  const response = await fetchFn(IOS_GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const payload = await readJsonPayload(response);
  if (!response.ok || !payload) {
    throw new Error(
      formatTokenEndpointError(response.status, payload, 'Could not exchange Google Drive token.'),
    );
  }

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
  if (!accessToken) {
    throw new Error('Google Drive did not return an access token.');
  }

  const scope = typeof payload.scope === 'string' ? payload.scope.trim() : null;
  if (scope !== null) {
    const grantedScopes = scope.split(/\s+/).filter(Boolean);
    if (!grantedScopes.includes(IOS_DRIVE_FILE_SCOPE)) {
      throw new Error('Google Drive access was not granted.');
    }
  }

  const refreshToken =
    typeof payload.refresh_token === 'string' && payload.refresh_token.trim()
      ? payload.refresh_token.trim()
      : null;
  const expiresIn =
    typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in)
      ? payload.expires_in
      : null;
  const pickedFileIds = parsePickedFileIds(payload.picked_file_ids);

  return {
    accessToken,
    refreshToken,
    expiresIn,
    scope,
    pickedFileIds,
  };
}

/**
 * Refreshes an iOS Drive access token using a stored PKCE refresh token (no client secret).
 */
export async function refreshIosDriveAccessToken(params: {
  iosClientId: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
}> {
  const fetchFn = params.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    client_id: params.iosClientId.trim(),
    refresh_token: params.refreshToken,
    grant_type: 'refresh_token',
  });

  const response = await fetchFn(IOS_GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const payload = await readJsonPayload(response);
  if (!response.ok || !payload) {
    const errorCode = typeof payload?.error === 'string' ? payload.error.trim() : '';
    if ((response.status === 400 || response.status === 401) && errorCode === 'invalid_grant') {
      throw new IosDriveAuthRevokedError(
        'Google Drive authorization expired. Reconnect Drive from Settings to resume syncing.',
      );
    }

    throw new Error(
      formatTokenEndpointError(response.status, payload, 'Could not refresh Google Drive token.'),
    );
  }

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
  if (!accessToken) {
    throw new Error('Google Drive did not return a refreshed access token.');
  }

  const rotatedRefreshToken =
    typeof payload.refresh_token === 'string' && payload.refresh_token.trim()
      ? payload.refresh_token.trim()
      : null;
  const expiresIn =
    typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in)
      ? payload.expires_in
      : null;

  return {
    accessToken,
    refreshToken: rotatedRefreshToken,
    expiresIn,
  };
}

/**
 * Fetches the authorized Google account email using Drive about.get (allowed under drive.file).
 */
export async function fetchDriveAccountEmail(
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const fetchFn = fetchImpl ?? fetch;
  const response = await fetchFn(IOS_DRIVE_ABOUT_ENDPOINT, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const payload = await readJsonPayload(response);
  if (!response.ok || !payload) {
    throw new Error(`Could not verify the selected Google account (HTTP ${response.status}).`);
  }

  const user = isRecord(payload.user) ? payload.user : null;
  const email = typeof user?.emailAddress === 'string' ? user.emailAddress.trim() : '';
  if (!email || !email.includes('@')) {
    throw new Error('Google did not provide an account email.');
  }

  return email;
}

/**
 * Builds an expo-secure-store compliant Keychain key from a hashed account email.
 */
export function buildIosRefreshTokenStorageKey(accountEmailHash: string): string {
  const clean = accountEmailHash.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) {
    throw new Error('Account hash is required for iOS token storage.');
  }
  return `partnerko_ios_drive_rt_${clean.slice(0, 32)}`;
}
