# Browser capability matrix

| Scope | Class | Conditions and limits |
| --- | --- | --- |
| Merge, split, remove, extract, organise, reverse, duplicate, insert blank pages, insert pages from another PDF, rotate, crop, numbering, watermark | Browser-native with limitations | Module workers. Static, unencrypted PDFs. Page-copy tools can omit outlines, attachments, destinations and other document-level structures. Crop changes the visible box only. Stamps use the bundled standard-font encoding. |
| Basic compression | Browser-native with limitations | Lossless reserialization with object streams. Already-optimized documents may show zero reduction. |
| JPG/PNG to PDF | Browser-native | Module workers. Embedded at native proportions. Image metadata, such as JPEG EXIF orientation, is outside the initial conversion contract. |
| PDF to JPG/PNG | Browser-native with limitations | Module workers and OffscreenCanvas. Page render size is constrained by memory. |
| PDF to TXT | Browser-native with limitations | Selectable text only. Reading order follows PDF extraction. |
| Compare PDF | Browser-native with limitations | Module worker and Web Crypto in a secure browser context. Compare selectable text and sampled rendered pixels by page position. Rendering requires OffscreenCanvas. Scanned text recognition and automatic page matching are pending. |
| Extract metadata and hyperlinks | Browser-native with limitations | Exports Info, XMP, parser indicators and page-level external link annotations from readable PDFs. Signature verification and hidden-data audit coverage are pending. |
| Passive PDF view | Browser-native with limitations | PDF.js compatibility build. Embedded document actions are inactive. |
| PDF Editor | Browser-native with limitations | Edit existing upright text, add text and drawings, fill forms, sign and arrange pages. Existing-text edits retain fractional size, baseline, horizontal scale and solid fill colour when extracted; pixel sampling is the colour fallback. Supported embedded fonts are reused; simple fonts also expose unused encoded glyphs. The font library indexes 1,991 families / 8,088 faces and automatically matches family, weight and italic style. It bundles 66 full font files, downloads and caches others, imports TTF/OTF files, and embeds selected fonts as selectable text. Proprietary substitutes are labelled. Unknown families, missing glyphs, different font versions, ligatures, complex shaping, arbitrary text rotation/skew, mixed styles within one extracted run, gradients and transparent ink are not exact-match guarantees. Simple fonts and Identity-H composite fonts support original-font reuse. Undo/redo apply to staged edits. Original text remains under the visual cover. See [font coverage](FONTS.md). |
| Writer | Browser-native with limitations | Basic DOCX, HTML and TXT import and export, native editing and print-to-PDF, plus IndexedDB draft recovery when enabled. DOCX import uses main document data and omits complex layout, tracked changes and rich objects. Lists export as paragraphs with textual prefixes. |
| Word package editing | Browser-native with limitations | Module worker and native XML parser. Existing body text can be changed in supported text runs. Other package parts are verified byte-identical. Package protection, signatures and active tracking can make the document read-only. Native Word layout editing and rendering remain pending. |
| OCR, multilingual recognition and searchable output | Browser-native with limitations | Tesseract.js WebAssembly, module/nested workers, OffscreenCanvas and ten bundled languages. Scanned unencrypted PDFs and JPG/PNG to searchable PDF, editable Word paragraphs or text. Manual quarter-turn rotation, small-angle straightening and optional grayscale/contrast cleanup. Approximate candidate tables and word layout in ZIP. Desktop assets bundled; browser offline use requires prior caching. Handwriting, exact layout and table fidelity are unqualified. |
| Image downsampling and visual compression | Experimental candidates | Engine and model spikes pending. |
| Repair, PDF/A, linearisation, Office to PDF, Office reconstruction and security workflows | Optional engine candidates | Requires compatibility, conformance and dedicated security validation. |
| Every other catalogue item, advanced Writer and PDF editing features, extensions and intelligence | Unsupported in this increment | Tracked on the roadmap; absent from the executable catalogue. |

See the [full feature inventory](FEATURE-INVENTORY.md) for implemented, limited and pending operations. Platform capability is distinct from browser qualification. See the changelog and quality plan for measured coverage.

| Browser | Qualification to date |
| --- | --- |
| Chrome on Windows | Playwright against installed Chrome 158.0.8127.88 |
| Edge on Windows | Playwright against installed Edge 158.0.4370.45 |
| Firefox and WebKit | Automation configured. Browser download blocked in the current workspace. |
| iPhone 13 and Pixel 7 profiles | Chromium emulation verified touch picker, local merge, valid download and the file-sharing call with a simulated share sheet. |
| Safari, Android Chrome and iOS Safari | Actual-device checks pending, including home-screen installation and the native share sheet. |
