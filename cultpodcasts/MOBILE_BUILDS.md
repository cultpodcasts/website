# Mobile App Builds - GitHub Actions CI/CD

Your project has automated Android APK and iOS IPA builds running on GitHub Actions runners. No local tooling needed!

## How It Works

Everything is one workflow, `.github/workflows/mobile-build.yml` (`Build Mobile Apps`).

**Pull requests** touching the app paths run `build-android` (web build only, no secrets) and `build-ios` (debug simulator build).

**Android release (`release-android`)**: the app is a Bubblewrap Trusted Web Activity that loads the live site, so
website content changes do not need a new app. It runs on:
- a manual **Run workflow** (`workflow_dispatch`) on `main`, or
- a push to `main` that changes the Android shell: `cultpodcasts/bubblewrap.json`, `cultpodcasts/build-apk.sh`,
  `cultpodcasts/tools/create-twa-manifest.js`, `cultpodcasts/tools/build-version.cjs` or the workflow file itself
  (the `android-changes` job decides). Changes under `cultpodcasts/src/**` do not trigger it.

It builds the signed APK and AAB (10-15 min), uploads them as an artifact and publishes them to GitHub Releases.

**Google Play upload** happens only when you dispatch the workflow on `main` with `publish_to_play` ticked
(default off). It uploads the AAB to the **internal testing** track as a **draft** release, using the
`PLAY_STORE_KEY` secret. A push or merge never uploads to Play.

**iOS release (`release-ios`)** (macOS runner, 15-20 min) still runs on every push to `main` that touches the app paths.

**Version tags are an output, not a trigger.** The workflow has no `tags:` trigger, so pushing a tag builds nothing. A successful `release-android` run creates the semver tag `v<base>-<sha7>` itself and publishes a GitHub Release (plus the `android-latest` pre-release) with the APK and AAB. That release is created **before** the optional Play upload, so a failed upload leaves a GitHub Release behind.

## Access Your Builds

**Workflow artifacts:**
1. Go to GitHub repo → **Actions** tab
2. Click your workflow run
3. Scroll to **Artifacts** section
4. Download `cultpodcasts-apk-v<version>` or `cultpodcasts-ios-debug`

**Android releases (created by `release-android`):**
1. Go to GitHub repo → **Releases** tab
2. Click the release `Android v<base>-<sha7>` (or `android-latest`)
3. Download the APK and AAB

## Configuration

### Android (`bubblewrap.json`)
```json
{
  "name": "Cult Podcasts",
  "appId": "com.cultpodcasts.twa",
  "packageId": "com.cultpodcasts.twa",
  "appVersionName": "1.0.0",
  "appVersionCode": 1
}
```
- `packageId`: Unique app identifier (used on Google Play). It is `com.cultpodcasts.twa`, matching `src/.well-known/assetlinks.json`, and cannot change once the first upload reaches Play. (`com.cultpodcasts.app` is only the iOS/Cordova bundle id in the workflow.)
- `appVersionName` / `appVersionCode`: ignored in CI. `tools/create-twa-manifest.js` sets them at build time from `tools/build-version.cjs` (`<base>+<sha7>`, and 100000 + the workflow run number). See "Version Management".

### iOS (`ExportOptions.plist`)
```xml
<dict>
    <key>teamID</key>
    <string>YOUR_TEAM_ID</string>
    <key>method</key>
    <string>app-store</string>
</dict>
```
- `teamID`: Your Apple Developer Team ID (10 characters)
- `method`: `development`, `ad-hoc`, or `app-store`

## Signing for Distribution

### Android - Google Play Store

**1. Create keystore (one-time):**
```bash
keytool -genkey -v -keystore cultpodcasts.keystore \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias cultpodcasts
```

**2. Encode for GitHub:**
```bash
base64 cultpodcasts.keystore > keystore.b64
```

**3. Add GitHub Secrets** (Settings → Secrets and variables → Actions):
- `JAVA_KEYSTORE` - Base64 encoded keystore
- `ANDROID_KEYSTORE_PASSWORD` - Keystore password
- `ANDROID_KEY_ALIAS` - Key alias (cultpodcasts)
- `ANDROID_KEY_PASSWORD` - Key password

The `release-android` job already decodes the keystore and signs; there is nothing to uncomment.

**4. Upload to Play Store:**
- Enrol in Play App Signing and register this keystore as the **upload** key. Add Play's app-signing SHA-256
  (Play Console → App integrity) to `src/.well-known/assetlinks.json` next to the existing fingerprint.
