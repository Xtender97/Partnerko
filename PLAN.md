# Partnerko — three-phase build plan

**Progress:** Phase 1 is in progress. The offline shopping list is implemented; shared-device sync remains local-only until Google OAuth and Drive access are configured. Checkboxes are marked only after the work is implemented and verified.

## Agreed product decisions

- **Shared data:** Use a shared Google Drive file rather than a paid or self-hosted app backend. Keep a local copy on each phone for responsive, offline use. Sync when the app is opened or refreshed, with conflict-aware writes and visible sync state; Drive sync is not real-time.
- **Reminders:** Use local notifications on each phone after it has synced the task. A phone cannot notify about a task it has not received yet. Remote push would require a hosted service/backend.
- **Language and currency:** Support Serbian and English, with RSD as the default and localized dates and amounts.
- **Receipt imports:** Do not build an OCR or manual-entry fallback for receipt scanning. Gate itemized import on proving Serbian fiscal QR verification exposes receipt line items.

## Phase 1 — Shared shopping list MVP

- [x] Replace the Expo welcome/tutorial screens with a polished, simple, mobile-first Partnerko app shell and navigation.
- [x] Establish a consistent visual style and bilingual Serbian/English strings; create and apply a custom app icon.
- [x] Add local SQLite persistence for shopping items and language preference.
- [x] Let a user add, remove, and mark shopping items as bought; separate active items from bought items.
- [x] Keep the list available offline and verify add/buy/remove actions persist after reload.
- [x] Show that Drive sync is not connected and surface local load/save errors clearly.
- [ ] Configure Google OAuth and Drive access so both separate Google accounts can use one shared file. (Nitro sign-in and the Drive setup flow are wired; Google Cloud client IDs and two-device verification remain.)
- [x] Implement Drive sync, including conflict-aware merging and visible sync/error status.
- [x] Verify that changes sync between both phones after the shared Drive setup is configured.

## Phase 2 — Shared tasks and reminders

- [ ] Add shared task creation, editing, completion, and deletion, with due dates and reminder times.
- [ ] Schedule, update, and cancel local notifications as each phone syncs task changes.
- [ ] Explain notification permissions and the requirement to sync a task before its reminder can be delivered on that phone.
- [ ] Verify task and reminder behavior on both phones, including edits, completion, offline changes, and later sync.

## Phase 3 — Spending, budgets, and receipt QR

- [ ] Add expense records with description, amount, date, and category.
- [ ] Add monthly household and optional per-category budgets, with progress views and localized RSD formatting.
- [ ] Test real Serbian fiscal receipt QR codes and the official verification flow to establish whether item-level data is available. The documented TaxCore verification example contains receipt summary fields but does not show item rows.
- [ ] Only if itemized data is confirmed accessible, add QR scanning and a review step before importing receipt items into spending.
- [ ] If the QR flow does not expose itemized data, stop and ask before changing the agreed no-OCR/no-manual-fallback requirement.
- [ ] Verify expense, budget, and (if feasible) receipt data sync across both phones.

## Implementation notes

- The repository is an Expo SDK 58 / React Native app using Expo Router. Keep route screens in `src/app/` and reusable UI/data logic outside it.
- Read the SDK 58 versioned Expo docs before using or adding Expo APIs/packages.
- Google Sign-In uses Nitro Modules and requires a development build, so Drive access cannot be exercised in Expo Go. OAuth client IDs are configured through the ignored `.env.local` file; never add a client secret to the mobile app.
- Google Drive removes the need to operate a paid app backend, but it still uses cloud storage and requires OAuth setup and file sharing.
- Run the repository lint and TypeScript checks before considering implementation complete.

## References

- [Expo SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/)
- [Expo SDK 58 Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications.md)
- [Serbian Tax Administration / TaxCore invoice verification documentation](https://tap.suf.purs.gov.rs/help/view/1342300506/Verify-Invoice/en-US)
