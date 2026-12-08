---
name: partnerko-architecture
description: >-
  Current implementation map (app shell, theme, SQLite schema, UI screens,
  translations) and future roadmap (Phases 1-3) for Partnerko. Use when
  navigating the codebase, planning features, or checking what is already built.
---

# Partnerko Architecture & Roadmap

## Stack & Identifiers

- **Stack:** Expo SDK 58 (`~58.1.1`), React Native `0.88.1`, React `19.3.0`, TypeScript `6`, Expo Router (`typedRoutes` + `reactCompiler`), Expo SQLite (`partnerko.db`, WAL mode, `user_version = 1`), `react-native-nitro-google-signin`, local Android module `modules/google-drive-picker`.
- **Identifiers:** Bundle ID / Android package `com.partnerko.app`, URL scheme `partnerko`, EAS project ID `050a36a5-4256-4c34-adc8-55915ccffa8d`, Node `22.13+` (`.nvmrc` = `22`).
- **Builds:** Cloud builds via EAS (`development` APK, `preview` APK, `production` AAB in `eas.json`).

## Current Implementation

### App Shell, Theme & Localization
- **Navigation (`src/app/_layout.tsx`):** Wraps `ThemeProvider`, `SQLiteProvider` (`partnerko.db`), `AppPreferencesProvider` (`src/providers/app-preferences-provider.tsx`), and `NativeTabs` (`src/components/app-tabs.tsx`) with 2 tabs: **List** (`src/app/index.tsx`) and **Settings** (`src/app/settings.tsx`).
- **Theme (`src/constants/theme.ts`):** Warm sage/cream palette (`#F5F2E9` light / `#18211B` dark, primary `#42674F` / `#A8C6A8`, accent `#B86E52` / `#E5A084`) with custom Partnerko icon/splash assets.
- **Translations (`src/constants/translations.ts`):** Holds all `sr` (default) and `en` UI strings; language preference persists in SQLite (`app_settings.language`).
- **OTA Updates (`src/components/app-updates-card.tsx`):** `expo-updates` controls in Settings for checking and applying over-the-air updates in `preview` and `production` builds.
- **Cleanup note:** Unused starter template files (`src/app/explore.tsx`, `web-badge.tsx`, `animated-icon*.tsx`) still exist in the repo.

### Local Database (`src/storage/database.ts`)
- `shopping_items`: `id` (UUID via `expo-crypto`), `name`, `created_at`, `updated_at`, `bought_at`, `deleted_at` (soft-delete tombstone), `sync_state` (`'pending'` | `'synced'`).
- `app_settings`: key-value store for `language` and `drive_connection` (`{ fileId, accountEmail, webViewLink }`).

### Shopping List (`src/app/index.tsx`)
- Add items (max 100 chars), toggle bought/unbought, remove (soft-delete tombstone). Separates **To buy** and **Bought** sections.
- Sync status card (`checking`, `disconnected`, `syncing`, `synced`, `error`) with **Connect Drive** / **Sync now** button and visible error details.

## Future Roadmap (see `PLAN.md`)

- **Phase 1 & 1.2 — Verified Core & Remaining Items:**
  - Phase 1 MVP and Android Phase 1.2 (Owner create & share → Partner selects Account B via native Picker → bidirectional two-phone sync, error handling, and `expo-updates` OTA updates) are verified.
  - **New Phase 1 items:** Sort bought items newest-first in localized date sections and hide items bought >7 days ago in the UI (keeping records in SQLite/Drive); send instant partner activity push notifications via Expo Push + FCM (`expo-notifications` + `google-services.json`, exchanging `ExponentPushToken`s through the shared Drive JSON file, no custom backend) when an item is added or marked bought.
- **Phase 2 — Shared Tasks & Reminders:**
  - Shared task CRUD (create, edit, complete, delete) with due dates and reminder times synced via the shared Drive file.
  - Local notifications (`expo-notifications` SDK 58) scheduled/updated/cancelled per phone on sync, with clear UX explaining permissions and sync-before-notify behavior.
- **Phase 3 — Spending, Budgets & Receipt QR:**
  - Expense records (description, amount, date, category) synced across both phones; monthly household + optional per-category budgets with localized **RSD** formatting.
  - **Verification gate:** Test real Serbian fiscal receipt QR codes against TaxCore/PU verification (`suf.purs.gov.rs`) to confirm whether item-level rows are exposed. If yes: QR scan + review step before import. If no: stop and ask the user before relaxing the no-OCR / no-manual-fallback rule.
- **Cleanup & Improvements:**
  - Research and implement supported **iOS Picker authorization** without widening beyond `drive.file`.
  - Remove unused starter template files (`src/app/explore.tsx`, `src/components/web-badge.tsx`, `src/components/animated-icon*.tsx`).
