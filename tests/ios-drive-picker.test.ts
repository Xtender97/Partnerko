/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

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
  IOS_DRIVE_FILE_SCOPE,
  IosDriveAuthRevokedError,
  parseIosPickerCallbackUrl,
  refreshIosDriveAccessToken,
} from '@/utils/ios-drive-picker';

test('deriveIosReversedClientIdScheme and buildIosPickerRedirectUri validate client IDs', () => {
  const clientId = '1234567890-abcdef123456.apps.googleusercontent.com';
  assert.equal(
    deriveIosReversedClientIdScheme(clientId),
    'com.googleusercontent.apps.1234567890-abcdef123456',
  );
  assert.equal(
    buildIosPickerRedirectUri(clientId),
    'com.googleusercontent.apps.1234567890-abcdef123456:/oauth2redirect/google',
  );

  assert.throws(() => deriveIosReversedClientIdScheme('not-a-google-client-id'), /valid Google OAuth/);
  assert.throws(() => deriveIosReversedClientIdScheme('.apps.googleusercontent.com'), /valid Google OAuth/);
});

test('bytesToBase64Url and base64ToBase64Url produce unpadded RFC 4648 base64url strings', () => {
  const sample = new Uint8Array([0xfb, 0xff, 0xbf, 0x00, 0x10]);
  const expected = Buffer.from(sample).toString('base64url');
  assert.equal(bytesToBase64Url(sample), expected);
  assert.equal(bytesToBase64Url(new Uint8Array([])), '');
  assert.equal(base64ToBase64Url('ab+cd/ef=='), 'ab-cd_ef');
});

test('buildIosPickerAuthUrl enforces drive.file scope, trigger_onepick, and PKCE S256', () => {
  const redirectUri = 'com.googleusercontent.apps.123-abc:/oauth2redirect/google';
  const rawUrl = buildIosPickerAuthUrl({
    iosClientId: '123-abc.apps.googleusercontent.com',
    redirectUri,
    codeChallenge: 'challenge-xyz',
    state: 'state-123',
  });

  const parsed = new URL(rawUrl);
  assert.equal(parsed.origin + parsed.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(parsed.searchParams.get('client_id'), '123-abc.apps.googleusercontent.com');
  assert.equal(parsed.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  assert.equal(parsed.searchParams.get('scope'), IOS_DRIVE_FILE_SCOPE);
  assert.equal(parsed.searchParams.get('trigger_onepick'), 'true');
  assert.equal(parsed.searchParams.get('prompt'), 'select_account consent');
  assert.equal(parsed.searchParams.get('include_granted_scopes'), 'false');
  assert.equal(parsed.searchParams.get('access_type'), 'offline');
  assert.equal(parsed.searchParams.get('code_challenge'), 'challenge-xyz');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('state'), 'state-123');
});

test('parseIosPickerCallbackUrl validates state, errors, code, and picked_file_ids', () => {
  const single = parseIosPickerCallbackUrl(
    'com.googleusercontent.apps.123-abc:/oauth2redirect/google?code=auth-code-1&state=s1&picked_file_ids=file_123&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file',
    's1',
  );
  assert.deepEqual(single, {
    code: 'auth-code-1',
    pickedFileIds: ['file_123'],
    scope: IOS_DRIVE_FILE_SCOPE,
  });

  const multi = parseIosPickerCallbackUrl(
    'com.googleusercontent.apps.123-abc:/oauth2redirect/google?code=auth-code-2&state=s2&picked_file_ids=f1,%20f2,f1',
    's2',
  );
  assert.deepEqual(multi.pickedFileIds, ['f1', 'f2']);

  assert.throws(
    () =>
      parseIosPickerCallbackUrl(
        'com.googleusercontent.apps.123-abc:/oauth2redirect/google?error=access_denied&state=s1',
        's1',
      ),
    /cancelled/,
  );

  assert.throws(
    () =>
      parseIosPickerCallbackUrl(
        'com.googleusercontent.apps.123-abc:/oauth2redirect/google?error=invalid_request&error_description=Bad+param&state=s1',
        's1',
      ),
    /Bad param/,
  );

  assert.throws(
    () =>
      parseIosPickerCallbackUrl(
        'com.googleusercontent.apps.123-abc:/oauth2redirect/google?code=auth-code-1&state=wrong',
        's1',
      ),
    /state did not match/,
  );

  assert.throws(
    () =>
      parseIosPickerCallbackUrl(
        'com.googleusercontent.apps.123-abc:/oauth2redirect/google?state=s1',
        's1',
      ),
    /authorization code/,
  );
});

test('assertSinglePickedFileId requires exactly one file ID', () => {
  assert.equal(assertSinglePickedFileId(['file_abc']), 'file_abc');
  assert.throws(() => assertSinglePickedFileId([]), /No file was selected/);
  assert.throws(() => assertSinglePickedFileId(['f1', 'f2']), /Select one Partnerko shared list/);
});

test('exchangeIosPickerAuthCode posts PKCE verifier without client_secret and validates scope', async () => {
  let capturedUrl = '';
  let capturedBody = '';
  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        access_token: 'ya29.access',
        refresh_token: '1//refresh',
        expires_in: 3600,
        scope: IOS_DRIVE_FILE_SCOPE,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const result = await exchangeIosPickerAuthCode({
    iosClientId: '123-abc.apps.googleusercontent.com',
    redirectUri: 'com.googleusercontent.apps.123-abc:/oauth2redirect/google',
    code: 'code-xyz',
    codeVerifier: 'verifier-xyz',
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, 'https://oauth2.googleapis.com/token');
  const sentParams = new URLSearchParams(capturedBody);
  assert.equal(sentParams.get('client_id'), '123-abc.apps.googleusercontent.com');
  assert.equal(sentParams.get('code'), 'code-xyz');
  assert.equal(sentParams.get('code_verifier'), 'verifier-xyz');
  assert.equal(sentParams.get('grant_type'), 'authorization_code');
  assert.equal(sentParams.get('client_secret'), null);

  assert.deepEqual(result, {
    accessToken: 'ya29.access',
    refreshToken: '1//refresh',
    expiresIn: 3600,
    scope: IOS_DRIVE_FILE_SCOPE,
    pickedFileIds: [],
  });

  // Fallback picked_file_ids in token response
  const withPickedIds = await exchangeIosPickerAuthCode({
    iosClientId: '123-abc.apps.googleusercontent.com',
    redirectUri: 'com.googleusercontent.apps.123-abc:/oauth2redirect/google',
    code: 'code-xyz',
    codeVerifier: 'verifier-xyz',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          access_token: 'ya29.access2',
          scope: IOS_DRIVE_FILE_SCOPE,
          picked_file_ids: 'file_from_token',
        }),
        { status: 200 },
      ),
  });
  assert.deepEqual(withPickedIds.pickedFileIds, ['file_from_token']);
  assert.equal(withPickedIds.refreshToken, null);

  // Rejects response missing drive.file scope
  await assert.rejects(
    () =>
      exchangeIosPickerAuthCode({
        iosClientId: '123-abc.apps.googleusercontent.com',
        redirectUri: 'com.googleusercontent.apps.123-abc:/oauth2redirect/google',
        code: 'code-xyz',
        codeVerifier: 'verifier-xyz',
        fetchImpl: async () =>
          new Response(JSON.stringify({ access_token: 'ya29.bad', scope: 'openid email' }), {
            status: 200,
          }),
      }),
    /access was not granted/,
  );

  // Surfaces HTTP error details
  await assert.rejects(
    () =>
      exchangeIosPickerAuthCode({
        iosClientId: '123-abc.apps.googleusercontent.com',
        redirectUri: 'com.googleusercontent.apps.123-abc:/oauth2redirect/google',
        code: 'bad-code',
        codeVerifier: 'verifier-xyz',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'invalid_grant', error_description: 'Malformed auth code.' }),
            { status: 400 },
          ),
      }),
    /Malformed auth code/,
  );
});

