# Partnerko — build plan

**Progress:** Phases 1–3 are implemented and verified on two Android devices (`v1.2.0`, SQLite `PRAGMA user_version = 5`, `drive.file` scope, `expo-updates` OTA configured). Checkboxes are marked only after work is implemented and verified.

## Agreed product decisions

- **Shared data:** Zero-backend shared Google Drive JSON (`schemaVersion: 1`, `drive.file` scope) backed by local SQLite (`partnerko.db`) for instant offline use and conflict-aware LWW sync.
- **Notifications & reminders:** Expo Push + FCM (device `ExponentPushToken`s exchanged via the shared Drive JSON) for partner activity; local exact-alarm notifications reconciled per phone on sync for task reminders.
- **Language & currency:** Bilingual Serbian (`sr`, default) and English (`en`), with RSD as default currency and localized dates/amounts.
- **Fiscal receipt QR import:** Uses Serbia's TaxCore verification (`suf.purs.gov.rs`) itemized JSON line items; no OCR or manual receipt-scan fallback.

## Phase 1 & 1.2 — Shared shopping lists, Drive sync & partner push

- [x] Bilingual (`sr`/`en`) mobile-first Expo Router app shell, warm theme, custom app & notification icons, SQLite persistence (`user_version = 5`), and `expo-updates` OTA updates.
- [x] Multiple shared shopping lists (with colors), add/buy/remove items, author attribution (`createdBy`), and newest-first date-sectioned bought items (7-day UI window, full history retained in SQLite/Drive).
- [x] Owner Drive creation/sharing, native Android Google Picker join (`modules/google-drive-picker`, `PICKER_OAUTH_TRIGGER`, account-pinned token refresh), and centralized conflict-aware Drive sync engine/coordinator/provider.
- [x] Expo Push + FCM partner activity notifications (Firebase/EAS credentials configured and verified across two Android devices).

## Phase 2 — Shared tasks & reminders

- [x] Shared task CRUD with notes, due dates, reminder times, delete confirmation, and recurring schedules (daily, weekly, monthly, and custom N-week/N-month intervals) with recurrence undo and sync-safe advancement.
- [x] Local notification scheduling/reconciliation on sync, overdue reminders, and Android exact-alarm + battery-optimization guided setup (`v1.2.0`, verified on two phones).

## Phase 3 — Spending, budgets & fiscal receipt QR

- [x] Spending tab (`Troškovi` / `Spending`), expenses with built-in bilingual + custom categories, independent monthly household & per-category budgets, and localized RSD formatting.
- [x] Live Serbian fiscal receipt QR scanner (`expo-camera`, `suf.purs.gov.rs` JSON verification confirmed with itemized rows), duplicate-invoice detection, single vs. split-by-category review import, and automatic expense/receipt categorization (with unit tests).
- [x] `v1.2.0` Android EAS build and two-phone sync verification for expenses, budgets, and scanned receipts.

### Phase 3.1 — NBS IPS bill QR scanner

- [x] Implement offline NBS IPS QR parser and formatter (`src/utils/ips-qr.ts`) supporting `K:PR`, `K:PT`, and `K:EK` codes, multiline `N:` payee names, RSD amounts (comma/dot/integer/missing), bank account formatting, prefilled notes, and month-scoped `IPS:YYYY-MM:<hash>` duplicate-check keys.
- [x] Extend `src/utils/expense-categorizer.ts` with `categorizeIpsBill` and expanded Serbian utility/telecom/tax/insurance rules (`bills` default for `K:PR`, `other` for `K:PT`/`K:EK`, overridden by household history).
- [x] Upgrade `ReceiptScannerModal` (`src/components/receipt-scanner-modal.tsx`) to detect NBS IPS QR codes offline alongside fiscal receipts, with a bilingual IPS review sheet (payee summary, editable amount/title/notes, Today/Yesterday/date picker, category chips + inline category creation, and same-month duplicate warning), plus clean IPS bill badges/cards in `src/app/spending.tsx` and `src/components/expense-editor-modal.tsx`.
- [x] Add automated unit tests (`tests/ips-qr.test.ts` and `tests/expense-categorizer.test.ts`) and verify with `npm test`, `npx expo lint`, and `npx tsc --noEmit`.
- [ ] Verify scanning real Serbian utility/telecom paper or screen IPS QR bills (EPS, Infostan, SBB, Yettel, etc.) and two-phone sync via OTA update (`eas update`).

## Phase 4 — Household daily flow & Home Info Vault

### Phase 4.1 — "I'm at the store!" ping & live push auto-sync

- [ ] Add a Shopping header action that opens a fast quick-sheet pre-selected with the active shopping list (when not default), store/list quick chips, an optional short note, one-tap **Send ping**, and a short cooldown guard.
- [ ] Deep-link tapping the store ping notification to the Shopping tab on that list with Add Item auto-focused, plus a ~15-minute dismissible top banner with a one-tap **"All good, nothing needed"** reply push back to the shopper.
- [ ] Trigger immediate sync when partner activity push notifications arrive in the foreground or on tap (`added`, `bought`, `store_ping`, `store_ping_reply`) so newly added items appear automatically without manual refresh.
- [ ] Verify store ping, deep-link auto-focus, reply-back ping, and live push-triggered sync on both Android devices.

