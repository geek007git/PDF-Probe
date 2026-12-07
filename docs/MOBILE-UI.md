# Android interface preview

The 0.2.0-rc.2 interface targets Samsung, Motorola, Poco, Redmi and Vivo phones through a responsive layout that adapts to display width, text size, orientation and Android WebView. Physical device qualification remains pending.

<img src="images/mobile-home.png" alt="Phone home screen with quick file selection, search, tool cards and bottom navigation" width="260" /> <img src="images/mobile-ocr-dark.png" alt="Dark-mode OCR workspace with touch language choices and space for system navigation" width="260" />

## Interface changes

- A compact start screen with a direct file picker and searchable tool catalogue.
- Persistent bottom navigation for Tools, Viewer, Editor and Writer on phones, with an active destination indicator.
- Larger touch targets, readable controls, selectable OCR language tiles and compact file rows with reorder/remove actions.
- A primary processing action above navigation on tall phone screens. In landscape or while the keyboard is open, it returns to the form.
- Layout spacing for Android's status bar, camera cutouts and gesture/three-button navigation areas. System-bar contrast follows the app's light/dark theme.
- Responsive Writer controls, a horizontally scrollable formatting toolbar and revised PDF/Word editing panels.

No additional font downloads or image assets are needed for the interface. System fonts, CSS and existing icons keep the layout available offline.

## Automated qualification

The touch-layout matrix covers 320x740, 360x800, 384x854, 393x873, 412x915, 432x960, 480x854, 600x960, 800x360 and 915x412 CSS-pixel viewports. These represent layout conditions, not named-device emulation or proof of manufacturer compatibility.

Checks exercise navigation, active destination, horizontal overflow, long filenames, touch-target sizes, file reordering and a real merged-PDF download at each size. Additional checks cover 200% text, light/dark themes, language selection limits, simulated display insets and keyboard-driven viewport resizing.

Local qualification on December 5, 2026: the production build, all 26 unit tests and all 17 installed-Chrome end-to-end checks passed. The Android APK compiled with versionCode 2; its signature and all ten packaged OCR language-model hashes verified. The test runner limits concurrent browser files to two to avoid contention with the expanded layout matrix. The first run overlapped the Android build and timed out in the catalogue suite; the complete rerun passed with compilation stopped. The earlier WebKit CI failures remain a separate open qualification item in the [quality record](QUALITY.md#preview-browser-qualification).

Run the checks after a production build:

```sh
npm run build
node --test tests/e2e/mobile-ui.test.mjs
```

Set `PDF_PROBE_BROWSERS=chromium` and `PDF_PROBE_CHANNEL=chrome` to use installed Chrome on Windows. The main browser and OCR suites continue to check processing behavior.

## December 7 rendering fixes

The Android stability pass stops continuous retries after a page canvas fails, keeps the visible page range updating while a draw is running, and resumes pending draws after detail rendering. Released pages no longer start delayed canvas/text work. Cancelled touches clear pending taps and settle pinch transforms. Tool previews give each draw its own canvas and keep the previous image visible until its replacement is ready, avoiding canvas reuse races during page, zoom and viewport changes.

Local verification: production build and TypeScript check, 34 unit tests, and 25 distinct installed-Chrome browser checks passed. These include the ten-size touch matrix, simulated native save/share, 300-page scrolling, editing/forms, OCR/offline use, PDF-to-Word and Writer. Three regression checks cover simulated canvas allocation failure without endless retries, cancelled taps/pinches, and rapid tool-preview changes. These are browser checks; physical Android qualification below remains pending.

The updated local `0.2.0-rc.4` debug APK compiled successfully; its v2 signature and all ten packaged OCR model hashes verified. This is a local test rebuild, not a newly published release. On this Windows build, `ANDROID_USER_HOME` was set to `.android-tools/user` and the sandbox-started Gradle daemon was stopped before rebuilding outside the sandbox.

## Physical device checks

Before a stable release, test on representative Samsung, Motorola, Poco, Redmi and Vivo hardware with current and older supported WebViews. Check camera cutouts, both gesture and three-button navigation, system font/display scaling, each keyboard, file pickers, Save/Share, printing, screen rotation and low-memory OCR. Check foldable/multi-window resizing where applicable. Screenshots and desktop touch simulation do not replace those checks.
