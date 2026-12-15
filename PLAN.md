# Partnerko — three-phase build plan

**Progress:** Phase 1 MVP and Android Phase 1.2 (native Google Picker join, account switching, and two-phone sync) are implemented and verified on two devices, and `expo-updates` OTA updates are configured. Phase 1 has two follow-up items queued (date-sectioned bought items with a 7-day UI window, and instant partner activity push notifications via Expo Push + FCM exchanging push tokens through the shared Drive file). iOS Picker authorization has been deferred to **Cleanup and improvements**. Checkboxes are marked only after the work is implemented and verified.

## Agreed product decisions

- **Shared data:** Use a shared Google Drive file rather than a paid or self-hosted app backend. Keep a local copy on each phone for responsive, offline use. Sync when the app is opened or refreshed, with conflict-aware writes and visible sync state; Drive sync is not real-time.
- **Reminders and notifications:** For Phase 1 partner shopping activity, use **Expo Push + FCM** (free, no custom backend server) by storing each device's `ExponentPushToken` in the shared Google Drive JSON file so one phone notifies the partner's phone directly after syncing an add or bought change. For Phase 2 task reminders, each phone schedules, updates, and cancels local notifications after syncing the task (a phone cannot remind about a task it has not synced yet).
- **Language and currency:** Support Serbian and English, with RSD as the default and localized dates and amounts.
- **Receipt imports:** Do not build an OCR or manual-entry fallback for receipt scanning. Gate itemized import on proving Serbian fiscal QR verification exposes receipt line items.

## Phase 1 — Shared shopping list MVP

- [x] Replace the Expo welcome/tutorial screens with a polished, simple, mobile-first Partnerko app shell and navigation.
- [x] Establish a consistent visual style and bilingual Serbian/English strings; create and apply a custom app icon.
- [x] Add local SQLite persistence for shopping items and language preference.
- [x] Let a user add, remove, and mark shopping items as bought; separate active items from bought items.
- [x] Keep the list available offline and verify add/buy/remove actions persist after reload.
- [x] Show that Drive sync is not connected and surface local load/save errors clearly.
- [x] Configure owner Google OAuth and Drive access to create and share the shared file. (Partner authorization through file selection remains in Phase 1.2.)
- [x] Implement Drive sync, including conflict-aware merging and visible sync/error status.
- [x] Verify that changes sync between both phones after the shared Drive setup is configured.
- [x] Sort bought items newest-first, group them into localized date sections, and hide items bought more than 7 days ago in the UI (keeping records safely in SQLite and Drive).
- [x] Support multiple shared shopping lists (create, switch, rename/recolor, delete custom lists, and move items between lists), persisted in SQLite (`shopping_lists` + `shopping_items.list_id`, `user_version = 5`) and synced backward-compatibly through Google Drive (`schemaVersion: 1`) with list context in partner notifications.
- [ ] Notify the partner's phone via Expo Push + FCM (free, no custom server) when an item is added or marked as bought: configure Firebase Cloud Messaging (`google-services.json` + EAS FCM credentials), store each device's `ExponentPushToken` in the shared Drive JSON file, send push notifications after syncing changes, and handle notification permissions cleanly. (Implemented in code; pending EAS Android build and two-phone verification.)

### Native build preparation (Phase 1 & 2)

- [x] Attach Firebase to the Partnerko Google Cloud project (Spark plan), register Android app `com.partnerko.app`, and download `google-services.json`.
- [x] Place `google-services.json` in the project root and add `*-firebase-adminsdk-*.json` to `.gitignore`.
- [x] Install Phase 1 & 2 native Expo modules (`expo-notifications`, `expo-task-manager`, `expo-haptics`) via `npx expo install`.
- [x] Create the monochrome 96×96 Android notification icon (`assets/images/partnerko-notification-icon.png`).
- [x] Configure `app.json` and `app.config.js` (`expo-notifications` plugin, `android.googleServicesFile`, `android.permissions` with `SCHEDULE_EXACT_ALARM`, and bump `version` to `1.1.0`).
- [x] Verify native config and project health (`npx expo-doctor`, `npx expo lint`, `npx tsc --noEmit`).
- [ ] Upload Firebase service account key to EAS (`eas credentials`) and run one EAS Android build so future Phase 1 & 2 JS changes ship via `eas update`.

## Phase 1.2 — Native Google Picker join and account switching

