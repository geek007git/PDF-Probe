# Android interface preview

The 0.2.0-rc.5 interface targets phone and tablet layouts through a responsive interface that adapts to display width, text size, orientation and Android WebView. Physical device qualification on Samsung, Motorola, Poco, Redmi, Vivo and other hardware remains pending.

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

## 0.2.0-rc.5 orientation and sizing checks

December 7, 2026: TypeScript/production build, all 34 unit tests and all 41 installed-Chrome browser integration checks passed. Sixteen new checks cover 280, 320, 360, 393, 412, 432, 540, 600 and 768 CSS-pixel widths, repeated portrait/landscape resizing, 100/150/200% text, a 1024x412 wide-phone layout, keyboard-height changes, simulated cutouts, dialogs and 44px PDF touch targets. The existing ten-size layout/save matrix and processing, offline OCR, native-bridge simulation, Writer, viewer and editor suites remain included.

This pass fixes narrow-screen viewer/editor headers, gives mobile search its own full-width row, preserves accessible tool names in landscape, uses the measured navigation height for the processing action, and establishes a new keyboard baseline after width changes. Short touch windows use the phone layout even when wider than 1000px. Signature dialogs respect left/right cutouts and the top safe area. Portrait and landscape page contents remain local and survive viewport changes.

Run the new suite with `PDF_PROBE_CHANNEL=chrome node --test tests/e2e/mobile-orientation.test.mjs` (set the environment variable separately in PowerShell). Screenshots are written to `.test-output/mobile-orientation/`. These checks emulate layout conditions in desktop Chrome; they do not exercise a physical device, Android rotation lifecycle or an actual software keyboard.

<img src="images/mobile-editor-landscape-rc5.png" alt="Editor in an 812x375 landscape viewport with simulated cutouts and 150% text" width="600" />

<img src="images/mobile-editor-large-text-rc5.png" alt="Editor at 320 CSS pixels wide with 200% interface text and accessible compact header controls" width="260" />

The rc.5 APK compiled with versionCode 5, minimum API 24 and target API 36; its v2 signature and all ten OCR model hashes verified. APK SHA-256: `bdb871e1323edfd8479d9871b9b8d25fe87b51c16db4562264279a6c12bec5cb`. Signing certificate SHA-256: `c759edfd01a2de6761de3a4f2f524be6a6fb0f3afd4419a683474cd28d25e145`. The build used the existing local profile debug keystore (`ANDROID_USER_HOME` pointing to that profile's `.android` directory), which must be retained for matching future builds. This certificate differs from published rc.4, as explained in the [installation notes](ANDROID.md).

## Physical device checks

Before a stable release, test on representative Samsung, Motorola, Poco, Redmi and Vivo hardware with current and older supported WebViews. Check camera cutouts, both gesture and three-button navigation, system font/display scaling, each keyboard, file pickers, Save/Share, printing, screen rotation and low-memory OCR. Check foldable/multi-window resizing where applicable. Screenshots and desktop touch simulation do not replace those checks.
