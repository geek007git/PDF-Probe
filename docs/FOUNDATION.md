# Engineering foundation

## Feasibility

Page-level PDF operations fit static browser hosting. PDF mutations and raster export require whole-file parsing or buffering in this iteration, so runtime cost depends on document structure, image dimensions and device memory. Word round trips, Office reconstruction and irreversible security operations require separate fidelity and security qualification.

## Dependency decisions

Use the MIT-licensed Cantoo pdf-lib fork for page operations and PDF authoring. Use Apache-2.0 PDF.js for canvas rendering and text extraction, without the stock scripting/viewer integration. The locally cached PDF.js version is provisional. [Mozilla's advisory](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j) identifies a scripting configuration affected by a high-severity issue. Release requires a currently patched pin and a fresh advisory scan.

React, Vite and Zod provide the UI, build and schema validation. Lucide supplies icons. fflate packages multi-output jobs as ZIP files. See the third-party notices and generated licence inventory. Dependencies are loaded on demand where runtime boundaries allow.

Use CSS tokens and native controls for the first design system. React component state owns the first workbench and the small worker queue owns job state. Add heavier UI and state libraries when the editing workspaces need their capabilities.

Choose Apache-2.0 for the foundation after reviewing the installed runtime licence inventory and the redistributed PDF.js resource notices. It permits commercial and personal adoption, provides an explicit patent grant, and can be distributed alongside the audited permissive runtime dependencies. GPL-3.0 would require corresponding source on distribution of covered derivatives. AGPL-3.0 also extends source availability to covered modified software used over a network. Recheck distribution obligations when adding engines, binaries, models or datasets.

Candidate spikes before adoption:

| Candidate | Evaluation needed |
| --- | --- |
| qpdf / PDFium / Rust WASM | Prototype portable builds, private memory ceilings, packaging, visual parity and third-party notices. qpdf targets structure and encryption. PDFium targets rendering and content primitives. |
| Tesseract.js / OpenCV.js | Verify language data and binary redistribution independently. Measure memory use, download size and accuracy on multilingual scans. Use browser image primitives where sufficient. |
| Tiptap / ProseMirror, Mammoth, docx | Compare semantic editing and import/export fidelity against actual Word and LibreOffice round trips. Sanitize imported markup before inserting it into a DOM. |
| ONNX Runtime Web / Transformers.js | Prototype WASM and optional WebGPU. Verify individual model licences, memory, download size and performance. |

Rich-text engines and converters help with editing a browser document model. A faithful Word page editor also needs to interpret OOXML layout, font substitution, section boundaries, floating objects, fields and revisions. Evaluate an open-source Office engine against native Word using a fixed corpus before releasing visual layout editing. ONLYOFFICE Docs Community is normally server-deployed. The referenced community WASM build is a browser-local candidate that requires qualification of its licence obligations, shipped assets, static hosting and phone memory. Neither engine is currently bundled. [ONLYOFFICE Docs](https://www.onlyoffice.com/docs) · [Browser WASM candidate and notices](https://github.com/sok-o/officesuite#license)

## Hosting and release plan

Use static HTTPS with first-party assets, HTTP security headers and no document endpoint. [Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/headers/) supports the proposed header configuration. Compare [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) and header controls before choosing a public host.

First verify the merge path end to end. Then verify page utilities, image and text conversion, passive preview and offline behavior. Run independent document checks, current dependency scans, desktop browser runs and real Android and iOS tests. Recruit 10–20 internal alpha users and 50–100 public beta users. Record completion, errors, usability and accessible interaction. Publish only after these gates and the public release checklist in the roadmap pass.