### Phase 4.2 — Receipt QR → Shopping List auto-check

- [ ] Build a Serbian/English fuzzy product matcher (reusing `expense-categorizer.ts` Cyrillic/Latin folding and unit/weight stripping, plus bilingual `sr`↔`en` grocery synonyms and prefix/stem matching) to match scanned receipt line items against open shopping items across all shopping lists.
- [ ] Persist learned receipt-product (`gtin` / normalized receipt name) → shopping item overrides in SQLite and sync them backward-compatibly via Google Drive JSON (`schemaVersion: 1`), with unit tests for matching and override learning.
- [ ] Show a post-save follow-up sheet after importing a scanned receipt (when ≥1 match exists or on `groceries` receipts with open items): pre-checked high-confidence matches with receipt line and shopping list badges, plus an expandable **"Other open items"** section for manual ticks.
- [ ] Batch-mark confirmed items bought, sync once, and send one combined summary push notification to the partner (e.g., *"Bought 5 items at Maxi"*).
- [ ] Verify receipt QR import → shopping auto-check, override learning, and combined summary push across both phones.

### Phase 4.3 — Home Info Vault ("Kućni info") & navigation refresh

- [ ] Move Settings out of the bottom pill bar to a top-right gear icon on main tabs (opening `/settings` with a Back button), and make Home / `Kuća` (`src/app/home-info.tsx`) the 4th tab in the floating bar (`Shopping | Tasks | Spending | Home`).
- [ ] Extend SQLite (next schema version) and backward-compatible Drive LWW sync (`schemaVersion: 1`) with `home_info_entries` supporting categories (*Utilities*, *Home & Access*, *Contacts*, *Dates & Vehicle*, *Other*), pinned favorites, search, multiple typed fields (`text`, `copyable`, `phone`, `date`, optional `sensitive` mask toggle), and optional `linkedTaskId`.
- [ ] Build Home Info UI with category filters, search, pinned cards, one-tap Copy (`expo-clipboard` installed via `npx expo install`, with a safe runtime fallback until rebuilt), one-tap Call (`tel:`), per-field Mask/Reveal eye toggle (with a clear Drive-sync privacy note), and bilingual quick-start templates (*Wi-Fi*, *Interfon*, *EPS*, *Infostan*, *Upravnik*, *Majstor*, *Registracija auta*, *Veterinar*).
- [ ] Add a direct **"Remind us"** toggle on entries with a date field to create, link, and update a synced recurring task (`linkedTaskId`) via the existing Tasks & exact-alarm reminder engine.
- [ ] Run an EAS Android/iOS `1.4.0` build (`expo-clipboard` and `expo-secure-store` installed, SDK 58 packages aligned, and `app.json` bumped to `1.4.0`), then verify Home Info CRUD, templates, copy/call/mask actions, linked reminders, and two-phone sync.

## Gemini / Google Tasks voice import bridge

- [x] Implement opt-in Google Tasks voice import bridge (`src/utils/google-tasks-import.ts`, `src/services/google-tasks-engine.ts`, `src/services/google-tasks.ts`) using incremental `https://www.googleapis.com/auth/tasks` scope without widening `drive.file`.
- [x] Support bilingual prefix matching (English, Serbian Latin diacritics, Serbian Cyrillic, and trailing list phrasing) or importing all open tasks from "My Tasks", configurable target shopping list, multi-item splitting (commas, semicolons, newlines, `"and"` / `"i"` / `"и"`), idempotent import tracking, and marking imported tasks completed via `PATCH`.
- [x] Add Settings card (`src/components/google-tasks-card.tsx`), bilingual translations (`sr`/`en`), and `SyncProvider` auto-import on focus, app resume, and manual sync without blocking Drive sync.
- [x] Add unit tests (`tests/google-tasks-import.test.ts`) covering normalization, prefix extraction, multi-item splitting, deduplication, idempotent retries, list fallback, and API error handling.
- [x] Enable Google Tasks API in Google Cloud Console, publish OTA update (`eas update`), connect Google Tasks in Settings, and verify *"Hey Google, add Partnerko milk and eggs to my tasks"* end-to-end on device.

## Cleanup & backlog

- [ ] Research and implement the supported iOS Google Picker authorization path without widening beyond the `drive.file` scope. (Implemented in code and unit-tested using Google's OAuth `trigger_onepick` + PKCE + `ASWebAuthenticationSession` + Keychain flow; pending EAS iOS build and two-phone device verification.)
- [x] Remove unused Expo starter template files (`src/app/explore.tsx`, `src/components/web-badge.tsx`, `src/components/animated-icon*.tsx`).

## References

- [Expo SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/)
- [Expo SDK 58 Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications.md)
- [Google Picker for desktop and mobile apps](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker)
- [Android AuthorizationRequest](https://developers.google.com/android/reference/com/google/android/gms/auth/api/identity/AuthorizationRequest)
- [Google Drive API OAuth scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Serbian Tax Administration / TaxCore invoice verification documentation](https://tap.suf.purs.gov.rs/help/view/1342300506/Verify-Invoice/en-US)
