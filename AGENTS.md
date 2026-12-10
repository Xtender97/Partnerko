# Partnerko — Project Rules & Guidelines

**Partnerko** is a bilingual (**Serbian `sr` default** + **English `en`**) offline-first Expo/React Native mobile household app (`com.partnerko.app`, scheme `partnerko`) for two partners to share everyday plans and spending. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json` (currently SDK 58).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch `https://docs.expo.dev/llms.txt` — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands & Verification

Use `bunx` instead of `npx` if `bun.lock` is present (this repo uses `npm` / `package-lock.json` and Node `22.13+` per `.nvmrc`).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npm run start:dev-client    # start dev client (required for Google Sign-In & Drive Picker)
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run `npx expo lint` and `npx tsc --noEmit` before declaring any task done. Always update `PLAN.md` checkboxes immediately whenever a planned item is implemented and verified.

## Navigation, Routing & Native Modules

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils, services, storage) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`. Docs: https://docs.expo.dev/router/introduction.md
- **Continuous Native Generation (CNG):** `android/` and `ios/` are generated and gitignored — never create or edit them by hand. Configure native behavior in `app.json`, `app.config.js`, and config plugins (or local Expo modules under `modules/`).
- **Expo Go vs. Dev Builds:** Expo Go only includes bundled native modules. `react-native-nitro-google-signin` and `modules/google-drive-picker` **cannot run in Expo Go** (offline shopping list works in Expo Go; Drive sync requires a dev build via `npm run android` / `npm run ios`).
- Prefer recommended Expo modules over third-party libraries.

## Building with EAS

**NEVER run EAS commands** (`eas ...`, `npx eas-cli ...`, or npm scripts that invoke EAS such as `npm run android`, `npm run android:preview`, `npm run ios`, `npm run ios:preview`, `npm run update:preview`, `npm run update:production`). Always let the user run all EAS build, submit, credentials, and update commands themselves. Docs: https://docs.expo.dev/eas/index.md

## Non-Negotiable Product & Security Constraints

1. **Zero-backend Drive sync:** Both phones sync against a single shared JSON file (`Partnerko shared shopping list`, `schemaVersion: 1`) in Google Drive, backed by a local SQLite database (`partnerko.db`) for instant offline use. Sync is not real-time; sync errors must never discard local edits.
2. **Least-privilege Drive scope:** Strictly request `https://www.googleapis.com/auth/drive.file` only. Never add the broad `drive` scope.
3. **Public OAuth IDs only:** Configure `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` for iOS) in EAS env vars and `.env`. Never ship a client secret in the mobile app.
4. **Bilingual & Serbian locale defaults:** Serbian (`sr`, default) and English (`en`), with **RSD** as default currency and localized dates/amounts.
5. **Local notifications only (Phase 2):** No remote push backend; each phone schedules/updates/cancels local notifications after syncing.
6. **Receipt QR gate (Phase 3):** Do **not** build OCR or manual-entry fallback for receipt scanning. Itemized receipt import is strictly gated on proving Serbia's official fiscal QR verification (TaxCore / `suf.purs.gov.rs`) exposes line-item rows; if it only returns summary fields, stop and ask the user before changing this decision.
