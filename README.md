# PDF Probe

Every document. Every device. Everyone.

[![Download Windows EXE](https://img.shields.io/badge/Download-Windows%20EXE-2563eb?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/geek007git/PDF-Probe/releases/download/v0.1.2/PDF-Probe-0.1.2-windows-x64-Setup.exe)

**[Windows installer (.exe)](https://github.com/geek007git/PDF-Probe/releases/download/v0.1.2/PDF-Probe-0.1.2-windows-x64-Setup.exe)** · **[Windows portable (.exe)](https://github.com/geek007git/PDF-Probe/releases/download/v0.1.2/PDF-Probe-0.1.2-windows-x64-Portable.exe)** · [macOS & Linux downloads](https://github.com/geek007git/PDF-Probe/releases/latest)

Download the installer, run it, and open **PDF Probe**. Choose the portable EXE to run without installing. No Node.js, Python, Microsoft Word or extra libraries needed. Processing works offline. Windows builds are unsigned.

> These downloads are the published **v0.1.2** release. The **0.2.0 OCR edition is coming soon**; its release candidate is not yet published.

PDF Probe is a local-first browser workspace for everyday document tasks. This development build includes 23 PDF operations, a passive PDF viewer, an editing workspace and Writer. See the [feature inventory](docs/FEATURE-INVENTORY.md).

## Download the desktop app

Use the Windows download buttons above, or open [all releases and downloads](https://github.com/geek007git/PDF-Probe/releases).
The app is free and open source under Apache-2.0. Its runtime and document engines
are bundled, so installed users need no separate libraries, Node.js, Python or Word.
Processing works offline. Initial releases are unsigned.

## Start the app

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

Page-copy tools work on static, unencrypted PDFs and may omit document-level structure. PDF to TXT extracts selectable text. Crop changes the visible page boundary. See the [capability matrix](docs/CAPABILITIES.md).

## Edit a PDF

Open Editor and choose a PDF. Select a page and a position, then add text, a rectangle, an area highlight or a typed electronic signature. Undo and redo apply to staged marks. Create and download the edited copy. The original page contents remain in the file. Typed signatures add a visible mark and carry no certificate.

## Use Writer

Open Writer to start a document or import DOCX, HTML or TXT. Use the toolbar to format text and insert a simple table. Export DOCX, HTML or TXT, or use Print / PDF to save a PDF through the browser's print dialog. Enable local draft saving if you want browser recovery. Writer can read basic Word content and formatting. Complex document layout and rich objects need a separate compatibility pass.

For an existing DOCX, choose **Edit Word text and page layout**. Edit supported text or open **Page layout** to select a section and change its paper size, orientation or margins. Choose **Preview pages** to lay out the current edits in the browser with styles, lists, tables, images, headers and footers. The preview engine loads on first use and runs locally. Font availability and differences between layout engines can affect line breaks and page counts. Prepare and download a separate DOCX copy to open in Word.

Use **Page layout** to set equal or custom column widths, change a section’s start, or restart page numbering in a different format. In **Text and breaks**, open a body paragraph to set a page break or insert a section before it. An inserted section inherits layout and continues numbering. Use **Headers and footers** to edit existing text, create a section’s default header or footer, or insert a page-number field. Edits to a shared header or footer apply wherever the document uses it.

## Build and release

Deploy `dist/` to a dedicated static HTTPS origin at the domain root. Configure `PDF_PROBE_ORIGIN` during the build for canonical URLs and sitemap. Serve the provided security headers on HTML and worker files. The static pages and PWA need no processing backend. See the [roadmap](ROADMAP.md) for public release gates and [architecture](ARCHITECTURE.md) for engineering boundaries.

The manual Pages workflow expects the `production` environment, `CLOUDFLARE_PAGES_PROJECT` and `PDF_PROBE_ORIGIN` repository variables, and `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets. It adds the repository link automatically. For other hosts, provide `VITE_PDF_PROBE_REPOSITORY` at build time. See the [release checklist](docs/RELEASE.md).

## Phones and tablets

Use the website directly in Safari on iPhone and iPad or Chrome on Android. Open **Install app** in the footer for home-screen instructions. On supported browsers, **Share file** opens the system share sheet for a generated file. **Download** stays available.

The app has no document-processing backend. Cloudflare Pages can host the static site on its free tier within its publishing limits. The release still needs on-device qualification. [Apple installation instructions](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) · [Android installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) · [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)

[Contributing](CONTRIBUTING.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Apache-2.0 licence](LICENSE)
