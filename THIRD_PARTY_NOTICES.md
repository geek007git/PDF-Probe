# Third-party notices

PDF Probe uses Apache-2.0 for project code. This permits commercial and personal use and includes a patent grant. GPL-3.0 and AGPL-3.0 would add copyleft obligations and were considered for the project licence. Bundled projects retain their own terms.

| Component | Licence | Use |
| --- | --- | --- |
| [React and React DOM](https://github.com/facebook/react) | MIT | UI and DOM rendering |
| [Zod](https://github.com/colinhacks/zod) | MIT | Parameters and validation |
| [Lucide](https://github.com/lucide-icons/lucide) | ISC | Icons, with upstream Feather attribution |
| [Cantoo pdf-lib](https://github.com/cantoo-scribe/pdf-lib) | MIT | PDF manipulation and generation |
| [Cantoo fontkit](https://github.com/cantoo-scribe/fontkit) | MIT | Reading and embedding downloaded/imported fonts |
| [Google Fonts](https://github.com/google/fonts) | Individual OFL-1.1, Apache-2.0 or UFL-1.0 licences | Font catalogue; bundled families include their original licence files in `public/fonts/licenses` |
| [PDF.js](https://github.com/mozilla/pdf.js) | Apache-2.0 | Rendering and text extraction |
| [Tesseract.js](https://github.com/naptha/tesseract.js) and [Tesseract.js core](https://github.com/naptha/tesseract.js-core) | Apache-2.0 | Local WebAssembly OCR and searchable PDF creation |
| [Tesseract language data packages](https://github.com/naptha/tessdata) | MIT package metadata; upstream trained data retains its Apache-2.0 terms | Bundled eng, hin, spa, fra, deu, ara, chi_sim, tam, tel and ben trained data |
| [fflate](https://github.com/101arrowz/fflate) | MIT | ZIP output |
| [ooxml-pages](https://github.com/Kai-Jungsthoefel/ooxml-pages) and [zip.js](https://github.com/gildas-lormeau/zip.js) | MIT and BSD-3-Clause, respectively | Browser DOCX pagination and archive reading |

The build generates a combined third-party licence file and CycloneDX component inventory. PDF.js CMaps and standard fonts include separately redistributed upstream notices. The inventory includes the installed runtime dependency tree and may include optional native packages used only in Node. Vite, TypeScript and Playwright are development dependencies.