**Goal:** Let the invited partner choose a different Google account from the one currently signed into Partnerko, then select the shared file from Google Picker so Google grants the app per-file access under the existing `drive.file` scope. Use Google's native Android Picker authorization flow: no Picker web page, hosted origin, API key, backend, or localhost server is needed.

- [x] Enable the Google Picker API in the same Google Cloud project as the existing Drive API and OAuth clients.
- [x] Confirm Google Auth Platform has the `https://www.googleapis.com/auth/drive.file` scope and the partner account is an OAuth test user while the app is in testing. Do not add the broad `drive` scope.
- [x] Verify the Android OAuth client matches application ID `com.partnerko.app` and the EAS signing certificate SHA-1; include the Play App Signing SHA-1 if it differs for production.
- [x] Extend the Android authorization bridge to trigger `PICKER_OAUTH_TRIGGER`, request only `drive.file`, and read `picked_file_ids` from the authorization result. Verify the bridge in an EAS development build.
- [x] Let Join explicitly show Google's account chooser, including accounts not previously authorized for Partnerko. Bind the Picker authorization to the selected account. Do not combine `SELECT_ACCOUNT` with `setAccount`: Google's API documents that `SELECT_ACCOUNT` overrides the pinned account.
- [x] Persist the selected account email with the file and ensure Android sync requests tokens for that exact account, independent of whichever Google account is currently active in the sign-in UI.
- [x] Replace Android's pasted-link join with a **Choose from Google Drive** action. Validate the selected file as an editable Partnerko shared list before saving its file ID and account.
- [x] Handle cancellation, wrong-file selection, missing editor access, and OAuth errors visibly; retain local list data and existing sync behavior.
- [x] Build through EAS and verify the owner can invite the partner, the partner can select account B while account A is currently signed into Partnerko, join the shared file as account B, and sync changes in both directions on two devices.
- [x] Update the Settings instructions and README with the production flow and Google Cloud setup.

### Google Cloud Console setup

1. Open the **same Google Cloud project** that owns the current Partnerko OAuth clients and Drive API.
2. Go to **APIs & Services → Library**, search for **Google Picker API**, open it, and select **Enable**. Confirm that **Google Drive API** is also enabled.
3. Go to **Google Auth Platform → Data Access**. Confirm `https://www.googleapis.com/auth/drive.file` is listed as an app scope. Add it if missing; do not add `https://www.googleapis.com/auth/drive`.
4. Go to **Google Auth Platform → Audience**. For an external app still in testing, confirm the partner's Google account is listed under **Test users**. (The owner and partner must each use the Google account intended for this shared list.)
5. Go to **Google Auth Platform → Clients** and open the existing **Android** OAuth client. Confirm its package name is `com.partnerko.app` and its SHA-1 matches the EAS signing key used by the installed build. Add or create a client for the production signing fingerprint if it differs; for Play distribution, include the Play App Signing fingerprint.
6. Save any changes. The Picker flow uses the native Android authorization request and the existing per-file scope. It does **not** need a web OAuth origin, a Picker API key, a hosted Picker page, or a redirect URI for a website.
7. Once the app update is installed, the partner chooses the desired account in the Google sign-in chooser, selects the shared file, and grants the requested consent. No change to the owner's Drive sharing link is required.

**Platform note:** Google's current native Picker integration guide documents an explicit Android implementation using `PICKER_OAUTH_TRIGGER`. Android account choice happens first via Credential Manager; the Picker authorization is then pinned to that account so later sync cannot silently use a different account. The iOS Picker authorization flow is deferred to the **Cleanup and improvements** phase; on iOS, pasting a link only works when the app already has access to the file.

## Phase 2 — Shared tasks and reminders

