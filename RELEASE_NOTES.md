## Android phone layout preview 0.2.0-rc.5

- Fixed clipped viewer/editor controls on narrow screens and gave mobile PDF search a full-width input.
- Improved portrait/landscape layouts, including wide phones, short windows, split-screen resizing and 200% text.
- Fixed keyboard detection after rotation, bottom-action spacing, and signature-dialog spacing around display cutouts.
- Kept editor tools named for accessibility when landscape hides their labels, and enlarged touch targets to at least 44 CSS pixels in the PDF controls.
- Included the earlier PDF rendering, rapid preview changes and cancelled-touch fixes.

Download `PDF-Probe-0.2.0-rc.5-android-debug.apk` and its SHA-256 checksum from this release. This release supplies an Android test APK; desktop downloads remain on rc.4.

**Installation compatibility:** this APK uses a local debug signing key that differs from the APK currently published on the rc.4 release. Android cannot install it over that differently signed build. Export any Writer drafts and other work before uninstalling an older build; uninstalling removes its app data. Future updates need the same signing key. Permanent release signing remains pending.

Validation: production build, 34 unit tests and 41 installed-Chrome browser checks passed; a final targeted cutout-dialog check also passed. APK versionCode 5, v2 signature and all ten OCR model hashes verified.

Automated qualification covers responsive browser layouts, rotation, large text, cutout simulation, document editing, save/share bridge simulations and offline processing. It does not establish compatibility with every phone or replace physical Android/WebView testing.
