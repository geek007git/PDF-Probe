# PDF editor font library

The checked-in catalogue contains 1,991 families and 8,088 real font faces from Google Fonts, indexed using Fontsource metadata. These counts describe selectable families/styles, not a guarantee that every PDF font exists in the library. Four unavailable Material Icons families were omitted. The app includes 66 complete font files from 19 common families (about 17.3 MB), including Latin, Devanagari, Tamil, Telugu, Bengali and Arabic fonts. Other styles download when needed and are cached for subsequent use. Fonts load independently of document processing; document bytes and typed text are never sent to the font service.

## Automatic matching

Click **Edit text**, then an existing line. The editor reads the PDF font name, removes subset prefixes, and matches the family, weight and italic style against the catalogue. It keeps using the embedded PDF font while that font contains the typed characters. If the embedded font is a subset and lacks new characters, the full matching family is used when available. Fractional point size, baseline and horizontal scaling are retained.

Known proprietary families have explicit substitutes: Arial/Helvetica → Arimo, Times New Roman → Tinos, Courier → Cousine, Calibri → Carlito and Cambria → Caladea. The UI labels substitutes. A matching family name does not guarantee the same historical font version, hinting, kerning or glyph design as the source PDF. An unknown name is not treated as an exact match.

Use **More fonts** to search the full catalogue, select a real weight/italic variant, or import a licensed `.ttf`/`.otf` font. Imported fonts stay in the current app session. Used downloaded fonts are cached subject to browser storage limits. Saved PDFs embed the selected font and keep the replacement text selectable. Unsupported characters remain visibly substituted; complex shaping, mixed styles, skewed/rotated text and arbitrary PDF spacing are not guaranteed exact.

## Refreshing and offline distribution

`npm run fonts:sync` refreshes the catalogue and downloads the common families with full character coverage and individual licence files. It needs internet access during development. Normal builds use the checked-in files without fetching fonts. The runtime only fetches catalogue-listed TTF files from `fonts.gstatic.com`; no arbitrary font-site search is performed. The service worker caches the catalogue and used assets for browser offline sessions; installed desktop apps bundle the common fonts.

`npm run fonts:download-all` downloads every indexed face into the project and updates the catalogue to use local URLs. This is optional and can consume substantial disk and distribution space. It verifies that each bundled family has its redistribution licence. Re-run the build afterward. Proprietary paid fonts cannot be added through this command; import a font file you are licensed to embed.

Sources: [Google Fonts repository](https://github.com/google/fonts), [Fontsource catalogue API](https://fontsource.org/docs/api/fonts). Original font files are unmodified. Individual bundled licences are in `public/fonts/licenses` and included in the generated third-party notices.
