# Partnerko

Partnerko is a bilingual (Serbian and English) household app for sharing everyday plans and spending. Phase 1 starts with a simple shopping list.

## Phase 1 status

- Add, remove, and mark shopping items as bought.
- Shopping items and language preference are stored locally with Expo SQLite and remain available after restarting the app.
- Google OAuth and Drive access use `react-native-nitro-google-signin`; shared-file creation, invitations, native Android Google Picker joining, and two-phone list sync are implemented and verified.
- Shopping items remain available locally and sync with the shared Drive file when the list opens, after changes, or when **Sync now** is tapped. Sync errors leave local edits intact.
- Concurrent item changes merge by their update timestamps; deletions remain as tombstones, and sync verifies writes and retries when it sees another change. Drive is not a transactional real-time sync service, so verify simultaneous edits and two-phone convergence before relying on it.

## Get started

Use Node.js 22.13+ (the project `.nvmrc` selects Node 22; Expo SDK 58 also supports 24.3+, 26+, and 27+). With nvm, run:

```bash
nvm install
nvm use
```

Install dependencies:

```bash
npm install
```

Start the Expo development server:

```bash
npx expo start
```

Open the app on an iOS or Android device with Expo Go, or press `w` to open the web preview. The app uses Expo Router; routes live in `src/app/`.

## EAS cloud builds

Native builds run on EAS Build; this project does not use local Android or iOS build commands. Sign in and link the project to your Expo account once:

```bash
npx eas-cli@latest login
npx eas-cli@latest init
```

Because the project uses dynamic [app.config.js](./app.config.js), add the project ID returned by `eas init` to its returned config:

```js
extra: {
  ...expoConfig.extra,
  eas: {
    ...expoConfig.extra?.eas,
    projectId: 'YOUR_EAS_PROJECT_ID',
  },
},
```

After linking the project, add `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` to the **development** environment as a plaintext variable (and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` if building for iOS):

```bash
npx eas-cli@latest env:set --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value "your-web-client-id.apps.googleusercontent.com" --environment development --visibility plaintext
```

The IDs are public identifiers, not secrets. Repeat for the **preview** or **production** environment if you build with those profiles. To run the development client through local Metro, also put the same values in the ignored `.env.local`; this only serves JavaScript and does not build the native app locally.

Then build an installable Android development client in the cloud:

```bash
npm run android
```

After installing the APK from the EAS build page, start the JavaScript server for that development client:

```bash
npm run start:dev-client
```

The `preview` profile creates an installable APK without developer tools. The `production` profile creates an Android App Bundle for Google Play.

## Over-the-air updates (EAS Update)

`expo-updates` is configured with `runtimeVersion.policy: "appVersion"` and build-profile channels (`development`, `preview`, `production`) so JavaScript, UI, translation, and asset changes can be shipped without a new cloud build.

1. Make sure `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` on iOS) is set in the EAS `preview` (and `production`) environment if you use Drive sync in that build.
2. Create and install one `preview` native build that includes `expo-updates`:

```bash
npm run android:preview
```

3. Publish JavaScript/UI updates to the `preview` channel (or `update:production` for `production`):

```bash
npm run update:preview -- --message "Describe your change"
```

4. A new native `eas build` (plus bumping `version` in `app.json`) is still required whenever you add or upgrade native dependencies, change native config/plugins in `app.json` or `app.config.js`, or edit native code under `modules/`.

## Google Drive development setup

Google Sign-In uses Nitro Modules and Google's native Credential Manager/Sign-In SDKs, so it **cannot run in Expo Go**. Local shopping-list features still work in Expo Go, but Drive requires a development build.

1. In Google Cloud Console, enable the Google Drive API and Google Picker API, and configure the OAuth consent screen. Keep the requested file scope to `drive.file`. Add both Google accounts as test users while the app is in testing.
2. Create a Web OAuth client ID for the native sign-in library. Add `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` to the EAS **development** environment and local `.env.local` as a plaintext variable. For iOS, also create an iOS OAuth client for bundle ID `com.partnerko.app` and add `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` to both environments.
3. Build the Android development APK with EAS. Use the SHA-1 fingerprint of the EAS signing certificate—not the local debug certificate—to create the Android OAuth client for package `com.partnerko.app`. You can inspect the downloaded APK certificate with Android SDK Build Tools:

   ```bash
   apksigner verify --print-certs your-app.apk
   ```

   If you later distribute through Google Play, also register the Play App Signing certificate's SHA-1.
4. Rebuild the development app after configuring the OAuth clients. In Settings, create a shared Drive file and invite your partner by Google email. On Android and iOS, the invited partner can choose the invited Google account and select the shared file using **Choose from Google Drive**. Android uses the native Play Services Picker authorization flow (`PICKER_OAUTH_TRIGGER`), while iOS uses Google's official mobile OAuth Picker flow (`trigger_onepick=true` with PKCE, `ASWebAuthenticationSession`, iOS Keychain refresh token storage, and the reversed `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` URL scheme registered automatically by `app.config.js`) — strictly limited to the `drive.file` scope with no hosted page, Picker API key, or client secret needed.

The OAuth IDs and signing certificate must match the installed app. Google Drive file access is limited to files the user selects for Partnerko. The Android Picker join and two-phone sync are verified; iOS Picker join is implemented and pending verification in an EAS iOS build.

## Project checks

```bash
npx expo lint
npx tsc --noEmit
```
