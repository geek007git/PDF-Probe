# PDF Probe

Every document. Every device. Everyone.

Free, open-source document tools that process your files on your device. The 0.2.0 preview includes 28 document operations, offline OCR, a PDF viewer, Editor and Writer. No processing server, Node.js, Python or Microsoft Word is needed to use an installed app.

**[Downloads](#downloads) / [Android APK](#android-apk) / [PDF tools](#use-the-tools) / [OCR](#recognize-scans-with-ocr) / [PDF editor](#edit-a-pdf) / [Writer](#use-writer) / [Developer setup](#developer-setup) / [Documentation](#documentation)**

## Downloads

| Platform / channel | Download | Details |
| --- | --- | --- |
| Windows / stable 0.1.2 | [Installer EXE](https://github.com/geek007git/PDF-Probe/releases/download/v0.1.2/PDF-Probe-0.1.2-windows-x64-Setup.exe) / [Portable EXE](https://github.com/geek007git/PDF-Probe/releases/download/v0.1.2/PDF-Probe-0.1.2-windows-x64-Portable.exe) | Published stable version; does not include the new OCR edition |
| Windows / preview 0.2.0-rc.6 | [Installer EXE](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-windows-x64-Setup.exe) / [Portable EXE](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-windows-x64-Portable.exe) | Automatic font matching, 1,991 font families, full-screen viewer and offline OCR; unsigned |
| Android / preview 0.2.0-rc.6 | [Download APK](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-android-debug.apk) | Debug-signed test build with the new font library and in-app updates; [installation steps below](#android-apk) |
| macOS / preview 0.2.0-rc.6 | [DMG](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-mac-arm64.dmg) / [ZIP](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-mac-arm64.zip) | Apple Silicon; unsigned |
| Linux / preview 0.2.0-rc.6 | [AppImage](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-linux-x86_64.AppImage) / [DEB](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-linux-amd64.deb) | x64 |

**[0.2.0-rc.6 release](https://github.com/geek007git/PDF-Probe/releases/tag/v0.2.0-rc.6)** / [Checksums](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/SHA256SUMS-0.2.0-rc.6.txt) / [All releases](https://github.com/geek007git/PDF-Probe/releases)

**Updates:** installed apps (Windows, macOS, Linux and Android) check GitHub for a newer release about twice a day and offer it. Open **Install & updates** to check now or turn automatic checks off. On Windows the update downloads, is checked against its published SHA-256 and the installer starts. On Android the APK opens in your browser to download and install. Only the public release list is requested; no documents or personal details are sent. The website version always runs the newest release.

On Windows, download the installer, run it and open **PDF Probe**. Choose the portable EXE to run without installing. Document processing works offline. Windows packages are unsigned.

> The OCR edition is a **prerelease for testing**. The Android APK is debug-signed and has not yet been qualified on real phones. Permanent Android release signing and broader device testing remain pending. It is not a Play Store release.

[Verified CI run](https://github.com/geek007git/PDF-Probe/actions/runs/48232949972): 43 unit tests and the complete browser suite passed, including Chromium, Firefox and WebKit offline reloads. Windows WebKit cannot export PDF page images without worker canvas support. See the [qualification record and device-testing limits](docs/QUALITY.md#preview-browser-qualification).

## Android APK

**[Font library and phone layout preview (0.2.0-rc.6)](https://github.com/geek007git/PDF-Probe/releases/tag/v0.2.0-rc.6)** / [Screenshots and device-testing scope](docs/MOBILE-UI.md)

The editor now automatically matches font names and styles against 1,991 families / 8,088 faces, with searchable fonts, font import and cached downloads. 66 font files are bundled for offline use.

Improved portrait/landscape layouts, narrow-screen PDF controls, 200% text support, bottom navigation, larger touch controls, a compact file workspace, touch-friendly OCR languages and Android safe-area support are included in this version. It targets Samsung, Motorola, Poco, Redmi and Vivo screen layouts; physical testing on those brands remains pending.

1. [Download the test APK](https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.6/PDF-Probe-0.2.0-rc.6-android-debug.apk) on your Android phone, or copy it from your computer.
2. Open the APK from Files or Downloads. If Android asks, allow installation from that browser or file manager, then tap **Install**.
3. Open **PDF Probe**, select a document and choose a tool. The PDF/Word engines and all ten OCR language models are included. **Download** opens Android's save picker; **Share file** opens its share sheet.

Keep Android System WebView current. Real-phone picker, offline OCR, printing and low-memory checks are still required. The rc.6 APK retains the rc.5 debug signing key; both differ from published rc.4. Export drafts and other work before uninstalling an incompatible older test build; uninstalling removes its app data. [Build / signing instructions](docs/ANDROID.md) / [OCR limitations](docs/OCR-RELEASE.md)

## Documentation

| Task | Open |
| --- | --- |
| See all tools and supported formats | [Feature inventory](docs/FEATURE-INVENTORY.md) / [Capability matrix](docs/CAPABILITIES.md) |
| Match PDF fonts, import fonts or prepare offline font packs | [Font library guide](docs/FONTS.md) |
| Install or build a desktop app | [Desktop guide](docs/DESKTOP.md) |
| Build, sign or test an Android APK | [Android guide](docs/ANDROID.md) |
| Understand OCR behavior and limits | [OCR release notes](docs/OCR-RELEASE.md) |
| Run checks or prepare a release | [Quality guide](docs/QUALITY.md) / [Release checklist](docs/RELEASE.md) |
| Understand the code or contribute | [Architecture](ARCHITECTURE.md) / [Contributing](CONTRIBUTING.md) / [Roadmap](ROADMAP.md) |
| Read privacy, security and licensing details | [Privacy](PRIVACY.md) / [Security](SECURITY.md) / [Third-party notices](THIRD_PARTY_NOTICES.md) / [License](LICENSE) |

## Developer setup

For standalone Windows, macOS and Linux downloads and build instructions,
see [Desktop app](docs/DESKTOP.md). Desktop packages include the runtime and
document engines and work offline without separate library installations.

Developers need Node.js 22.13 or newer. The built website runs in a browser without a local runtime.

```sh
npm ci
npm run dev
```

The initial lockfile was created from available cached archives on Windows x64. On other development platforms, use online `npm install` to resolve platform-specific optional build bindings before building. The browser artifact is static.

To verify the production build:

```sh
npm test
npm run build
npx playwright install chromium firefox webkit
npm run test:e2e
```

Run the built app with `npm run preview`. To exercise offline support, open the production preview, wait for the service worker, then use the tool online once to warm its engine assets before disconnecting.

## Use the tools

- Choose a tool and select or drop files. On the landing page, one PDF opens the viewer, multiple PDFs open Merge, and JPG or PNG opens the matching converter.
- Use the file move buttons to set merge and image order. For page selection, use one-based numbers and ranges such as `1, 3-5`.
- Organise PDF accepts ordered selections, repeated pages, and drag or keyboard-button moves in the thumbnail area.
- Run the operation and download the verified result. Split and page image exports produce a ZIP. To split by ranges, enter one group per line. Compression reports actual byte counts and returns the original bytes if the attempted rewrite grows the document.
- Compare PDF takes two files and compares selectable text by page position. The report includes SHA-256 fingerprints. You can also compare rendered page appearance. Enable text excerpts only if you want the extracted text in the report.

Page-copy tools work on static, unencrypted PDFs and may omit document-level structure. PDF to TXT extracts selectable text.

**PDF to Word** rebuilds the PDF as an editable Word document by default: real text in paragraphs that reflow when you type, with fonts, sizes, bold, italic, colours, headings (in Word's navigation pane), bulleted and numbered lists, tables with their borders and shading, two-column layouts as Word columns, links, images and charts, page sizes and margins, and running headers and footers with live page numbers. Fonts are matched to the closest font Word has. Scanned pages have no text to rebuild; use **OCR & scans → Scan to Word** for those. **Page pictures** mode is still available when you need an exact visual copy that is not editable, and **Plain text only** gives just the words. Crop changes the visible page boundary. See the [capability matrix](docs/CAPABILITIES.md).

## Recognize scans with OCR

Choose **OCR & scans** to make a searchable PDF, convert a scanned PDF or JPG/PNG into editable Word paragraphs or text, or extract candidate tables and layout. Select one to three recognition languages. English, Hindi, Spanish, French, German, Arabic, simplified Chinese, Tamil, Telugu and Bengali are bundled for offline desktop use. The browser downloads engine assets from its own host and caches assets used for later offline sessions.

Quarter-turn rotation, automatic straightening of small scan tilts, and optional grayscale/contrast cleanup run before recognition. Searchable PDFs are rebuilt from page images and a hidden text layer; original forms, annotations, metadata and digital text are flattened or omitted. Word output contains editable paragraphs rather than an exact reconstruction. Table export is a ZIP with candidate TSV tables, recognized text and a layout JSON containing word bounds and confidence. Complex tables and reading order may be missed. Review all OCR results, especially numbers and non-Latin text. PDFs must be unencrypted. Pages are processed sequentially at up to 216 DPI with a 12-megapixel render limit.

This is a release candidate. See [OCR release notes and checks](docs/OCR-RELEASE.md) for qualification and known limits.

## Edit a PDF

Open Editor and choose a PDF. The editor opens full screen with the pages at screen sharpness. Pick a tool and work directly on the page:

- **Edit text**: tap existing text to retype it. The editor preserves its fractional size, baseline, horizontal scale and solid ink colour. Embedded fonts are reused when possible; the editor automatically looks up the full family and style in a library of **1,991 families / 8,088 faces** when a subset cannot supply new characters. **More fonts** searches the library and imports `.ttf`/`.otf` files. Common fonts are bundled; others download from Google Fonts and stay cached. Selected fonts embed into the saved PDF as selectable text. Substitutes are labelled. See [font coverage and offline setup](docs/FONTS.md). The old text is covered with a matching background and remains underneath.
- **Add text**, **Sign** (draw, type or upload a signature), **Draw**, **Marker**, **Highlight**, **Whiteout**, **Box**, **Ellipse**, **Line**, **Arrow**, **Tick**, **Cross** and **Image**.
- With **Select**, move items, resize them with the handles, duplicate them or delete them. Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste an item, including onto another page. Colour, size, font, bold, italic and opacity are in the bar under the tools.
- **Fill forms**: if the PDF has form fields, type into text fields, tick boxes and choose options directly on the page with **Select**. Filled values are saved into the PDF's own fields. Digitally signed and XFA-only forms cannot be changed.
- **Pages**: open the page panel to rotate, duplicate, insert a blank page after, move up or down, drag to reorder, or delete the current page. Items you added turn and move with their page. Deleted pages are removed from the saved file, not just hidden.
- Pinch, Ctrl+scroll or Ctrl+plus/minus to zoom the pages; Ctrl+0 fits the width. The interface itself never scales. The full-screen button hides the browser or system bars. Undo and redo cover every change, including page and form changes. **Save** downloads or shares the edited copy.

With a matching library font, scripts such as Hindi can be saved as embedded, selectable text. Text unsupported by the chosen font falls back to a substitute or image. The original page contents stay in the file under the edits, so whiteout hides text visually but does not remove it: do not use it to hide sensitive information. Signatures are visible marks and carry no digital certificate.

## Use Writer

Open Writer to start a document or import DOCX, HTML or TXT. Use the toolbar to format text and insert a simple table. Export DOCX, HTML or TXT, or use Print / PDF to save a PDF through the browser's print dialog. Enable local draft saving if you want browser recovery. Writer can read basic Word content and formatting. Complex document layout and rich objects need a separate compatibility pass.

For an existing DOCX, choose **Edit Word text and page layout**. Edit supported text or open **Page layout** to select a section and change its paper size, orientation or margins. Choose **Preview pages** to lay out the current edits in the browser with styles, lists, tables, images, headers and footers. The preview engine loads on first use and runs locally. Font availability and differences between layout engines can affect line breaks and page counts. Prepare and download a separate DOCX copy to open in Word.

Use **Page layout** to set equal or custom column widths, change a section’s start, or restart page numbering in a different format. In **Text and breaks**, open a body paragraph to set a page break or insert a section before it. An inserted section inherits layout and continues numbering. Use **Headers and footers** to edit existing text, create a section’s default header or footer, or insert a page-number field. Edits to a shared header or footer apply wherever the document uses it.

## Build and release

Deploy `dist/` to a dedicated static HTTPS origin at the domain root. Configure `PDF_PROBE_ORIGIN` during the build for canonical URLs and sitemap. Serve the provided security headers on HTML and worker files. The static pages and PWA need no processing backend. See the [roadmap](ROADMAP.md) for public release gates and [architecture](ARCHITECTURE.md) for engineering boundaries.

The manual Pages workflow expects the `production` environment, `CLOUDFLARE_PAGES_PROJECT` and `PDF_PROBE_ORIGIN` repository variables, and `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets. It adds the repository link automatically. For other hosts, provide `VITE_PDF_PROBE_REPOSITORY` at build time. See the [release checklist](docs/RELEASE.md).

## Phones and tablets

The [Android test APK](#android-apk) bundles the document engines and ten OCR languages for offline use, with native file saving, sharing and printing. For building, signing and qualification details, see the [Android guide](docs/ANDROID.md).

Use the website directly in Safari on iPhone and iPad or Chrome on Android. Open **Install app** in the footer for home-screen instructions. On supported browsers, **Share file** opens the system share sheet for a generated file. **Download** stays available.

The app has no document-processing backend. Cloudflare Pages can host the static site on its free tier within its publishing limits. The release still needs on-device qualification. [Apple installation instructions](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) · [Android installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) · [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)

[Contributing](CONTRIBUTING.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Apache-2.0 licence](LICENSE)