- Create a service account in [Google Cloud Console](https://console.cloud.google.com), enable the Google Play
  Android Developer API and grant it Release manager on this app only in Play Console.
- Add the `PLAY_STORE_KEY` secret (the service-account JSON as plain text, not base64).
- Run the workflow on `main` with `publish_to_play` ticked. The AAB goes to the internal testing track as a draft.

### iOS - App Store Connect

**1. Export Apple Developer Certificate:**
- Open Keychain Access
- Find your Apple Development certificate
- Right-click → Export as `.p12` file

**2. Get Provisioning Profile:**
- Go to [Apple Developer](https://developer.apple.com)
- Certificates, IDs & Profiles → Profiles
- Download your App Store provisioning profile

**3. Encode for GitHub:**
```bash
base64 Certificate.p12 > cert.b64
base64 profile.mobileprovision > profile.b64
```

**4. Add GitHub Secrets:**
- `IOS_CERTIFICATE_P12_BASE64` - Base64 certificate
- `IOS_CERTIFICATE_PASSWORD` - Certificate password
- `IOS_PROVISIONING_PROFILE_BASE64` - Provisioning profile
- `KEYCHAIN_PASSWORD` - CI keychain password (any secure password)
- `IOS_TEAM_ID` - Apple Developer Team ID

**5. Enable signing in workflow:**
Edit `.github/workflows/ios-build.yml` and uncomment the signing section (search for "Install Apple certificates").

**6. Upload to App Store:**
- Get App Store Connect API key (Users and Access → Keys)
- Add these secrets:
  - `APP_STORE_CONNECT_API_KEY_ID`
  - `APP_STORE_CONNECT_ISSUER_ID`
  - `APP_STORE_CONNECT_API_KEY_BASE64`

## Workflows

### `.github/workflows/mobile-build.yml`
- `build-android` (pull requests): Ubuntu, web build only
- `android-changes` (push to `main`): decides whether the Android shell changed
- `release-android`: Ubuntu, Bubblewrap (pinned image 1.28.1 by digest); manual dispatch, or a push to `main` that changed the Android shell; output APK + AAB, optional Play internal-track draft upload (`publish_to_play`)
- `build-ios` (pull requests) and `release-ios` (push to `main`, manual dispatch): macOS, Xcode; output IPA artifact (debug and release)

## Troubleshooting

**Build not starting?**
- Verify branch is `main` (workflows filter on this)
- Check Actions tab for errors
- Push a new commit

**APK/IPA not appearing?**
- Scroll down in Actions job to **Artifacts** section
- Artifacts retained for 30 days

**Signing failed?**
- Check GitHub Secrets are set (Settings → Secrets)
- Verify secret names match exactly (case-sensitive)
- Ensure base64 encoding is correct

**"Gradle build error"?**
- Usually Android SDK version mismatch
- Workflow uses Android API 34 - verify SDK installed
- Retry the build

**"Provisioning profile not found"?**
- Verify profile is for App Store (not development)
- Check UDID matches
- Ensure profile isn't expired

## Version Management

Versions are worked out at build time and never committed (website #669). `package.json` holds a fixed base version
(x.y.z), changed by hand only for a deliberate minor/major. `tools/build-version.cjs` gives:

- version `<base>+<sha7>` (Android versionName, the site's privacy page); tags and assets use `v<base>-<sha7>`
- Android versionCode `VERSION_CODE_OFFSET` (100000) + the `Build Mobile Apps` run number, so each release is
  higher than the last
- iOS CFBundleShortVersionString = base, CFBundleVersion = run number

Run `node tools/build-version.cjs` to see the values for your checkout.

**Do not rename or move `.github/workflows/mobile-build.yml` without raising the offset.** GitHub's run number
belongs to the workflow file, so a renamed or moved file starts again at run 1, and the Play Store rejects any
versionCode that is not higher than every code already uploaded. In the same PR as the rename, set
`VERSION_CODE_OFFSET` in `tools/build-version.cjs` to at least the highest versionCode released (the current offset +
the last run number, + 1 for Bubblewrap's update). Each run of the new file then gives a new, higher code. Changing
the workflow's `name:` is safe. The offset of 100000 is above the old scheme's last release, v1.24.44 (12444).

## Next Steps

1. **Test a build:** Run the workflow on `main` (Actions → Build Mobile Apps → Run workflow) and check the Actions tab
2. **Create a release:** run `release-android` (dispatch, or push an Android shell change to `main`); it creates the tag and GitHub Release itself
3. **For distribution:** Add signing secrets per section above
4. **Upload to stores:** Follow Play Store / App Store upload instructions

## Files

- `.github/workflows/mobile-build.yml` - Android and iOS CI/CD
- `bubblewrap.json` - Android config
- `ExportOptions.plist` - iOS config
