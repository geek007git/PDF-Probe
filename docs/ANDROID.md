# Android APK

The current Android UI preview is **0.2.0-rc.5**. See the [mobile interface screenshots and qualification scope](MOBILE-UI.md).

PDF Probe has a Capacitor 8 Android project in `android/`. The production website, PDF and Word engines, OCR runtime and ten language models are bundled into the APK. Processing does not require a hosted website. Generated documents use Android's Create document picker for saving and its native share sheet for sharing. App backup is disabled; temporary shared exports are cleared at the next launch.

## Build a test APK

Install Node.js 22.13+, Java 21 and Android SDK platform/build tools 36. Set `JAVA_HOME` and `ANDROID_HOME`, or configure the SDK in Android Studio. Then run:

```sh
npm ci
npm run android:apk
```

The command builds the web app, syncs bundled assets, and creates a debug-signed test APK and SHA-256 checksum in `releases/`. Install with `adb install -r releases/PDF-Probe-0.2.0-rc.5-android-debug.apk`, or copy the APK to a phone and open it. Android may require permission to install from that source. Keep Android System WebView current; the web engine requires modern JavaScript and WebAssembly.

The rc.5 test APK uses a different debug key from the APK published on the rc.4 release. Android cannot replace an app signed with a different key. Export Writer drafts and other work before uninstalling an incompatible earlier test build; uninstalling removes its app data. Keep the signing key for future compatible updates. Permanent release signing is still pending.

This workspace also contains an isolated Java/SDK installation in the ignored `.android-tools/` directory. The build script automatically uses it when system toolchain environment variables are unset. It does not change Windows system settings. Each APK build checks all ten packaged language filenames and compares the expanded model bytes with their source SHA-256 digests.

The manual **Build Android APK** GitHub Actions workflow also uploads a test APK artifact. Its debug signing key can change between CI runs, requiring an uninstall before another test build can install. Uninstalling removes app data and Writer drafts. This is a testing channel, not a stable update channel.

## Release signing

Keep a permanent signing keystore outside version control. Set `ANDROID_KEYSTORE_PATH` (absolute path), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`, then run `npm run android:release`. Without these variables the release APK is unsigned and cannot be installed. Keep the same application ID and key for future updates and increment `versionCode` in `android/app/build.gradle` for every release. Back up the signing key securely. Never commit credentials.

## Qualification before publishing

On December 5, 2026, the Windows build produced `releases/PDF-Probe-0.2.0-rc.1-android-debug.apk` (about 80 MB). Android's `apksigner` verified its debug signature. The package targets API 36 with minimum API 24. Its bundled assets include the OCR worker, WebAssembly cores and all ten language models. This APK has not yet been exercised on a real Android device.

Browser integration checks passed for a native-bridge simulation: OCR using Android's expanded language-model filenames, saving and independently reopening a merged PDF, native sharing, chunked multilingual exports, Save cancellation and native print dispatch. These checks verify the JavaScript integration; they do not verify Android picker or printing behavior on a device.

An APK build alone does not establish phone compatibility. On real devices, check PDF and DOCX selection, multi-file selection/order, conversion, OCR in airplane mode, large-document cancellation, Save to Downloads, sharing to another app, Android back navigation, Writer draft recovery, and interruption/backgrounding. Confirm low-memory behavior and test the oldest supported WebView. Writer uses Android's print adapter in the APK; its printed layout still needs device qualification.

Google Play distribution is a separate step requiring a developer account, store listing, privacy/data-safety details and a signed Android App Bundle. This project currently provides APK build commands; no Play Store publication is configured.
