# PDF Probe 0.2.0-rc.1

Release candidate for the offline OCR edition. Public release is pending.

## Included

- Scanned PDF, JPG and PNG to a searchable PDF with recognized text behind the scan image.
- Scanned PDF or image to editable DOCX paragraphs or UTF-8 text.
- English, Hindi, Spanish, French, German, Arabic, simplified Chinese, Tamil, Telugu and Bengali. Choose up to three languages per job.
- Manual clockwise rotation, automatic straightening of small tilts, and optional grayscale/contrast cleanup.
- Approximate table candidates as TSV plus layout JSON containing line/word bounds, confidence and straightening angle.

All engine assets and language models are bundled in desktop builds. The browser uses same-origin assets and caches the files it has used. Documents remain on the device.

## Verification

Run `npm test`, `npm run build`, `node --test tests/e2e/ocr.test.mjs` and `npm run test:desktop`. The OCR browser test uses installed Chrome by default; set `PDF_PROBE_CHANNEL` to another installed Chromium channel as needed. The broader browser suites can run with `PDF_PROBE_BROWSERS=chromium` and `PDF_PROBE_CHANNEL=chrome` on Windows. Release CI builds Windows, macOS and Linux through the existing desktop workflow and attaches packages to a draft release for tagged builds.

The synthetic OCR browser test verifies text recognition from an image-only PDF, Word text, searchability through independent PDF.js extraction, table/layout export, Hindi recognition, manual rotation, cancellation and cached offline operation with no external requests. Desktop checks verify the local app protocol, bundled worker/WASM/model loading, PDF/Word/text OCR and absence of external HTTP requests. Unit tests check language/rotation validation and table candidate grouping.

Local verification on December 5, 2026: production build and 26 unit tests passed; all five installed-Chrome browser suites passed, including mobile viewport checks. The additional tilted-scan assertion passed and reported a nonzero straightening correction. Desktop tests passed both from source and from the packaged Windows x64 application. The Windows installer and portable EXE were generated, with SHA-256 hashes in `releases/SHA256SUMS-0.2.0-rc.1.txt`. Packages are unsigned. macOS and Linux packages were not built on this Windows machine.

## Known limits and remaining release checks

- OCR errors are possible. Review names, numbers, reading order and tables. Hindi has a synthetic recognition check; the remaining non-English languages still need representative native-speaker review.
- Searchable output is rebuilt from raster page images. Original forms, annotations, links, document metadata and digital text are flattened or omitted. Export a copy and retain the original.
- Editable Word output contains paragraphs. It does not reconstruct typography, columns, images or Word tables. TSV table detection uses aligned word gaps and can miss complex/merged cells and split column layouts.
- Straightening corrects small skew angles. Use the rotation control for sideways/upside-down scans. Cleanup may lose faint content; compare with the original before distributing results.
- Pages render sequentially at up to 216 DPI and 12 megapixels. Image input uses a 216-DPI page-size assumption. PDF input retains visible page dimensions after the chosen rotation. No handwriting, searchable PDF/A or archival conformance claim.
- Qualify large, skewed, low-contrast, multilingual and mixed-page documents, low-memory devices, Firefox/WebKit, real phones, and macOS/Linux installers before a broad release. Code signing remains a separate release task.
- The December 5, 2026 production audit reported zero known vulnerabilities. The full development/build dependency audit reported 13 findings (11 moderate, 2 high), including Vite and the packaging toolchain's tar dependency. Resolve or explicitly review these before public release; the existing CI audit gate still blocks a clean release. No forced dependency downgrades or unverified major overrides were applied.

## Prepare downloads

Follow-up on December 5, 2026: Vite was updated to 8.4.1 and the builder's tar dependency to 8.1.3. Obsolete cached build-tool overrides were removed so Vite resolves matching bundler dependencies. The refreshed audit reports 11 moderate development/build findings and no high or critical findings; the production dependency audit reports zero findings. The production build, all 26 unit tests, five installed-Chrome browser suites and the added Android bridge integration check passed. Windows installer and portable packages were rebuilt. An experimental debug-signed Android APK was also compiled and its signature verified. Android OCR requests expanded model filenames to match AAPT packaging; each APK build verifies all ten model hashes. See [Android qualification and signing](ANDROID.md). Real Android device checks and permanent Android release signing remain pending.

Run `npm run desktop:build` for the current platform. Review the generated installers, licence notices and `dist/sbom.cdx.json`. Run `npm audit --omit=dev` with registry access. Keep this version as a release candidate until the remaining checks are recorded. Publishing a tag invokes the repository's draft-release workflow; publishing the draft is a separate action.