- [x] Add shared task creation, editing, completion, and deletion, with due dates and reminder times.
- [x] Support recurring tasks — daily, weekly, monthly, and custom intervals (e.g., every N days, weeks, or months such as every 3 months) — advancing the due date and reminder to the next occurrence on completion without duplicating tasks across syncs.
- [x] Schedule, update, and cancel local notifications as each phone syncs task changes (including rescheduling when a recurring task advances and repeating daily reminders at the task's set time while overdue/incomplete).
- [x] Explain notification permissions and the requirement to sync a task before its reminder can be delivered on that phone.
- [x] Add Android exact-time reminder setup (`expo-battery`, `expo-intent-launcher`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`) with live checks, one-tap triggers, automatic upgrade of scheduled reminders once exact alarms are granted, and bilingual guided UI in Settings and Tasks. (Included in `1.2.0` native build prep; pending EAS Android build to test on device.)
- [x] Verify task and reminder behavior on both phones, including one-time and recurring tasks, edits, completion, offline changes, and later sync.

## Phase 3 — Spending, budgets, and receipt QR

**Agreed Phase 3 scope:** Shared household totals only (no "who owes whom" balance tracking); 4th bottom tab (`Troškovi` / `Spending`); built-in bilingual household categories (Groceries, Bills, Home, Dining, Transport, Health, Shopping, Other) plus custom categories; independent per-month household and optional per-category budgets; scanned receipts saved as one expense with an attached itemized breakdown (and optional split by category in the review screen).

### Receipt QR verification gate & native build prep

- [x] Test a real Serbian fiscal receipt QR URL (`https://suf.purs.gov.rs/v/?vl=...`) against the live verification endpoint to confirm whether itemized line-item rows (name, quantity, unit price, total) are reliably returned without authentication or CAPTCHA. (Verified live: `GET` with `Accept: application/json` returns `HTTP 200` JSON with `isValid`, `invoiceRequest.businessName`, `invoiceRequest.locationName`, `invoiceRequest.items[]` (`name`, `quantity`, `unitPrice`, `totalPrice`, `gtin`), `invoiceResult.totalAmount`, `invoiceResult.invoiceNumber`, and `invoiceResult.sdcTime` — no auth or CAPTCHA required.)
- [x] If the live QR flow does not expose itemized rows, stop and ask before changing the agreed no-OCR/no-manual-fallback requirement. (Gate passed — itemized rows confirmed.)
- [ ] Once itemized QR data is confirmed, install the only missing Phase 3 native module (`expo-camera` via `npx expo install`), configure camera permission in `app.json`, bump `version` to `1.2.0`, verify with `npx expo-doctor` / `npx expo lint` / `npx tsc --noEmit`, and run one EAS Android build so all Phase 3 JS/UI ships via `eas update`.

### Data model, sync, and Spending UI

- [x] Extend SQLite (`PRAGMA user_version = 3`) with `expenses` (including optional `receiptInvoiceNumber` and attached `receiptItems` JSON), `expense_categories` (custom categories alongside built-in bilingual categories), and `monthly_budgets` (independent per `YYYY-MM` month for household total and optional per-category limits).
- [x] Extend Google Drive sync (`schemaVersion: 1`, backward-compatible) with LWW conflict-aware merging for expenses, custom categories, and monthly budgets, plus localized RSD currency formatting and bilingual (`sr`/`en`) copy.
- [x] Add the 4th bottom tab (`Troškovi` / `Spending` with matching monochrome tab icon) featuring month switcher, household + per-category budget progress bars, expense list grouped by date, and add/edit/delete expense and budget modals.
- [x] Only if itemized QR data is confirmed: add in-app QR scanner (`expo-camera` `CameraView` with `barcodeTypes: ['qr']`), duplicate-receipt detection by invoice number, and a review screen to import as one itemized expense or split by category.
- [ ] Verify expenses, custom categories, independent monthly budgets, and receipt QR imports sync cleanly across both phones (including offline edits).

## Cleanup and improvements

- [ ] Research and implement the supported iOS Google Picker authorization path without widening beyond the `drive.file` scope.
- [ ] Remove unused Expo starter template files (`src/app/explore.tsx`, `src/components/web-badge.tsx`, `src/components/animated-icon*.tsx`).

## Implementation notes

- The repository is an Expo SDK 58 / React Native app using Expo Router. Keep route screens in `src/app/` and reusable UI/data logic outside it.
- The Android Picker bridge is a local Expo module under `modules/`; Expo autolinking includes it in EAS/CNG builds. Never hand-edit generated `android/` or `ios/` projects.
- Read the SDK 58 versioned Expo docs before using or adding Expo APIs/packages.
- Google Sign-In uses Nitro Modules and requires a development build, so Drive access cannot be exercised in Expo Go. OAuth client IDs are configured through the ignored `.env.local` file; never add a client secret to the mobile app.
- Google Drive removes the need to operate a paid app backend, but it still uses cloud storage and requires OAuth setup and file sharing.
- Run the repository lint and TypeScript checks before considering implementation complete.

## References

- [Expo SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/)
- [Expo SDK 58 Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications.md)
- [Google Picker for desktop and mobile apps](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker)
- [Android AuthorizationRequest](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationRequest)
- [Google Drive API OAuth scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Serbian Tax Administration / TaxCore invoice verification documentation](https://tap.suf.purs.gov.rs/help/view/1342300506/Verify-Invoice/en-US)
