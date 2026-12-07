# Changelog

## 0.2.0-rc.5 - Android layout and stability preview

- Fixed narrow-screen PDF controls, full-width mobile search and wide-phone landscape layouts.
- Preserved editor tool accessible names when landscape labels are hidden and enlarged PDF touch targets.
- Corrected keyboard detection during rotation and signature-dialog spacing for display cutouts.
- Spaced the process action using the measured navigation height.
- Added 16 phone orientation/layout checks covering 280px screens, tablets, repeated rotation, 200% text, cutouts, dialogs, Writer and OCR.
- Included the PDF render failure, scroll scheduling, rapid-preview and touch-cancellation fixes.
- Incremented Android versionCode to 5. The test APK uses a different debug signing key from published rc.4; export drafts before uninstalling an incompatible older build. Physical Android qualification remains pending.

## 0.2.0-rc.2 - Android interface preview

- Added a compact phone home screen and persistent Tools, Viewer, Editor and Writer navigation.
- Reworked upload panels, file rows, result actions and document controls for touch use.
- Replaced the desktop OCR multiselect with language checkboxes and a three-language selection limit.
- Added Android status/gesture-bar and display-cutout spacing using Capacitor's safe-area values, plus theme-aware system-bar contrast.
- Added a reachable primary action, keyboard-aware navigation, larger form controls and scrollable Writer tools.
- Added a viewport regression matrix covering compact phones, large phones, tablets, landscape, enlarged text and simulated safe areas. Physical testing on Samsung, Motorola, Poco, Redmi and Vivo remains pending.

## Android APK preparation

- Added an offline Capacitor Android app with bundled engines, Android document saving and native sharing.
- Added local test/release APK build commands, optional permanent release signing, checksums and a CI test-APK workflow.
- Updated Vite and the builder's tar dependency to remove high-severity audit findings. Moderate build-tool findings and device qualification remain open.

## 0.2.0-rc.1 — Offline OCR release candidate

- Added searchable PDF, editable Word and plain text OCR from scanned PDFs and JPG/PNG images.
- Bundled Tesseract.js 7 and ten recognition languages; no cloud document processing or model downloads required in the installed desktop app.
- Added quarter-turn rotation, automatic small-angle straightening and optional grayscale/contrast scan cleanup.
- Added approximate table extraction as TSV and layout JSON with word coordinates and confidence.
- Added OCR schema/table tests, browser conversion, Hindi recognition, cancellation and cached offline tests, and desktop offline OCR checks. See [release notes](docs/OCR-RELEASE.md).

## Word workspace and advanced layout

- Added custom column widths and gaps and creation of default section headers and footers with optional page numbers.
- Reworked the Word workspace with keyboard-accessible editing tabs, a document toolbar, and a responsive preview panel.

## Advanced Word layout editing

- Added paragraph page breaks, section break insertion, section start controls and equal-width columns.
- Added page number formats and restarts, editing for existing header and footer text, and a page-number field for existing headers and footers.

## Paginated Word preview

- Added browser pagination for original and edited DOCX files, including mixed section sizes, headers, footers, tables and embedded images.
- Added page navigation, fit-to-width and actual-size viewing. Staged text and section layout edits feed the same verified package path used by DOCX export.

## Word page layout increment

- Added section-by-section editing for paper dimensions, orientation and margins in existing DOCX files.
- Added an approximate page preview that reflects supported paragraphs, tables and staged text edits.
- Verified combined text and layout export against a two-section DOCX with comments, a merged table, an image, headers and a footer.

## Word fidelity and PDF inspection increment

- Added direct editing of supported Word body text and verification that every other DOCX package part survives byte-for-byte.
- Added visual PDF comparison using sampled rendered pixels and page dimensions.
- Added external hyperlink extraction, hidden-layer counts and script-action indicators.
- Deferred AI features while advancing Word fidelity and the non-AI PDF catalogue.

The production build, 21 unit tests and four Chrome end-to-end suites passed. A synthetic two-section DOCX retained all 21 non-body package parts byte-for-byte after editing. Independent XML comparison found only the intended text change, and python-docx reopened the output with formatting, a merged table, an image, headers and a footer intact. Native Word pagination remains unverified in this workspace.

## Feature catalogue increment

- Added page-by-page text comparison with separately verified SHA-256 fingerprints and opt-in text excerpts.
- Added PDF metadata and security indicator extraction.
- Added custom range splitting, blank-page insertion, and insertion from a second PDF.
- Published the implemented, limited and pending [feature inventory](docs/FEATURE-INVENTORY.md).

## Next development increment

- Added a PDF Editor that places text, rectangles, highlights and typed electronic signatures on PDF pages, with undo and redo before export.
- Added Writer with basic rich text, DOCX and HTML round trips, TXT export, browser printing and opt-in local draft recovery.
- Added an installation guide, an iOS home-screen icon, and system file sharing when the browser supports sharing the generated format. Download remains available.

The production build, 15 operation tests and four Chrome suites passed. Independent checks reopened the Writer DOCX with python-docx and verified the Writer print and edited PDF with PyMuPDF. Mobile workflows were checked with iPhone and Pixel profiles in Chromium. Actual phone and tablet qualification remains open.

## 0.1.0 development

- Established the static browser application, operation registry, worker queue and local preferences.
- Added merge, split, removal, extraction, organisation, reversal, duplication, rotate, crop, numbering, watermark and lossless structural compression.
- Added JPG and PNG import and export, selectable text extraction and passive viewing.
- Added shareable static tool pages, a service worker and a generated third-party inventory.

The initial build passed strict type checking, 14 operation and validation tests, and the production Playwright suite on Chrome 158.0.8127.88 and Edge 158.0.4370.45. The suite verified downloads, rendered image pixels, cancellation, mobile viewport layout and merge after the processing assets were cached offline.

An independent PyMuPDF check confirmed expected text order and pixel-identical rendering for reordered inputs in the merge output. It also verified crop dimensions and the placement of page numbers and watermarks on rotated pages. A 30-page structural-compression fixture went from 4,808 to 4,132 bytes, a 14.1% reduction. The live npm advisory scan was blocked by network restrictions. See the [release checklist](docs/RELEASE.md).
