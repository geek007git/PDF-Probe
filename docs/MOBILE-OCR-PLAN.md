# Plan: fast, reliable OCR on Android

Status: proposal. Nothing in this document is implemented yet.

## Where OCR stands today

The Android APK runs the same OCR as the website: Tesseract compiled to WebAssembly (tesseract.js 7) inside a worker in the WebView. Pages render at up to 216 DPI and 12 megapixels, one page at a time. All ten language models are bundled for offline use. They take about 60 MB of the 81 MB APK.

This works, but on phones it has four costs:

- **Speed.** WebAssembly Tesseract runs on the CPU without the phone's neural accelerators. On a mid-range phone, expect several seconds or more per A4 page at 216 DPI.
- **Memory.** A 12-megapixel page is about 48 MB as RGBA, before Tesseract's own buffers. Low-memory phones can kill the WebView renderer during long jobs, and the job is lost.
- **Size.** Every user downloads all ten models, even if they only need one.
- **No camera path.** Users have to photograph a page in another app, then import the photo. There is no edge detection, crop or perspective correction.

## Goal

Recognize a typical phone photo or scanned page in about 1 second on a mid-range Android phone, entirely on the device. Keep the ten current languages, and keep the existing outputs (searchable PDF, Word, text, tables) working unchanged.

## Approach: a pluggable engine, with native engines on Android

### 1. Put an engine interface in front of Tesseract (foundation, ~3 days)

`packages/ocr-engine` currently calls tesseract.js directly. Introduce one interface:

```ts
interface OcrEngine {
  supports(languages: string[]): boolean
  recognize(page: { image: Blob; width: number; height: number }, languages: string[], signal: AbortSignal): Promise<{
    words: Array<{ text: string; box: [number, number, number, number]; confidence: number; line: number; block: number }>
    angle: number
  }>
}
```

The searchable-PDF, Word, text and table builders (`recognize.ts`, `layout.ts`) consume only `words`, so every output works with any engine. Tesseract becomes the first implementation and stays the fallback everywhere.

### 2. Make the current WebAssembly path phone-safe (quick win, ~1 week)

These changes help every user immediately, before any native work:

- Choose the render size from the device: about 150–170 DPI and 6 MP on phones (`navigator.deviceMemory` ≤ 4 or a coarse pointer), and keep 216 DPI on desktop. Tesseract accuracy barely changes above 150 DPI for body text.
- Save each finished page's result and resume after the WebView restarts, so a crash on page 40 does not lose pages 1–39.
- Keep the screen on during long jobs, using the existing native plugin's `FLAG_KEEP_SCREEN_ON`.
- Offer the faster integer ("fast") Tesseract models as the default on phones, with the current models as a "higher accuracy" option.

### 3. Native on-device OCR with Google ML Kit (main speed gain, ~2–3 weeks)

Add a Capacitor plugin, `NativeOcr` (Kotlin), using [ML Kit Text Recognition v2](https://developers.google.com/ml-kit/vision/text-recognition/v2/android):

- Runs on the device and can use the phone's accelerators. Typically well under a second per page.
- Covers **Latin** (English, Spanish, French, German), **Devanagari** (Hindi), and **Chinese**, plus Japanese and Korean if we add them later. It returns blocks, lines and words with bounding boxes and confidence. These map directly onto the interface above.
- **Tamil, Telugu, Bengali and Arabic are not supported** by ML Kit. Those jobs automatically use Tesseract (step 2).
- Pass page images through the app cache directory, the same way exports are staged in `native.ts`, not as base64 over the bridge.

Engine choice is automatic: native when the device has it and supports every selected language, otherwise Tesseract. Show which engine ran in the job details.

Two ways to ship the models:

| Option | APK size | Works offline on first run | Needs Google Play services |
| --- | --- | --- | --- |
| Bundled models (`com.google.mlkit:text-recognition*`) | about +4 MB per script | Yes | No |
| Unbundled (`play-services-mlkit-text-recognition*`) | about +0.3 MB | No (one-time model download) | Yes |

**Recommended:** bundle Latin and Devanagari (most users), and leave Chinese unbundled.

### 4. Camera scanning with the ML Kit Document Scanner (~1 week)

Add **Scan with camera** to the OCR tools and the home screen, using the [ML Kit Document Scanner API](https://developers.google.com/ml-kit/vision/doc-scanner). It provides the system scanning screen: edge detection, automatic crop, perspective correction, clean-up filters and multi-page capture. It needs **no camera permission** in our app, and returns JPEG pages or a PDF. Feed the result straight into "Searchable PDF", "Scan to Word" or the viewer.

This requires Google Play services. On devices without them, keep the current file picker.

### 5. Make the OCR results usable in the viewer and editor (~1–2 weeks)

- **Viewer:** offer "Make this scan searchable" when a PDF has no text layer. Recognize the visible pages first, and then search, select and copy work on scans too.
- **Editor:** the new **Edit text** tool reads the PDF's text positions. For scanned pages, feed it OCR words instead, so users can tap a line on a scan and retype it. The whiteout and matching-font logic already exist.

### 6. Optional: higher-quality Indian-language OCR without Google (~3–4 weeks)

For Tamil, Telugu and Bengali, and for a Google-free build: run [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCR mobile models (detection + recognition, roughly 10–15 MB per script) through ONNX Runtime Mobile in the same plugin. This usually beats Tesseract on phone photos, and the code is Apache-2.0. It is more engineering: you have to write the pre-processing, run the detection and recognition models, and decode the output text.

## Licensing and distribution

ML Kit is free to use but is not open source, and it is distributed under Google's terms. To keep the project fully open source, build two Gradle product flavours:

- **`play`**: ML Kit text recognition and the Document Scanner, plus the Tesseract fallback.
- **`foss`**: Tesseract (plus PaddleOCR once step 6 exists). Suitable for F-Droid.

Update `PRIVACY.md` and `THIRD_PARTY_NOTICES.md` for each flavour. Images never leave the device in either flavour. The only network use is the one-time model download if we choose unbundled ML Kit models.

## Possible APK size reduction

Once native OCR covers the common languages, Tesseract models can become optional downloads, served from this project's own host and cached:

- English and Hindi stay bundled.
- The other languages are a "download for offline use" button.
- APK size drops from about 81 MB to about 25–30 MB.

## How we will measure success

Build a test set of about 200 real pages before starting: receipts, invoices, forms, ID-style documents and book pages, in all ten languages, as both phone photos and flatbed scans. Include Indian-language pages reviewed by native speakers. Record for each engine:

- Character and word error rate (CER/WER) against hand-checked text.
- Seconds per page, and peak memory, on a low-end phone (3–4 GB RAM) and a mid-range phone (6–8 GB), across Samsung, Redmi/Poco, Vivo and Motorola.
- Crash or kill rate on 50-page jobs.

Ship an engine for a language only if it matches or beats Tesseract's accuracy on that language.

## Order of work

1. Engine interface (step 1) and phone-safe Tesseract (step 2). Lowest risk; every user benefits.
2. ML Kit text recognition (step 3) behind the interface, `play` flavour.
3. Document Scanner (step 4).
4. Searchable scans in the viewer, and OCR-backed Edit text in the editor (step 5).
5. PaddleOCR for Indic scripts and the `foss` flavour (step 6), if testing shows the gap is worth it.