test('refreshIosDriveAccessToken handles rotation and throws IosDriveAuthRevokedError on invalid_grant', async () => {
  const refreshed = await refreshIosDriveAccessToken({
    iosClientId: '123-abc.apps.googleusercontent.com',
    refreshToken: '1//old-refresh',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          access_token: 'ya29.new-access',
          refresh_token: '1//rotated-refresh',
          expires_in: 3599,
        }),
        { status: 200 },
      ),
  });
  assert.deepEqual(refreshed, {
    accessToken: 'ya29.new-access',
    refreshToken: '1//rotated-refresh',
    expiresIn: 3599,
  });

  await assert.rejects(
    () =>
      refreshIosDriveAccessToken({
        iosClientId: '123-abc.apps.googleusercontent.com',
        refreshToken: '1//revoked',
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
      }),
    (error: unknown) => error instanceof IosDriveAuthRevokedError,
  );
});

test('fetchDriveAccountEmail parses Drive about.get response and rejects invalid payloads', async () => {
  const email = await fetchDriveAccountEmail('ya29.token', async () =>
    new Response(JSON.stringify({ user: { emailAddress: 'partner@gmail.com' } }), { status: 200 }),
  );
  assert.equal(email, 'partner@gmail.com');

  await assert.rejects(
    () =>
      fetchDriveAccountEmail('ya29.token', async () =>
        new Response(JSON.stringify({ user: {} }), { status: 200 }),
      ),
    /did not provide an account email/,
  );

  await assert.rejects(
    () => fetchDriveAccountEmail('ya29.token', async () => new Response('Forbidden', { status: 403 })),
    /HTTP 403/,
  );
});

test('buildIosRefreshTokenStorageKey outputs deterministic SecureStore-safe keys', () => {
  const key = buildIosRefreshTokenStorageKey('A1B2C3D4E5F60718293A4B5C6D7E8F90AABBCCDD');
  assert.equal(key, 'partnerko_ios_drive_rt_a1b2c3d4e5f60718293a4b5c6d7e8f90');
  assert.match(key, /^[A-Za-z0-9._-]+$/);
  assert.equal(key.length <= 64, true);
});
