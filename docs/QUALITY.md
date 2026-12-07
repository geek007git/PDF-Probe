# Testing and performance

## Mobile interface preview

The 0.2.0-rc.2 local production build and 26 unit tests passed. All 17 installed-Chrome checks passed, including ten touch viewport sizes and additional enlarged-text, safe-area, keyboard, language-selection and dark-theme checks. The rebuilt Android APK's signature and ten bundled OCR model hashes verified. See the [mobile interface screenshots and qualification scope](MOBILE-UI.md). Physical testing on Samsung, Motorola, Poco, Redmi and Vivo remains pending.

## Preview browser qualification

On 7 December 2026, [the Windows GitHub CI run for commit `02b8677`](https://github.com/geek007git/PDF-Probe/actions/runs/47747045752) passed dependency installation, the high-severity audit gate, type checking, all 34 unit tests, the production build and all 26 browser checks (zero failures, zero skips). The browser matrix includes Chromium 156, Firefox 157 and WebKit 27.2, with offline reload and conversion, Writer recovery, mobile layouts, OCR, viewer and editor coverage. The isolated local Firefox Writer check also passed with the pinned runner. These automated checks do not replace physical-phone or Safari testing.

The rc.4 [CI run](https://github.com/geek007git/PDF-Probe/actions/runs/47628759007) passed 23 of 26 browser checks. Its remaining failures were Chromium's offline indicator, WebKit's offline Writer reload, and PDF image export on Windows WebKit.

The test runner is now pinned to Playwright 1.64.1, avoiding the [Firefox role-selector crash introduced in 1.65](https://github.com/microsoft/playwright/issues/43967). It includes upstream fixes for [Chromium offline state after navigation](https://github.com/microsoft/playwright/pull/42925) and [WebKit service-worker navigation while offline](https://github.com/microsoft/playwright/pull/42894). Offline reload and conversion assertions remain enabled in all three engines. Image-export tests detect worker canvas support: supported engines must produce and validate the actual rendered image; engines without it must display the capability error and still pass PNG/JPEG-to-PDF conversion checks. Windows WebKit's worker-canvas limitation remains a product limitation, not successful image-export qualification.

The Writer reload test waits for the asynchronous IndexedDB transaction to contain the edited text before navigating away, then verifies restoration through the UI. A completed export download does not imply that the independent draft transaction has committed.

### Earlier preview results

The first GitHub CI run for the OCR/Android preview passed installation, the high-severity audit gate, type checking, all 26 unit tests and the production build. Its full browser run passed 7 of 10 suites. [Run and failure logs](https://github.com/geek007git/PDF-Probe/actions/runs/47505777160).

| Browser / check | Result |
| --- | --- |
| Chromium catalogue/conversions/offline | Failed while waiting for the Offline indicator after the offline transition |
| Firefox catalogue/conversions/offline and Writer | Passed |
| Chromium mobile layouts, Android bridge integration, OCR and Writer | Passed |
| WebKit catalogue/conversions | Failed during PDF-to-Word processing |
| WebKit Writer | Failed on reload with a WebKit internal error |

The local installed-Chrome run passed all six suites and the packaged Windows offline OCR check passed. Those were separate environments and did not supersede the failures at that time. The automated failures are resolved by the current run above; Safari and physical Android qualification remain pending.

Generate synthetic fixtures with unique page text, varying dimensions, rotations and media sizes. Assert page count, geometry, text and transformed order. Use independent rendering to test meaningful operation output. Extend the corpus with public-domain or explicitly licensed multilingual, scanned, archival, signed, encrypted, malformed and interactive files.

Exercise real file selection, progress, cancellation, errors, download, mobile interactions and offline reload with Playwright. Run Chromium, Firefox and WebKit. Record actual Chrome, Edge, Firefox, Safari, Android Chrome and iOS Safari versions before public release. Automating WebKit on desktop does not cover iOS device behavior.

Measure cold and warm asset transfer, elapsed processing time and failure behavior for large scanned, image-heavy and many-page documents. Run repeatable scenarios on low-end phones and 4/8/16 GB laptops, with throttled network and first-use cache misses. Use one worker job per tab, sequential page/image decoding, lazy engine imports and single-page preview. Log benchmark measurements using synthetic data only. Keep device-level claims pending until measured.

## Initial measurements

Run `node --experimental-strip-types benchmarks/merge.mjs`. A Windows Node.js 22.23.2 run measured the processing pipeline with two synthetic text-and-shape PDFs, one warmup and five trials per size.

| Total pages | Input bytes | Median | Range |
| --- | ---: | ---: | ---: |
| 50 | 23,219 | 93 ms | 77–98 ms |
| 200 | 90,773 | 391 ms | 382–430 ms |
| 500 | 226,225 | 1,025 ms | 1,006–1,048 ms |

These timings cover the engine in Node.js and include output verification. Browser and device benchmarks are pending. The Vite build reported 89.94 kB gzip for initial JavaScript and 3.65 kB gzip for CSS. PDF mutation and render assets load separately.
