---
name: partnerko-drive-sync
description: >-
  Architecture, native Android Picker module, account pinning, and conflict-aware
  sync loop for Partnerko's Google Drive integration. Use when modifying Google
  Sign-In, Drive sync, file sharing/joining, or modules/google-drive-picker.
---

# Partnerko Google Drive Sync & Native Picker

Partnerko syncs without a backend by reading and writing a single shared JSON file (`Partnerko shared shopping list`, `schemaVersion: 1`, MIME `application/json`) in Google Drive, scoped strictly to `https://www.googleapis.com/auth/drive.file`.

## Key Files

- Sync service: `src/services/google-drive.ts`
- iOS Picker OAuth + Keychain: `src/services/ios-drive-picker.ts` and `src/utils/ios-drive-picker.ts`
- Local Android Expo Module v2: `modules/google-drive-picker/` (`PartnerkoDrivePickerModule.kt`, `play-services-auth:22.0.0`, autolinked in EAS builds)
- Local persistence: `src/storage/database.ts` (`app_settings.drive_connection` stores `{ fileId, accountEmail, webViewLink }`)

## Create, Share, and Join Flows

- **Create:** Multipart upload creating `Partnerko shared shopping list` with `{ app: 'Partnerko', schemaVersion: 1, items: [] }`.
- **Share:** Invites partner email as `writer` (`sendNotificationEmail=true`), or upgrades an existing permission to `writer`.
- **Join (Android):**
  1. Account selection happens first via `GoogleOneTapSignIn.presentExplicitSignIn()`.
  2. Native `PartnerkoDrivePickerModule.pickSharedFile(accountEmail)` launches Google's Android `AuthorizationRequest` with `PICKER_OAUTH_TRIGGER = "true"`, `Prompt.CONSENT`, and `setOptOutIncludingGrantedScopes(true)` — no hosted web page, Picker API key, web origin, or redirect URI needed.
  3. **Critical pinning rule:** Pin Picker auth and all future sync token requests to `Account(email, "com.google")`. Never combine `SELECT_ACCOUNT` with `setAccount` (`SELECT_ACCOUNT` overrides the pinned account).
  4. Validates file name, MIME type, and `capabilities.canEdit === true`.
- **Join (iOS):**
  1. `pickSharedFileOnIos()` launches Google's mobile OAuth Picker flow (`trigger_onepick=true`, `prompt=select_account consent`, `include_granted_scopes=false`, `access_type=offline`, PKCE `S256`, reversed `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` redirect URI) in `ASWebAuthenticationSession` via `expo-web-browser`.
  2. Exchanges the code via `https://oauth2.googleapis.com/token` (no client secret), resolves `accountEmail` via `GET /drive/v3/about?fields=user(emailAddress)`, validates the selected file, and stores the refresh token pinned by hashed email in iOS Keychain (`expo-secure-store`).
  3. Sync and token refresh on iOS check Keychain first (`getIosDriveRefreshToken(connection.accountEmail)`) and fall back to `GoogleOneTapSignIn` for owner-created lists.

## Native Module API (`modules/google-drive-picker/`)

Exposes `pickSharedFile(accountEmail)`, `getAccessToken(accountEmail)`, and `clearAccessToken(accessToken)` using Android Play Services `Identity.getAuthorizationClient`, mutex-serialized with `OnActivityResult` handling.

## Conflict-Aware Sync Loop (`syncShoppingList`)

Runs on screen focus, after local edits, and on manual **Sync now** (coalesced in `src/app/index.tsx` via `syncInProgress` / `syncRequested` refs), up to 5 attempts:

1. Reads remote JSON and merges with local SQLite snapshot by `id` using last-write-wins on `updatedAt` (tie-break: `deletedAt` tombstone wins, then deterministic JSON comparison).
2. If merged differs from remote, writes via `PATCH` and **re-reads to verify** no concurrent write overwrote it (retries if mismatch).
3. Applies confirmed items in a SQLite transaction (`applySyncedShoppingItems`), skipping any row edited locally while sync was in flight.
4. Handles `401` with automatic token invalidation + refresh.
